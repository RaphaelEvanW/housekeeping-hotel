import { createHash } from "node:crypto";
import { ZodError } from "zod";

import { departmentForbidden, itemsOutsideDepartments } from "@/server/department-scope";
import { getOperableDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { PayloadTooLargeError } from "@/server/read-json-body";
import { readUnitPhotoForm } from "@/server/read-unit-photo-form";
import {
  issueStockBorrowing,
  StockBorrowingError,
} from "@/server/issue-stock-borrowing";
import { issueStockBorrowingInputSchema } from "@/server/issue-stock-borrowing-input";
import {
  InvalidUnitPhotoError,
  prepareUnitPhoto,
  removeUnitPhoto,
  storeUnitPhoto,
} from "@/server/unit-photo";
import { removeSignature, storeSignature } from "@/server/signature";
import { validateMutationRequest } from "@/server/validate-mutation-request";

const headers = { "Cache-Control": "no-store" };

const borrowingErrors = {
  PHOTOS_REQUIRED: {
    status: 400,
    message: "Tambahkan minimal satu foto kondisi barang saat dipinjamkan.",
  },
  REQUEST_CONFLICT: {
    status: 409,
    message: "ID permintaan sudah dipakai untuk peminjaman lain.",
  },
  VISIT_UNAVAILABLE: {
    status: 409,
    message: "Kunjungan tidak tersedia atau tamu sudah checkout.",
  },
  ITEM_UNAVAILABLE: {
    status: 409,
    message: "Sebagian barang sudah tidak tersedia atau tidak aktif.",
  },
  STOCK_UNAVAILABLE: {
    status: 409,
    message: "Stok siap tidak mencukupi. Periksa kembali jumlah peminjaman.",
  },
  AUDIT_RESERVE_EXCEEDED: {
    status: 409,
    message: "Stok sedang dibekukan selama audit aktif. Jumlah peminjaman melebihi sisa stok cadangan (reserve).",
  },
} satisfies Record<StockBorrowingError["code"], { status: number; message: string }>;

export async function POST(request: Request) {
  const authorization = await authorizeApi("borrowing:create");
  if (!authorization.authorized) return authorization.response;

  const rejected = validateMutationRequest(request, ["multipart/form-data"]);
  if (rejected) return rejected;

  const parsed = await readUnitPhotoForm(
    request,
    (raw) => issueStockBorrowingInputSchema.parse(raw),
    () => 1,
  ).catch((error: unknown) => {
    if (error instanceof PayloadTooLargeError) {
      return Response.json(
        { error: "PAYLOAD_TOO_LARGE", message: "Ukuran peminjaman melebihi batas upload." },
        { status: 413, headers },
      );
    }

    if (
      error instanceof SyntaxError ||
      error instanceof TypeError ||
      error instanceof ZodError
    ) {
      return Response.json(
        { error: "INVALID_INPUT", message: "Periksa kembali data peminjaman." },
        { status: 400, headers },
      );
    }

    throw error;
  });

  if (parsed instanceof Response) return parsed;
  const outside = await itemsOutsideDepartments(
    parsed.body.lines.map((line) => line.itemId),
    getOperableDepartments(authorization.user.roles),
  );
  if (outside.length) return departmentForbidden();

  if (!parsed.signature) {
    return Response.json(
      { error: "SIGNATURE_REQUIRED", message: "Tanda tangan tamu wajib diisi." },
      { status: 400, headers },
    );
  }

  const storedPhotos: { key: string; sha256: string }[] = [];
  let signatureKey: string | null = null;
  let keepPhotos = false;

  try {
    signatureKey = await storeSignature(parsed.signature);
    const signatureSha256 = createHash("sha256").update(Buffer.from(await parsed.signature.arrayBuffer())).digest("hex");

    for (const file of parsed.photos[0] ?? []) {
      const bytes = await prepareUnitPhoto(file);
      const sha256 = createHash("sha256")
        .update(Buffer.from(await file.arrayBuffer()))
        .digest("hex");
      storedPhotos.push({ key: await storeUnitPhoto(bytes), sha256 });
    }

    const result = await db.$transaction(async (tx) => {
      const result = await issueStockBorrowing(
        tx,
        parsed.body,
        authorization.user.id,
        storedPhotos,
        signatureKey ?? undefined,
        signatureSha256,
      );

      // Preserve evidence when the commit response may have been lost.
      keepPhotos = !result.replayed;
      return result;
    });

    return Response.json(result, {
      status: result.replayed ? 200 : 201,
      headers,
    });
  } catch (error) {
    if (error instanceof InvalidUnitPhotoError) {
      return Response.json(
        { error: "INVALID_PHOTO", message: error.message },
        { status: 400, headers },
      );
    }

    if (error instanceof StockBorrowingError) {
      const { status, message } = borrowingErrors[error.code];
      return Response.json({ error: error.code, message }, { status, headers });
    }

    throw error;
  } finally {
    if (!keepPhotos) {
      const cleanup = await Promise.allSettled([
        ...storedPhotos.map(({ key }) => removeUnitPhoto(key)),
        ...(signatureKey ? [removeSignature(signatureKey)] : []),
      ]);
      if (cleanup.some((result) => result.status === "rejected")) {
        console.error("Failed to clean up draft stock borrowing photos", {
          requestId: parsed.body.requestId,
        });
      }
    }
  }
}

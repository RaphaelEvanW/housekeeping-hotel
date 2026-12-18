import { createHash } from "node:crypto";
import { ZodError } from "zod";

import { borrowingLinesOutsideDepartments, departmentForbidden } from "@/server/department-scope";
import { getOperableDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { PayloadTooLargeError } from "@/server/read-json-body";
import { readUnitPhotoForm } from "@/server/read-unit-photo-form";
import {
  receiveStockReturn,
  StockReturnError,
} from "@/server/receive-stock-return";
import { receiveStockReturnInputSchema } from "@/server/receive-stock-return-input";
import {
  InvalidUnitPhotoError,
  prepareUnitPhoto,
  removeUnitPhoto,
  storeUnitPhoto,
} from "@/server/unit-photo";
import { removeSignature, storeSignature } from "@/server/signature";
import { validateMutationRequest } from "@/server/validate-mutation-request";

const headers = { "Cache-Control": "no-store" };

const returnErrors = {
  PHOTOS_REQUIRED: {
    status: 400,
    message: "Tambahkan foto jika ada barang yang dikembalikan dalam kondisi rusak.",
  },
  REQUEST_CONFLICT: {
    status: 409,
    message: "ID permintaan sudah dipakai untuk pengembalian lain.",
  },
  LOCATION_UNAVAILABLE: {
    status: 409,
    message: "Lokasi penerimaan sudah tidak tersedia.",
  },
  QUANTITY_UNAVAILABLE: {
    status: 409,
    message: "Jumlah pengembalian melebihi sisa pinjaman atau barisnya sudah tidak tersedia.",
  },
  VISIT_NOT_FOUND: {
    status: 404,
    message: "Kunjungan tamu tidak ditemukan.",
  },
} satisfies Record<StockReturnError["code"], { status: number; message: string }>;

export async function POST(request: Request) {
  const authorization = await authorizeApi("returns:create");
  if (!authorization.authorized) return authorization.response;

  const rejected = validateMutationRequest(request, ["multipart/form-data"]);
  if (rejected) return rejected;

  const parsed = await readUnitPhotoForm(
    request,
    (raw) => receiveStockReturnInputSchema.parse(raw),
    () => 1,
  ).catch((error: unknown) => {
    if (error instanceof PayloadTooLargeError) {
      return Response.json(
        { error: "PAYLOAD_TOO_LARGE", message: "Ukuran pengembalian melebihi batas upload." },
        { status: 413, headers },
      );
    }

    if (error instanceof SyntaxError || error instanceof TypeError || error instanceof ZodError) {
      return Response.json(
        { error: "INVALID_INPUT", message: "Periksa kembali data pengembalian." },
        { status: 400, headers },
      );
    }

    throw error;
  });

  if (parsed instanceof Response) return parsed;
  if (await borrowingLinesOutsideDepartments(
    parsed.body.lines.map((line) => line.borrowingLineId),
    getOperableDepartments(authorization.user.roles),
  )) return departmentForbidden();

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
      const result = await receiveStockReturn(
        tx,
        parsed.body,
        authorization.user.id,
        storedPhotos,
        signatureKey ?? undefined,
        signatureSha256,
      );

      // Callback may complete even if the client loses the commit response.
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

    if (error instanceof StockReturnError) {
      const { status, message } = returnErrors[error.code];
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
        console.error("Failed to clean up draft stock return photos", {
          requestId: parsed.body.requestId,
        });
      }
    }
  }
}

import { createHash } from "node:crypto";
import { ZodError } from "zod";

import { departmentForbidden, isItemOutsideDepartments } from "@/server/department-scope";
import { getOperableDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { PayloadTooLargeError } from "@/server/read-json-body";
import { readUnitPhotoForm } from "@/server/read-unit-photo-form";
import { receiveStock, StockReceiptError } from "@/server/receive-stock";
import { receiveStockInputSchema } from "@/server/receive-stock-input";
import {
  InvalidUnitPhotoError,
  prepareUnitPhoto,
  removeUnitPhoto,
  storeUnitPhoto,
} from "@/server/unit-photo";
import { validateMutationRequest } from "@/server/validate-mutation-request";

const headers = { "Cache-Control": "no-store" };

const receiptErrors = {
  PHOTOS_REQUIRED: {
    status: 400,
    message: "Tambahkan minimal satu foto kondisi awal barang.",
  },
  REQUEST_CONFLICT: {
    status: 409,
    message: "ID permintaan sudah dipakai untuk penerimaan stok lain.",
  },
  ITEM_UNAVAILABLE: {
    status: 409,
    message: "Barang sudah tidak tersedia atau tidak aktif.",
  },
  LOCATION_UNAVAILABLE: {
    status: 409,
    message: "Lokasi penerimaan sudah tidak tersedia.",
  },
  AUDIT_FROZEN: {
    status: 409,
    message: "Stok barang ini sedang dibekukan karena proses audit aktif. Tidak dapat menambah stok masuk.",
  },
} satisfies Record<StockReceiptError["code"], { status: number; message: string }>;

export async function POST(request: Request) {
  const authorization = await authorizeApi("inventory:stock:add");
  if (!authorization.authorized) return authorization.response;

  const rejected = validateMutationRequest(request, ["multipart/form-data"]);
  if (rejected) return rejected;

  const parsed = await readUnitPhotoForm(
    request,
    (raw) => receiveStockInputSchema.parse(raw),
    () => 1,
  ).catch((error: unknown) => {
    if (error instanceof PayloadTooLargeError) {
      return Response.json(
        { error: "PAYLOAD_TOO_LARGE", message: "Ukuran penerimaan stok melebihi batas upload." },
        { status: 413, headers },
      );
    }

    if (
      error instanceof SyntaxError ||
      error instanceof TypeError ||
      error instanceof ZodError
    ) {
      return Response.json(
        { error: "INVALID_INPUT", message: "Periksa kembali data penerimaan stok." },
        { status: 400, headers },
      );
    }

    throw error;
  });

  if (parsed instanceof Response) return parsed;
  if (await isItemOutsideDepartments(parsed.body.itemId, getOperableDepartments(authorization.user.roles))) {
    return departmentForbidden();
  }

  const storedPhotos: { key: string; sha256: string }[] = [];
  let keepPhotos = false;

  try {
    for (const file of parsed.photos[0] ?? []) {
      const bytes = await prepareUnitPhoto(file);
      const sha256 = createHash("sha256")
        .update(Buffer.from(await file.arrayBuffer()))
        .digest("hex");
      storedPhotos.push({ key: await storeUnitPhoto(bytes), sha256 });
    }

    const result = await db.$transaction(async (tx) => {
      const result = await receiveStock(
        tx,
        parsed.body,
        authorization.user.id,
        storedPhotos,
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

    if (error instanceof StockReceiptError) {
      const { status, message } = receiptErrors[error.code];
      return Response.json({ error: error.code, message }, { status, headers });
    }

    throw error;
  } finally {
    if (!keepPhotos) {
      const cleanup = await Promise.allSettled(
        storedPhotos.map(({ key }) => removeUnitPhoto(key)),
      );
      if (cleanup.some((result) => result.status === "rejected")) {
        console.error("Failed to clean up draft stock receipt photos", {
          requestId: parsed.body.requestId,
        });
      }
    }
  }
}

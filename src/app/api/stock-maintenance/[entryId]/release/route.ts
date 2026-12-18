import { ZodError } from "zod";
import { departmentForbidden, isMaintenanceEntryOutsideDepartments } from "@/server/department-scope";
import { getOperableDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readJsonBody, PayloadTooLargeError } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";
import {
  releaseStockMaintenance,
  StockMaintenanceError,
} from "@/server/stock-maintenance";

const headers = { "Cache-Control": "no-store" };

const releaseErrors: Record<StockMaintenanceError["code"], { status: number; message: string }> = {
  AUDIT_FROZEN: {
    status: 409,
    message: "Stok barang ini sedang dibekukan selama audit aktif. Rilis ke stok siap sementara tidak dapat dilakukan.",
  },
  ITEM_UNAVAILABLE: {
    status: 409,
    message: "Barang tidak tersedia.",
  },
  LOCATION_UNAVAILABLE: {
    status: 409,
    message: "Lokasi tujuan tidak tersedia.",
  },
  STOCK_UNAVAILABLE: {
    status: 409,
    message: "Saldo maintenance di gudang tidak mencukupi.",
  },
  ENTRY_NOT_FOUND: {
    status: 404,
    message: "Kasus maintenance tidak ditemukan.",
  },
  RELEASE_EXCEEDS_REMAINING: {
    status: 409,
    message: "Jumlah rilis melebihi sisa dalam maintenance.",
  },
  VERIFY_EXCEEDS_PENDING: {
    status: 409,
    message: "Jumlah verifikasi melebihi jumlah yang pending verifikasi.",
  },
  REQUEST_MISMATCH: {
    status: 409,
    message: "ID permintaan ini sudah dipakai untuk operasi lain.",
  },
};

export async function POST(
  request: Request,
  context: { params: Promise<{ entryId: string }> },
) {
  const auth = await authorizeApi("inspection:verify");
  if (!auth.authorized) return auth.response;

  const rejected = validateMutationRequest(request, ["application/json"]);
  if (rejected) return rejected;

  const { entryId } = await context.params;
  if (await isMaintenanceEntryOutsideDepartments(entryId, getOperableDepartments(auth.user.roles))) {
    return departmentForbidden();
  }

  try {
    const body = await readJsonBody(request);
    const result = await db.$transaction((tx) =>
      releaseStockMaintenance(tx, entryId, body, auth.user.id),
    );
    return Response.json(result, { status: 201, headers });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return Response.json({ error: "PAYLOAD_TOO_LARGE", message: "Ukuran payload terlalu besar." }, { status: 413, headers });
    }
    if (error instanceof SyntaxError || error instanceof ZodError) {
      return Response.json({ error: "INVALID_INPUT", message: "Periksa kembali data rilis maintenance." }, { status: 400, headers });
    }
    if (error instanceof StockMaintenanceError) {
      const { status, message } = releaseErrors[error.code];
      return Response.json({ error: error.code, message }, { status, headers });
    }
    throw error;
  }
}

import { ZodError } from "zod";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readJsonBody, PayloadTooLargeError } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";
import {
  createStockMaintenanceFromAvailable,
  StockMaintenanceError,
} from "@/server/stock-maintenance";
import { getAccessibleDepartments, getOperableDepartments } from "@/lib/permissions";
import { departmentForbidden, isItemOutsideDepartments } from "@/server/department-scope";

const headers = { "Cache-Control": "no-store" };

const maintenanceErrors: Record<StockMaintenanceError["code"], { status: number; message: string }> = {
  AUDIT_FROZEN: {
    status: 409,
    message: "Stok barang ini sedang dibekukan karena proses audit aktif.",
  },
  ITEM_UNAVAILABLE: {
    status: 409,
    message: "Barang tidak tersedia atau tidak aktif.",
  },
  LOCATION_UNAVAILABLE: {
    status: 409,
    message: "Lokasi penyimpanan tidak tersedia.",
  },
  STOCK_UNAVAILABLE: {
    status: 409,
    message: "Stok tersedia tidak mencukupi.",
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

export async function GET() {
  const auth = await authorizeApi("maintenance:view");
  if (!auth.authorized) return auth.response;

  const departments = getAccessibleDepartments(auth.user.roles);

  const entries = await db.stockMaintenanceEntry.findMany({
    where: { item: { department: { in: departments } } },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      item: { select: { id: true, name: true, department: true } },
      location: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true, email: true } },
      releases: {
        orderBy: { createdAt: "desc" },
        include: {
          location: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
        },
      },
    },
  });

  return Response.json({ entries }, { headers });
}

export async function POST(request: Request) {
  const auth = await authorizeApi("maintenance:handover");
  if (!auth.authorized) return auth.response;

  const rejected = validateMutationRequest(request, ["application/json"]);
  if (rejected) return rejected;

  try {
    const body = await readJsonBody(request);
    const requestedItem = (body as { itemId?: unknown } | null)?.itemId;
    if (typeof requestedItem === "string" && await isItemOutsideDepartments(requestedItem, getOperableDepartments(auth.user.roles))) {
      return departmentForbidden();
    }
    const entry = await db.$transaction((tx) =>
      createStockMaintenanceFromAvailable(tx, body, auth.user.id),
    );
    return Response.json({ entry }, { status: 201, headers });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return Response.json({ error: "PAYLOAD_TOO_LARGE", message: "Ukuran payload terlalu besar." }, { status: 413, headers });
    }
    if (error instanceof SyntaxError || error instanceof ZodError) {
      return Response.json({ error: "INVALID_INPUT", message: "Periksa kembali data maintenance." }, { status: 400, headers });
    }
    if (error instanceof StockMaintenanceError) {
      const { status, message } = maintenanceErrors[error.code];
      return Response.json({ error: error.code, message }, { status, headers });
    }
    throw error;
  }
}

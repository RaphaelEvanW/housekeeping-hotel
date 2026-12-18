import "server-only";

import { ZodError } from "zod";
import { PayloadTooLargeError } from "@/server/read-json-body";
import { StockAuditError } from "@/server/stock-audit";

export const auditHeaders = { "Cache-Control": "no-store" };

const statusByCode: Record<StockAuditError["code"], number> = {
  AUDIT_NOT_FOUND: 404,
  SCOPE_ITEM_NOT_FOUND: 404,
  CHECK_NOT_FOUND: 404,
  INVALID_STATUS: 409,
  EMPTY_SCOPE: 409,
  PARALLEL_ACTIVE_CONFLICT: 409,
  RESERVE_EXCEEDS_AVAILABLE: 400,
  WAREHOUSE_QTY_REQUIRED: 400,
  REASON_REQUIRED: 400,
  VERIFIED_QTY_REQUIRED: 400,
  INCOMPLETE_AUDIT: 409,
  NO_STORAGE_LOCATION: 409,
  INSUFFICIENT_READY_STOCK: 409,
};

export function handleAuditError(error: unknown) {
  if (error instanceof PayloadTooLargeError) {
    return Response.json(
      { error: "PAYLOAD_TOO_LARGE", message: "Ukuran payload terlalu besar." },
      { status: 413, headers: auditHeaders },
    );
  }
  if (error instanceof SyntaxError || error instanceof ZodError) {
    return Response.json(
      { error: "INVALID_INPUT", message: "Periksa kembali data yang dimasukkan." },
      { status: 400, headers: auditHeaders },
    );
  }
  if (error instanceof StockAuditError) {
    return Response.json(
      { error: error.code, message: error.message },
      { status: statusByCode[error.code], headers: auditHeaders },
    );
  }
  throw error;
}

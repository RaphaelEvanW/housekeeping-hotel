import { ZodError } from "zod";

import { authorizeApi } from "@/server/authorize-api";
import { getOperableDepartments } from "@/lib/permissions";
import { departmentForbidden, legacyUnitBodyOutsideDepartments } from "@/server/department-scope";
import { confirmStockLoss } from "@/server/confirm-stock-loss";
import { PayloadTooLargeError, readJsonBody } from "@/server/read-json-body";
import { StockMissingError } from "@/server/report-stock-missing";
import { validateMutationRequest } from "@/server/validate-mutation-request";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const authorization = await authorizeApi("inventory:unit:missing:confirm-loss");
  if (!authorization.authorized) return authorization.response;
  const rejected = validateMutationRequest(request);
  if (rejected) return rejected;

  try {
    const body = await readJsonBody(request);
    if (await legacyUnitBodyOutsideDepartments(body, getOperableDepartments(authorization.user.roles))) {
      return departmentForbidden();
    }
    const result = await confirmStockLoss(body, authorization.user.id);
    return Response.json(result, { status: result.replayed ? 200 : 201, headers });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return Response.json({ error: "PAYLOAD_TOO_LARGE", message: error.message }, { status: 413, headers });
    }
    if (error instanceof SyntaxError || error instanceof ZodError) {
      return Response.json({
        error: "INVALID_INPUT",
        message: "Periksa laporan, catatan, dan waktu perubahan unit.",
        ...(error instanceof ZodError ? {
          issues: error.issues.map(issue => ({ path: issue.path.join("."), message: issue.message })),
        } : {}),
      }, { status: 400, headers });
    }
    if (error instanceof StockMissingError) {
      return Response.json({ error: error.code, message: error.message }, {
        status: error.code === "UNIT_NOT_FOUND" || error.code === "REPORT_NOT_FOUND" ? 404 : 409,
        headers,
      });
    }
    throw error;
  }
}

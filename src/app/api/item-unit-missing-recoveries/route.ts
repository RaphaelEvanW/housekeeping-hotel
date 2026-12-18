import { ZodError } from "zod";

import { authorizeApi } from "@/server/authorize-api";
import { getOperableDepartments } from "@/lib/permissions";
import { departmentForbidden, legacyUnitBodyOutsideDepartments } from "@/server/department-scope";
import { PayloadTooLargeError, readJsonBody } from "@/server/read-json-body";
import { StockMissingError } from "@/server/report-stock-missing";
import { recoverStockUnit } from "@/server/recover-stock-unit";
import { validateMutationRequest } from "@/server/validate-mutation-request";

const headers = { "Cache-Control": "no-store" };
const notFoundCodes = ["UNIT_NOT_FOUND", "REPORT_NOT_FOUND"];
const badRequestCodes = ["CONDITION_CONFLICT", "INVALID_TIME", "INVALID_LOCATION"];

export async function POST(request: Request) {
  const authorization = await authorizeApi("inventory:unit:missing:recover");
  if (!authorization.authorized) return authorization.response;

  const rejected = validateMutationRequest(request);
  if (rejected) return rejected;

  try {
    const body = await readJsonBody(request);
    if (await legacyUnitBodyOutsideDepartments(body, getOperableDepartments(authorization.user.roles))) {
      return departmentForbidden();
    }
    const result = await recoverStockUnit(
      body,
      authorization.user.id,
      "MISSING",
    );

    return Response.json(result, {
      status: result.replayed ? 200 : 201,
      headers,
    });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return Response.json(
        { error: "PAYLOAD_TOO_LARGE", message: error.message },
        { status: 413, headers },
      );
    }

    if (error instanceof SyntaxError || error instanceof ZodError) {
      return Response.json({
        error: "INVALID_INPUT",
        message: "Periksa laporan MISSING, waktu penerimaan, lokasi, kondisi, dan catatan.",
        ...(error instanceof ZodError ? {
          issues: error.issues.map(issue => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        } : {}),
      }, { status: 400, headers });
    }

    if (error instanceof StockMissingError) {
      return Response.json(
        { error: error.code, message: error.message },
        {
          status: notFoundCodes.includes(error.code)
            ? 404
            : badRequestCodes.includes(error.code) ? 400 : 409,
          headers,
        },
      );
    }

    throw error;
  }
}

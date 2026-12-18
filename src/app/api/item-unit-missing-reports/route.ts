import { ZodError } from "zod";

import { authorizeApi } from "@/server/authorize-api";
import { getOperableDepartments } from "@/lib/permissions";
import { departmentForbidden, legacyUnitBodyOutsideDepartments } from "@/server/department-scope";
import { listStockMissingReports } from "@/server/list-stock-missing-reports";
import { PayloadTooLargeError, readJsonBody } from "@/server/read-json-body";
import { reportStockMissing, StockMissingError } from "@/server/report-stock-missing";
import { validateMutationRequest } from "@/server/validate-mutation-request";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const authorization = await authorizeApi("loss:view");
  if (!authorization.authorized) return authorization.response;

  const query = new URL(request.url).searchParams;
  if ([...query.keys()].some(key => query.getAll(key).length > 1)) {
    return Response.json(
      {
        error: "INVALID_INPUT",
        message: "Parameter daftar laporan tidak boleh berulang.",
      },
      { status: 400, headers },
    );
  }

  try {
    return Response.json(
      await listStockMissingReports(Object.fromEntries(query)),
      { headers },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return Response.json(
        {
          error: "INVALID_INPUT",
          message: "Parameter daftar laporan stok tidak valid.",
          issues: error.issues.map(issue => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400, headers },
      );
    }

    throw error;
  }
}

export async function POST(request: Request) {
  const authorization = await authorizeApi("inventory:unit:missing:report");
  if (!authorization.authorized) return authorization.response;
  const rejected = validateMutationRequest(request);
  if (rejected) return rejected;

  try {
    const body = await readJsonBody(request);
    if (await legacyUnitBodyOutsideDepartments(body, getOperableDepartments(authorization.user.roles))) {
      return departmentForbidden();
    }
    const result = await reportStockMissing(body, authorization.user.id);
    return Response.json(result, { status: result.replayed ? 200 : 201, headers });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return Response.json({ error: "PAYLOAD_TOO_LARGE", message: error.message }, { status: 413, headers });
    }
    if (error instanceof SyntaxError || error instanceof ZodError) {
      return Response.json({
        error: "INVALID_INPUT",
        message: "Periksa unit dan catatan laporan.",
        ...(error instanceof ZodError ? {
          issues: error.issues.map(issue => ({ path: issue.path.join("."), message: issue.message })),
        } : {}),
      }, { status: 400, headers });
    }
    if (error instanceof StockMissingError) {
      return Response.json({ error: error.code, message: error.message }, {
        status: error.code === "UNIT_NOT_FOUND" ? 404 : 409,
        headers,
      });
    }
    throw error;
  }
}

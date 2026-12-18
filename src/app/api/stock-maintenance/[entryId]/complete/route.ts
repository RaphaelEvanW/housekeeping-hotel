import { ZodError } from "zod";
import { departmentForbidden, isMaintenanceEntryOutsideDepartments } from "@/server/department-scope";
import { getOperableDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readJsonBody, PayloadTooLargeError } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";
import { completeStockMaintenance } from "@/server/stock-maintenance";
import { stockMaintenanceFailure } from "@/server/stock-maintenance-response";

const headers = { "Cache-Control": "no-store" };

export async function POST(
  request: Request,
  context: { params: Promise<{ entryId: string }> },
) {
  const auth = await authorizeApi("maintenance:receive");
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
      completeStockMaintenance(tx, entryId, body, auth.user.id),
    );
    return Response.json(result, { status: 201, headers });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return Response.json({ error: "PAYLOAD_TOO_LARGE", message: "Ukuran payload terlalu besar." }, { status: 413, headers });
    }
    if (error instanceof SyntaxError || error instanceof ZodError) {
      return Response.json({ error: "INVALID_INPUT", message: "Periksa kembali data maintenance." }, { status: 400, headers });
    }
    const failure = stockMaintenanceFailure(error);
    if (failure) return Response.json(failure.body, { status: failure.status, headers });
    throw error;
  }
}

import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readJsonBody } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";
import { recordWarehouseInspection } from "@/server/stock-audit";
import { auditHeaders, handleAuditError } from "@/server/stock-audit-http";

export async function POST(
  request: Request,
  context: { params: Promise<{ auditId: string; scopeItemId: string }> },
) {
  const auth = await authorizeApi("audit:manage");
  if (!auth.authorized) return auth.response;

  const rejected = validateMutationRequest(request, ["application/json"]);
  if (rejected) return rejected;

  const { auditId, scopeItemId } = await context.params;
  try {
    const body = await readJsonBody(request);
    const scopeItem = await db.$transaction((tx) =>
      recordWarehouseInspection(tx, auditId, scopeItemId, body, auth.user.id),
    );
    return Response.json({ scopeItem }, { headers: auditHeaders });
  } catch (error) {
    return handleAuditError(error);
  }
}

import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readJsonBody } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";
import { cancelStockAudit } from "@/server/stock-audit";
import { auditHeaders, handleAuditError } from "@/server/stock-audit-http";

export async function POST(
  request: Request,
  context: { params: Promise<{ auditId: string }> },
) {
  const auth = await authorizeApi("audit:manage");
  if (!auth.authorized) return auth.response;

  const rejected = validateMutationRequest(request, ["application/json"]);
  if (rejected) return rejected;

  const { auditId } = await context.params;
  try {
    const body = (await readJsonBody(request).catch(() => ({}))) as { notes?: string };
    const result = await db.$transaction((tx) =>
      cancelStockAudit(tx, auditId, auth.user.id, body.notes),
    );
    return Response.json(result, { headers: auditHeaders });
  } catch (error) {
    return handleAuditError(error);
  }
}

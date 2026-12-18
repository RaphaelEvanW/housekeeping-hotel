import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { validateMutationRequest } from "@/server/validate-mutation-request";
import { completeStockAudit } from "@/server/stock-audit";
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
    const result = await db.$transaction((tx) =>
      completeStockAudit(tx, auditId, auth.user.id),
    );
    return Response.json(result, { headers: auditHeaders });
  } catch (error) {
    return handleAuditError(error);
  }
}

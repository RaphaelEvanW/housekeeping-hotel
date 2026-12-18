import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readJsonBody } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";
import { recordAuditCheckVerification } from "@/server/stock-audit";
import { auditHeaders, handleAuditError } from "@/server/stock-audit-http";

export async function POST(
  request: Request,
  context: { params: Promise<{ auditId: string; checkId: string }> },
) {
  const auth = await authorizeApi("audit:manage");
  if (!auth.authorized) return auth.response;

  const rejected = validateMutationRequest(request, ["application/json"]);
  if (rejected) return rejected;

  const { auditId, checkId } = await context.params;
  try {
    const body = await readJsonBody(request);
    const check = await db.$transaction((tx) =>
      recordAuditCheckVerification(tx, auditId, checkId, body, auth.user.id),
    );
    return Response.json({ check }, { headers: auditHeaders });
  } catch (error) {
    return handleAuditError(error);
  }
}

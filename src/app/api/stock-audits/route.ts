import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readJsonBody } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";
import { createStockAudit, listStockAudits } from "@/server/stock-audit";
import { auditHeaders, handleAuditError } from "@/server/stock-audit-http";

export async function GET() {
  const auth = await authorizeApi("audit:view");
  if (!auth.authorized) return auth.response;

  const audits = await listStockAudits();
  return Response.json({ audits }, { headers: auditHeaders });
}

export async function POST(request: Request) {
  const auth = await authorizeApi("audit:manage");
  if (!auth.authorized) return auth.response;

  const rejected = validateMutationRequest(request, ["application/json"]);
  if (rejected) return rejected;

  try {
    const body = await readJsonBody(request);
    const audit = await db.$transaction((tx) =>
      createStockAudit(tx, body, auth.user.id),
    );
    return Response.json({ audit }, { status: 201, headers: auditHeaders });
  } catch (error) {
    return handleAuditError(error);
  }
}

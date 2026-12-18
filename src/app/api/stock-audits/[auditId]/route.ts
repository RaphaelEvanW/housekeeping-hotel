import { authorizeApi } from "@/server/authorize-api";
import { getStockAuditDetail } from "@/server/stock-audit";
import { auditHeaders } from "@/server/stock-audit-http";

export async function GET(
  _request: Request,
  context: { params: Promise<{ auditId: string }> },
) {
  const auth = await authorizeApi("audit:view");
  if (!auth.authorized) return auth.response;

  const { auditId } = await context.params;
  const audit = await getStockAuditDetail(auditId);
  if (!audit) {
    return Response.json(
      { error: "AUDIT_NOT_FOUND", message: "Sesi audit tidak ditemukan." },
      { status: 404, headers: auditHeaders },
    );
  }

  return Response.json({ audit }, { headers: auditHeaders });
}

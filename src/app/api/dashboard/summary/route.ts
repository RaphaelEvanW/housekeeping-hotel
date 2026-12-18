import { getAccessibleDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { getDashboardSummary } from "@/server/dashboard-summary";

export async function GET() {
  const authorization = await authorizeApi("dashboard:view");
  if (!authorization.authorized) return authorization.response;

  const departments = getAccessibleDepartments(authorization.user.roles);

  return Response.json(
    await getDashboardSummary(departments, { includeActivity: true }),
    { headers: { "Cache-Control": "no-store" } },
  );
}

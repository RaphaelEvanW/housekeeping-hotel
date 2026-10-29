import { authorizeApi } from "@/server/authorize-api";
import { getDashboardSummary } from "@/server/dashboard-summary";

export async function GET() {
  const authorization = await authorizeApi("dashboard:view");
  if (!authorization.authorized) return authorization.response;

  return Response.json(await getDashboardSummary(), {
    headers: { "Cache-Control": "no-store" },
  });
}

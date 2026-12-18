import { ZodError } from "zod";
import { authorizeApi } from "@/server/authorize-api";
import { listItemsInputSchema } from "@/server/list-items-input";
import { listMaintenanceCandidates } from "@/server/maintenance-candidates";
export async function GET(request: Request) {
  const authorization = await authorizeApi("maintenance:handover");
  if (!authorization.authorized) return authorization.response;
  const headers = { "Cache-Control": "no-store" };
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = listItemsInputSchema.parse(params);
    const result = await listMaintenanceCandidates({ ...params, page: String(parsed.page), pageSize: String(parsed.pageSize) });
    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof ZodError) return Response.json({ error: "INVALID_INPUT", message: "Pencarian, status, atau halaman tidak valid." }, { status: 400, headers });
    throw error;
  }
}

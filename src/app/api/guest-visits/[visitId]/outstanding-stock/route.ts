import { getOperableDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { guestVisitIdSchema } from "@/server/guest-visit-input";
import { listStockOutstanding } from "@/server/list-stock-outstanding";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(
  request: Request,
  context: { params: Promise<{ visitId: string }> },
) {
  const authorization = await authorizeApi("returns:create");
  if (!authorization.authorized) return authorization.response;

  const { visitId } = await context.params;
  const query = new URL(request.url).searchParams;
  const cursor = query.get("cursor");

  if (
    !guestVisitIdSchema.safeParse(visitId).success ||
    query.getAll("cursor").length > 1 ||
    (cursor !== null && !guestVisitIdSchema.safeParse(cursor).success)
  ) {
    return Response.json(
      { error: "INVALID_INPUT", message: "Parameter daftar sisa pinjaman tidak valid." },
      { status: 400, headers },
    );
  }

  const result = await listStockOutstanding(visitId, getOperableDepartments(authorization.user.roles), cursor);

  if (!result) {
    return Response.json(
      { error: "NOT_FOUND", message: "Kunjungan tidak ditemukan." },
      { status: 404, headers },
    );
  }

  return Response.json(result, { headers });
}

import { ZodError } from "zod";

import { authorizeApi } from "@/server/authorize-api";
import { listGuestBorrowings } from "@/server/list-guest-borrowings";

const headers = { "Cache-Control": "no-store" };
const allowedQueryKeys = ["status", "page", "pageSize"];

export async function GET(
  request: Request,
  context: { params: Promise<{ borrowingId: string }> },
) {
  const authorization = await authorizeApi("borrowing:view");
  if (!authorization.authorized) return authorization.response;

  const { borrowingId } = await context.params;
  const query = new URL(request.url).searchParams;

  if ([...query.keys()].some(
    key => !allowedQueryKeys.includes(key) || query.getAll(key).length > 1,
  )) {
    return Response.json(
      {
        error: "INVALID_INPUT",
        message: "Parameter detail peminjaman tidak valid atau berulang.",
      },
      { status: 400, headers },
    );
  }

  try {
    const result = await listGuestBorrowings(
      {
        borrowingId,
        status: query.get("status") ?? undefined,
        page: query.get("page") ?? undefined,
        pageSize: query.get("pageSize") ?? undefined,
      },
      "BORROWING",
    );

    if (!result) {
      return Response.json(
        { error: "NOT_FOUND", message: "Transaksi peminjaman tidak ditemukan." },
        { status: 404, headers },
      );
    }

    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof ZodError) {
      return Response.json(
        {
          error: "INVALID_INPUT",
          message: "ID transaksi atau parameter detail peminjaman tidak valid.",
        },
        { status: 400, headers },
      );
    }

    throw error;
  }
}

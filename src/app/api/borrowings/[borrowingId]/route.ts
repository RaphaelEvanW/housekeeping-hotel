import { z, ZodError } from "zod";

import { getViewableDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { isBorrowingOutsideDepartments } from "@/server/department-scope";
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
    // A borrowing whose lines all belong to another department looks like a missing one.
    if (z.string().uuid().safeParse(borrowingId).success
      && await isBorrowingOutsideDepartments(borrowingId, getViewableDepartments(authorization.user.roles))) {
      return Response.json(
        { error: "NOT_FOUND", message: "Transaksi peminjaman tidak ditemukan." },
        { status: 404, headers },
      );
    }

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

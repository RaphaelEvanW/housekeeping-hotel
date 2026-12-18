import { z } from "zod";

import { getAccessibleDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { getItemStockSummaries } from "@/server/item-stock-summary";

const headers = { "Cache-Control": "no-store" };

/** Quantity summary of one item type, used by the borrowing form to show the ready stock. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ itemId: string }> },
) {
  const authorization = await authorizeApi("borrowing:create");
  if (!authorization.authorized) return authorization.response;

  const { itemId } = await context.params;
  if (!z.string().uuid().safeParse(itemId).success) {
    return Response.json(
      { error: "INVALID_INPUT", message: "ID barang tidak valid." },
      { status: 400, headers },
    );
  }

  const summaries = await getItemStockSummaries(
    [itemId],
    getAccessibleDepartments(authorization.user.roles),
  );
  const summary = summaries.get(itemId);
  if (!summary) {
    return Response.json(
      { error: "ITEM_NOT_FOUND", message: "Jenis barang tidak ditemukan." },
      { status: 404, headers },
    );
  }

  return Response.json({ itemId, ...summary }, { headers });
}

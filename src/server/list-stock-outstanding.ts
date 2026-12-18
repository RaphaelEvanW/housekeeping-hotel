import "server-only";

import type { Department } from "@/generated/prisma/client";
import { db } from "@/server/db";

export const STOCK_OUTSTANDING_PAGE_SIZE = 50;

/** Open quantity-stock loans of a guest visit limited to `departments`, or null when the visit does not exist. */
export async function listStockOutstanding(visitId: string, departments: readonly Department[], cursor?: string | null) {
  const [visit, rows] = await Promise.all([
    db.guestVisit.findUnique({ where: { id: visitId }, select: { id: true } }),
    db.stockBorrowingLine.findMany({
      where: {
        borrowing: { guestVisitId: visitId },
        outstandingQuantity: { gt: 0 },
        item: { department: { in: [...departments] } },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: "asc" },
      take: STOCK_OUTSTANDING_PAGE_SIZE + 1,
      select: {
        id: true,
        outstandingQuantity: true,
        item: { select: { id: true, name: true, department: true } },
        borrowing: { select: { id: true, issuedAt: true } },
      },
    }),
  ]);
  if (!visit) return null;
  const lines = rows.slice(0, STOCK_OUTSTANDING_PAGE_SIZE);
  return {
    lines,
    nextCursor: rows.length > STOCK_OUTSTANDING_PAGE_SIZE ? lines.at(-1)?.id ?? null : null,
  };
}

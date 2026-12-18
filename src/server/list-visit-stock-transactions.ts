import "server-only";

import type { Department } from "@/generated/prisma/client";
import { db } from "@/server/db";

const TRANSACTION_LIMIT = 20;

/** Quantity-stock borrowings and return batches of one visit, with their guest signature. */
export async function listVisitStockTransactions(visitId: string, departments: readonly Department[]) {
  const inScope = { item: { department: { in: [...departments] } } };
  const [borrowings, returns, returned] = await Promise.all([
    db.borrowing.findMany({
      where: { guestVisitId: visitId, stockLines: { some: inScope } },
      orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
      take: TRANSACTION_LIMIT,
      select: {
        id: true,
        issuedAt: true,
        signatureKey: true,
        signerName: true,
        issuedBy: { select: { name: true } },
        stockLines: { where: inScope, select: { id: true, issuedQuantity: true, item: { select: { name: true } } } },
      },
    }),
    db.returnBatch.findMany({
      where: { guestVisitId: visitId, stockLines: { some: { stockBorrowingLine: inScope } } },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      take: TRANSACTION_LIMIT,
      select: {
        id: true,
        receivedAt: true,
        signatureKey: true,
        signerName: true,
        receivedBy: { select: { name: true } },
        stockLines: {
          where: { stockBorrowingLine: inScope },
          select: { id: true, quantity: true, condition: true, stockBorrowingLine: { select: { item: { select: { name: true } } } } },
        },
      },
    }),
    // Total pieces received back for this visit (not capped like the list above).
    db.stockReturnLine.aggregate({
      where: { returnBatch: { guestVisitId: visitId }, stockBorrowingLine: inScope },
      _sum: { quantity: true },
    }),
  ]);

  return {
    returnedQuantity: returned._sum.quantity ?? 0,
    borrowings: borrowings.map(({ signatureKey, ...row }) => ({ ...row, hasSignature: signatureKey !== null })),
    returns: returns.map(({ signatureKey, ...row }) => ({ ...row, hasSignature: signatureKey !== null })),
  };
}

import "server-only";

import type { Prisma } from "@/generated/prisma/client";

type DecrementStockBorrowingInput = {
  borrowingLineId: string;
  guestVisitId: string;
  quantity: number;
};

export async function decrementStockBorrowingQuantity(
  tx: Prisma.TransactionClient,
  input: DecrementStockBorrowingInput,
): Promise<boolean> {
  const { borrowingLineId, guestVisitId, quantity } = input;

  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2_147_483_647) {
    throw new RangeError("Invalid stock return quantity");
  }

  const { count } = await tx.stockBorrowingLine.updateMany({
    where: {
      id: borrowingLineId,
      borrowing: { guestVisitId },
      outstandingQuantity: { gte: quantity },
    },
    data: {
      outstandingQuantity: { decrement: quantity },
    },
  });

  return count === 1;
}

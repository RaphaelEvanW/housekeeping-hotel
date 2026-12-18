import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";

import { db } from "../../src/server/db";
import type { Prisma } from "../../src/generated/prisma/client";
import { decrementStockBorrowingQuantity } from "../../src/server/stock-borrowing-quantity";

afterAll(() => db.$disconnect());

async function createFixture(tx: Prisma.TransactionClient) {
  const suffix = randomUUID();
  const actor = await tx.user.create({
    data: { name: "Stock borrowing quantity test", email: `${suffix}@example.test` },
  });
  const visit = await tx.guestVisit.create({
    data: {
      primaryGuestName: "Test Guest",
      normalizedPrimaryGuestName: "test guest",
      roomNumber: "0101",
      bookingNumber: `TEST-${suffix}`,
      checkInDate: new Date("2026-11-05T00:00:00.000Z"),
      plannedCheckoutDate: new Date("2026-11-06T00:00:00.000Z"),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  const item = await tx.item.create({
    data: {
      name: `Setrika ${suffix}`,
      normalizedName: `setrika ${suffix}`,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  const borrowing = await tx.borrowing.create({
    data: {
      guestVisitId: visit.id,
      requestHash: "a".repeat(64),
      primaryGuestNameSnapshot: visit.primaryGuestName ?? "Tamu",
      roomNumberSnapshot: visit.roomNumber,
      issuedById: actor.id,
    },
  });
  const line = await tx.stockBorrowingLine.create({
    data: {
      borrowingId: borrowing.id,
      itemId: item.id,
      issuedQuantity: 5,
      outstandingQuantity: 5,
    },
  });
  const location = await tx.location.create({
    data: { code: `TEST-${suffix}`, name: "Gudang tes", isActive: true },
  });

  return { actor, visit, item, borrowing, line, location };
}

async function deleteFixture(tx: Prisma.TransactionClient, fixture: Awaited<ReturnType<typeof createFixture>>) {
  await tx.stockBorrowingLine.delete({ where: { id: fixture.line.id } });
  await tx.borrowing.delete({ where: { id: fixture.borrowing.id } });
  await tx.item.delete({ where: { id: fixture.item.id } });
  await tx.guestVisit.delete({ where: { id: fixture.visit.id } });
  await tx.location.delete({ where: { id: fixture.location.id } });
  await tx.user.delete({ where: { id: fixture.actor.id } });
}

it("accepts only one of two concurrent returns of 3 when 5 remain", async () => {
  const fixture = await db.$transaction((tx) => createFixture(tx));

  try {
    const attempt = () =>
      db.$transaction((tx) =>
        decrementStockBorrowingQuantity(tx, {
          borrowingLineId: fixture.line.id,
          guestVisitId: fixture.visit.id,
          quantity: 3,
        }),
      );

    const results = await Promise.allSettled([attempt(), attempt()]);
    const values = results.map((result) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });

    expect(values.sort()).toEqual([false, true]);

    const saved = await db.stockBorrowingLine.findUniqueOrThrow({
      where: { id: fixture.line.id },
    });
    expect(saved.issuedQuantity).toBe(5);
    expect(saved.outstandingQuantity).toBe(2);
  } finally {
    await db.$transaction((tx) => deleteFixture(tx, fixture));
  }
});


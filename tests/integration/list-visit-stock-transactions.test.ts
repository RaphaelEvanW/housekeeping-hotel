import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";

import { db } from "../../src/server/db";
import { issueStockBorrowing } from "../../src/server/issue-stock-borrowing";
import { receiveStockReturn } from "../../src/server/receive-stock-return";
import { listVisitStockTransactions } from "../../src/server/list-visit-stock-transactions";

let actorId: string;
let locationId: string;
let visitId: string;
let hkItem: string;
let fbItem: string;

beforeEach(async () => {
  const suffix = randomUUID();
  actorId = (await db.user.create({ data: { name: "Tx list test", email: `${suffix}@example.test` } })).id;
  const item = async (department: "HK" | "FB") =>
    (await db.item.create({ data: { name: `${department} ${suffix}`, normalizedName: `${department} ${suffix}`.toLowerCase(), department, createdById: actorId, updatedById: actorId } })).id;
  hkItem = await item("HK");
  fbItem = await item("FB");
  locationId = (await db.location.create({ data: { code: `T-${suffix}`, name: "Gudang tx" } })).id;
  await db.stockBalance.createMany({ data: [hkItem, fbItem].map((itemId) => ({ itemId, locationId, status: "READY" as const, quantity: 3 })) });
  visitId = (await db.guestVisit.create({ data: { roomNumber: `T-${suffix.slice(0, 8)}`, createdById: actorId, updatedById: actorId } })).id;
});

afterEach(async () => {
  const items = { in: [hkItem, fbItem] };
  await db.$transaction([
    db.stockReturnLine.deleteMany({ where: { returnBatch: { guestVisitId: visitId } } }),
    db.returnBatch.deleteMany({ where: { guestVisitId: visitId } }),
    db.stockMovement.deleteMany({ where: { itemId: items } }),
    db.stockIssueAllocation.deleteMany({ where: { stockBorrowingLine: { itemId: items } } }),
    db.stockBorrowingLine.deleteMany({ where: { itemId: items } }),
    db.stockBorrowingPhoto.deleteMany({ where: { borrowing: { guestVisitId: visitId } } }),
    db.borrowing.deleteMany({ where: { guestVisitId: visitId } }),
    db.stockBalance.deleteMany({ where: { itemId: items } }),
    db.guestVisit.deleteMany({ where: { id: visitId } }),
    db.item.deleteMany({ where: { id: items } }),
    db.location.deleteMany({ where: { id: locationId } }),
    db.user.delete({ where: { id: actorId } }),
  ]);
});

afterAll(() => db.$disconnect());

it("lists signed borrowings of a visit and hides lines of other departments", async () => {
  const requestId = randomUUID();
  await db.$transaction((tx) =>
    issueStockBorrowing(
      tx,
      { requestId, guestVisitId: visitId, signerName: "Tamu Tes", lines: [{ itemId: hkItem, quantity: 1 }, { itemId: fbItem, quantity: 2 }] },
      actorId,
      [{ key: `test-${randomUUID()}`, sha256: "a".repeat(64) }],
      `${randomUUID()}.webp`,
    ),
  );

  const hk = await listVisitStockTransactions(visitId, ["HK"]);
  expect(hk.returns).toEqual([]);
  expect(hk.borrowings).toHaveLength(1);
  expect(hk.borrowings[0]).toMatchObject({ id: requestId, hasSignature: true, signerName: "Tamu Tes" });
  expect(hk.borrowings[0].stockLines.map((line) => line.issuedQuantity)).toEqual([1]);

  const both = await listVisitStockTransactions(visitId, ["HK", "FB"]);
  expect(both.borrowings[0].stockLines).toHaveLength(2);
  expect((await listVisitStockTransactions(visitId, [])).borrowings).toEqual([]);
});

it("totals every piece received back for the visit, limited to the allowed departments", async () => {
  await db.$transaction((tx) =>
    issueStockBorrowing(
      tx,
      { requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId: hkItem, quantity: 2 }, { itemId: fbItem, quantity: 2 }] },
      actorId,
      [{ key: `test-${randomUUID()}`, sha256: "a".repeat(64) }],
      `${randomUUID()}.webp`,
    ),
  );
  expect((await listVisitStockTransactions(visitId, ["HK"])).returnedQuantity).toBe(0);

  const lines = await db.stockBorrowingLine.findMany({ where: { itemId: { in: [hkItem, fbItem] } } });
  const byItem = (itemId: string) => lines.find((line) => line.itemId === itemId)!.id;
  await db.$transaction((tx) =>
    receiveStockReturn(tx, {
      requestId: randomUUID(),
      guestVisitId: visitId,
      defaultLocationId: locationId,
      lines: [
        { borrowingLineId: byItem(hkItem), quantity: 1, condition: "GOOD", needsCare: false },
        { borrowingLineId: byItem(fbItem), quantity: 2, condition: "GOOD", needsCare: false },
      ],
    }, actorId, [], `${randomUUID()}.webp`),
  );

  expect((await listVisitStockTransactions(visitId, ["HK"])).returnedQuantity).toBe(1);
  expect((await listVisitStockTransactions(visitId, ["HK", "FB"])).returnedQuantity).toBe(3);
  expect((await listVisitStockTransactions(visitId, [])).returnedQuantity).toBe(0);
});

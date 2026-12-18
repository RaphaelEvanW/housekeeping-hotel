import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";

import { db } from "../../src/server/db";
import { countVisitLegacyOutstanding } from "../../src/server/legacy-outstanding";
import { listStockOutstanding } from "../../src/server/list-stock-outstanding";
import { receiveReturn, ReceiveReturnError } from "../../src/server/receive-return";

let ids: { user: string; visit: string; item: string; location: string; borrowing: string; line: string };

beforeEach(async () => {
  const suffix = randomUUID();
  const user = await db.user.create({ data: { name: "Legacy outstanding", email: `${suffix}@example.test` } });
  const visit = await db.guestVisit.create({
    data: {
      primaryGuestName: "Tamu", normalizedPrimaryGuestName: "tamu", roomNumber: "0202",
      checkInDate: new Date("2026-11-05T00:00:00.000Z"), plannedCheckoutDate: new Date("2026-11-06T00:00:00.000Z"),
      createdById: user.id, updatedById: user.id,
    },
  });
  const item = await db.item.create({ data: { name: `Legacy ${suffix}`, normalizedName: `legacy ${suffix}`, createdById: user.id, updatedById: user.id } });
  const location = await db.location.create({ data: { code: `LO-${suffix}`, name: "Gudang tes" } });
  const unit = await db.itemUnit.create({ data: { itemId: item.id, custody: "GUEST", createdById: user.id, updatedById: user.id } });
  const borrowing = await db.borrowing.create({
    data: { guestVisitId: visit.id, requestHash: "b".repeat(64), primaryGuestNameSnapshot: "Tamu", roomNumberSnapshot: "0202", issuedById: user.id },
  });
  const line = await db.borrowingLine.create({ data: { borrowingId: borrowing.id, unitId: unit.id, conditionAtIssue: "GOOD" } });
  ids = { user: user.id, visit: visit.id, item: item.id, location: location.id, borrowing: borrowing.id, line: line.id };
});

afterEach(async () => {
  await db.$transaction([
    db.stockBorrowingLine.deleteMany({ where: { borrowingId: ids.borrowing } }),
    db.borrowingLine.deleteMany({ where: { borrowingId: ids.borrowing } }),
    db.borrowing.deleteMany({ where: { id: ids.borrowing } }),
    db.itemUnit.deleteMany({ where: { itemId: ids.item } }),
    db.location.deleteMany({ where: { id: ids.location } }),
    db.item.deleteMany({ where: { id: ids.item } }),
    db.guestVisit.deleteMany({ where: { id: ids.visit } }),
    db.user.deleteMany({ where: { id: ids.user } }),
  ]);
});

afterAll(() => db.$disconnect());

const mirror = () => db.stockBorrowingLine.create({
  data: { borrowingId: ids.borrowing, itemId: ids.item, issuedQuantity: 1, outstandingQuantity: 1 },
});

it("counts an open legacy line once, and not at all after it is mirrored as quantity stock", async () => {
  expect(await countVisitLegacyOutstanding(ids.visit)).toBe(1);
  await mirror();
  expect(await countVisitLegacyOutstanding(ids.visit)).toBe(0);
  expect((await listStockOutstanding(ids.visit, ["HK", "FB"]))?.lines).toHaveLength(1);
});

it("lists nothing for an unknown visit", async () => {
  expect(await listStockOutstanding(randomUUID(), ["HK", "FB"])).toBeNull();
});

it("rejects the legacy return flow for a mirrored line", async () => {
  await mirror();
  const attempt = receiveReturn(
    { requestId: randomUUID(), guestVisitId: ids.visit, defaultLocationId: ids.location, lines: [{ borrowingLineId: ids.line, condition: "GOOD" }] },
    ids.user,
    [],
  );
  await expect(attempt).rejects.toMatchObject({ code: "LINES_UNAVAILABLE" });
  await expect(attempt).rejects.toBeInstanceOf(ReceiveReturnError);
  expect((await db.borrowingLine.findUniqueOrThrow({ where: { id: ids.line } })).status).toBe("OUTSTANDING");
});

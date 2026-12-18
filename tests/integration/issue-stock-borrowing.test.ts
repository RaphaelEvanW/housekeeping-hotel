import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { db } from "../../src/server/db";
import { issueStockBorrowing, StockBorrowingError } from "../../src/server/issue-stock-borrowing";
import * as freeze from "../../src/server/stock-audit-freeze";

let actorId: string;
let otherActorId: string;
let locationId: string;
let visitId: string;
let itemA: string;
let itemB: string;
let autoRoom: string;

const photos = () => [{ key: `test-${randomUUID()}`, sha256: "a".repeat(64) }];
const issue = (input: unknown, actor = actorId, shots = photos()) =>
  db.$transaction((tx) => issueStockBorrowing(tx, input, actor, shots));
const ready = async (itemId: string) =>
  (await db.stockBalance.findUnique({ where: { itemId_locationId_status: { itemId, locationId, status: "READY" } } }))?.quantity ?? 0;

beforeEach(async () => {
  const suffix = randomUUID();
  actorId = (await db.user.create({ data: { name: "Issue test", email: `${suffix}@example.test` } })).id;
  otherActorId = (await db.user.create({ data: { name: "Other issue test", email: `o-${suffix}@example.test` } })).id;
  const item = async (name: string, isActive = true) =>
    (await db.item.create({ data: { name: `${name} ${suffix}`, normalizedName: `${name} ${suffix}`.toLowerCase(), isActive, createdById: actorId, updatedById: actorId } })).id;
  itemA = await item("Setrika");
  itemB = await item("Hair dryer");
  locationId = (await db.location.create({ data: { code: `I-${suffix}`, name: "Gudang issue" } })).id;
  await db.stockBalance.createMany({ data: [
    { itemId: itemA, locationId, status: "READY", quantity: 5 },
    { itemId: itemB, locationId, status: "READY", quantity: 1 },
  ] });
  autoRoom = `Auto-${suffix.slice(0, 8)}`;
  visitId = (await db.guestVisit.create({ data: { roomNumber: `R-${suffix.slice(0, 8)}`, createdById: actorId, updatedById: actorId } })).id;
});

afterEach(async () => {
  vi.restoreAllMocks();
  const items = { in: [itemA, itemB] };
  const lines = { stockBorrowingLine: { itemId: items } };
  const autoVisits = { guestVisit: { roomNumber: { equals: autoRoom, mode: "insensitive" as const } } };
  await db.$transaction([
    db.stockMovement.deleteMany({ where: { itemId: items } }),
    db.stockIssueAllocation.deleteMany({ where: lines }),
    db.stockBorrowingLine.deleteMany({ where: { borrowing: autoVisits } }),
    db.stockBorrowingLine.deleteMany({ where: { itemId: items } }),
    db.stockBorrowingPhoto.deleteMany({ where: { borrowing: { guestVisitId: visitId } } }),
    db.borrowing.deleteMany({ where: { guestVisitId: visitId } }),
    db.stockBorrowingPhoto.deleteMany({ where: { borrowing: autoVisits } }),
    db.borrowing.deleteMany({ where: autoVisits }),
    db.auditEvent.deleteMany({ where: { actorId: { in: [actorId, otherActorId] } } }),
    db.guestVisit.deleteMany({ where: { roomNumber: { equals: autoRoom, mode: "insensitive" } } }),
    db.stockBalance.deleteMany({ where: { itemId: items } }),
    db.guestVisit.deleteMany({ where: { id: visitId } }),
    db.item.deleteMany({ where: { id: items } }),
    db.location.deleteMany({ where: { id: locationId } }),
    db.user.deleteMany({ where: { id: { in: [actorId, otherActorId] } } }),
  ]);
});

afterAll(() => db.$disconnect());

it("issues stock for a room-only visit with a 'Kamar' snapshot and one BORROW movement per line", async () => {
  const requestId = randomUUID();
  const result = await issue({ requestId, guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 2 }, { itemId: itemB, quantity: 1 }] });
  expect(result).toEqual({ id: requestId, replayed: false });

  const visit = await db.guestVisit.findUniqueOrThrow({ where: { id: visitId } });
  expect(visit.primaryGuestName).toBeNull();
  expect(await db.borrowing.findUniqueOrThrow({ where: { id: requestId } })).toMatchObject({
    primaryGuestNameSnapshot: `Kamar ${visit.roomNumber}`,
    roomNumberSnapshot: visit.roomNumber,
    issuedById: actorId,
  });
  expect(await ready(itemA)).toBe(3);
  expect(await ready(itemB)).toBe(0);
  expect(await db.stockBorrowingLine.findMany({ where: { borrowingId: requestId }, orderBy: { issuedQuantity: "desc" } }))
    .toMatchObject([{ issuedQuantity: 2, outstandingQuantity: 2 }, { issuedQuantity: 1, outstandingQuantity: 1 }]);
  const movements = await db.stockMovement.findMany({ where: { referenceId: requestId } });
  expect(movements).toHaveLength(2);
  expect(movements.every((move) => move.movementType === "BORROW" && move.fromStatus === "AVAILABLE" && move.toStatus === "BORROWED")).toBe(true);
});

it("rolls back every line when one line has too little ready stock", async () => {
  const requestId = randomUUID();
  await expect(issue({ requestId, guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 2 }, { itemId: itemB, quantity: 2 }] }))
    .rejects.toMatchObject({ code: "STOCK_UNAVAILABLE" });
  expect(await ready(itemA)).toBe(5);
  expect(await ready(itemB)).toBe(1);
  expect(await db.borrowing.count({ where: { id: requestId } })).toBe(0);
  expect(await db.stockMovement.count({ where: { itemId: { in: [itemA, itemB] } } })).toBe(0);
});

it("rejects inactive items, missing photos and invalid lines without changing stock", async () => {
  await db.item.update({ where: { id: itemB }, data: { isActive: false } });
  await expect(issue({ requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId: itemB, quantity: 1 }] }))
    .rejects.toMatchObject({ code: "ITEM_UNAVAILABLE" });
  await expect(issue({ requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 1 }] }, actorId, []))
    .rejects.toMatchObject({ code: "PHOTOS_REQUIRED" });
  await expect(issue({ requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 1 }, { itemId: itemA, quantity: 1 }] }))
    .rejects.toThrow();
  await expect(issue({ requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 0 }] })).rejects.toThrow();
  expect(await ready(itemA)).toBe(5);
});

it("applies a retried request once and rejects a changed payload or another actor", async () => {
  const requestId = randomUUID();
  const shots = photos();
  const input = { requestId, guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 2 }] };
  expect(await issue(input, actorId, shots)).toMatchObject({ replayed: false });
  expect(await issue(input, actorId, shots)).toMatchObject({ replayed: true });
  expect(await ready(itemA)).toBe(3);
  await expect(issue({ ...input, lines: [{ itemId: itemA, quantity: 3 }] }, actorId, shots))
    .rejects.toMatchObject({ code: "REQUEST_CONFLICT" });
  await expect(issue(input, otherActorId, shots)).rejects.toBeInstanceOf(StockBorrowingError);
  expect(await ready(itemA)).toBe(3);
});

it("caps an item frozen by an active audit at its available reserve", async () => {
  vi.spyOn(freeze, "getActiveAuditFreezeState").mockResolvedValue(
    new Map([[itemA, { availableReserve: 1 }]]) as unknown as Awaited<ReturnType<typeof freeze.getActiveAuditFreezeState>>,
  );
  await expect(issue({ requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 2 }] }))
    .rejects.toMatchObject({ code: "AUDIT_RESERVE_EXCEEDED" });
  expect(await issue({ requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 1 }] }))
    .toMatchObject({ replayed: false });
  expect(await ready(itemA)).toBe(4);
});

it("refuses an unknown or checked-out visit", async () => {
  await expect(issue({ requestId: randomUUID(), guestVisitId: randomUUID(), lines: [{ itemId: itemA, quantity: 1 }] }))
    .rejects.toMatchObject({ code: "VISIT_UNAVAILABLE" });
  await db.guestVisit.update({ where: { id: visitId }, data: { status: "CHECKED_OUT", checkedOutAt: new Date() } });
  await expect(issue({ requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId: itemA, quantity: 1 }] }))
    .rejects.toMatchObject({ code: "VISIT_UNAVAILABLE" });
});

it("opens a STAYING visit for a room number and reuses it for later borrowings (case-insensitive)", async () => {
  const first = randomUUID();
  await issue({ requestId: first, roomNumber: autoRoom, lines: [{ itemId: itemA, quantity: 1 }] });
  const visits = await db.guestVisit.findMany({ where: { roomNumber: { equals: autoRoom, mode: "insensitive" } } });
  expect(visits).toHaveLength(1);
  expect(visits[0]).toMatchObject({ status: "STAYING", primaryGuestName: null, createdById: actorId });
  expect(await db.auditEvent.count({ where: { entityId: visits[0].id, action: "GUEST_VISIT_REGISTERED" } })).toBe(1);
  expect(await db.borrowing.findUniqueOrThrow({ where: { id: first } })).toMatchObject({
    guestVisitId: visits[0].id,
    primaryGuestNameSnapshot: `Kamar ${autoRoom}`,
  });

  const second = randomUUID();
  await issue({ requestId: second, roomNumber: autoRoom.toUpperCase(), lines: [{ itemId: itemA, quantity: 1 }] });
  expect(await db.guestVisit.count({ where: { roomNumber: { equals: autoRoom, mode: "insensitive" } } })).toBe(1);
  expect(await db.borrowing.findUniqueOrThrow({ where: { id: second } })).toMatchObject({ guestVisitId: visits[0].id });
  expect(await ready(itemA)).toBe(3);

});

it("does not leave a new visit behind when the room borrowing fails", async () => {
  await expect(issue({ requestId: randomUUID(), roomNumber: autoRoom, lines: [{ itemId: itemB, quantity: 9 }] }))
    .rejects.toMatchObject({ code: "STOCK_UNAVAILABLE" });
  expect(await db.guestVisit.count({ where: { roomNumber: { equals: autoRoom, mode: "insensitive" } } })).toBe(0);
});

it("requires exactly one of guestVisitId and roomNumber", async () => {
  const lines = [{ itemId: itemA, quantity: 1 }];
  await expect(issue({ requestId: randomUUID(), lines })).rejects.toThrow();
  await expect(issue({ requestId: randomUUID(), guestVisitId: visitId, roomNumber: autoRoom, lines })).rejects.toThrow();
  await expect(issue({ requestId: randomUUID(), roomNumber: "   ", lines })).rejects.toThrow();
});

import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { POST as COMPLETE } from "../../src/app/api/stock-maintenance/[entryId]/complete/route";
import { POST as VERIFY } from "../../src/app/api/stock-maintenance/[entryId]/verify/route";
import { POST as RELEASE } from "../../src/app/api/stock-maintenance/[entryId]/release/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { listGlobalHistory } from "../../src/server/global-history";
import { listStockMaintenance } from "../../src/server/list-stock-maintenance";
import {
  completeStockMaintenance,
  createStockMaintenanceFromAvailable,
  StockMaintenanceError,
  verifyStockMaintenance,
} from "../../src/server/stock-maintenance";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));
const activeUser = vi.mocked(getActiveUser);
type Actor = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;

let actor: Actor;
let itemId: string;
let locationId: string;
let otherLocationId: string;

async function balances() {
  const rows = await db.stockBalance.findMany({ where: { itemId } });
  const total = (status: string) =>
    rows.filter((row) => row.status === status).reduce((sum, row) => sum + row.quantity, 0);
  return { ready: total("READY"), inCare: total("IN_CARE"), pending: total("PENDING_VERIFICATION") };
}
const run = <T>(fn: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<T>) => db.$transaction(fn);
const start = (quantity: number) =>
  run((tx) => createStockMaintenanceFromAvailable(tx, { itemId, locationId, quantity, notes: "Perlu dicuci" }, actor.id));

function post(handler: typeof COMPLETE, entryId: string, body: unknown) {
  return handler(
    new Request("http://localhost/api/x", {
      method: "POST",
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ entryId }) },
  );
}

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  const suffix = randomUUID();
  const user = await db.user.create({ data: { name: "Maintenance test", email: `${suffix}@example.test` } });
  actor = { id: user.id, name: user.name, isActive: true, roles: ["HK_SUPERVISOR"] };
  activeUser.mockResolvedValue(actor);
  const item = await db.item.create({
    data: { name: `Handuk ${suffix}`, normalizedName: `handuk ${suffix}`, createdById: user.id, updatedById: user.id },
  });
  itemId = item.id;
  locationId = (await db.location.create({ data: { code: `T1-${suffix}`, name: "Gudang A" } })).id;
  otherLocationId = (await db.location.create({ data: { code: `T2-${suffix}`, name: "Gudang B" } })).id;
  await db.stockBalance.create({ data: { itemId, locationId, status: "READY", quantity: 10 } });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await db.$transaction([
    db.stockMovement.deleteMany({ where: { itemId } }),
    db.stockMaintenanceRelease.deleteMany({ where: { entry: { itemId } } }),
    db.stockMaintenanceEntry.deleteMany({ where: { itemId } }),
    db.stockBalance.deleteMany({ where: { itemId } }),
    db.item.delete({ where: { id: itemId } }),
    db.location.deleteMany({ where: { id: { in: [locationId, otherLocationId] } } }),
    db.user.delete({ where: { id: actor.id } }),
  ]);
});

afterAll(() => db.$disconnect());

it("moves handled stock through Pending verifikasi to Siap dipinjam", async () => {
  const entry = await start(5);
  expect(await balances()).toEqual({ ready: 5, inCare: 5, pending: 0 });

  const done = await run((tx) => completeStockMaintenance(tx, entry.id, { quantity: 3, notes: "Sudah dicuci" }, actor.id));
  expect(done).toMatchObject({ pendingQuantity: 3, status: "PARTIALLY_RELEASED" });
  expect(await balances()).toEqual({ ready: 5, inCare: 2, pending: 3 });

  const verified = await run((tx) =>
    verifyStockMaintenance(tx, entry.id, { result: "FIT_FOR_USE", quantity: 3, notes: "Bersih", locationId: otherLocationId }, actor.id),
  );
  expect(verified).toMatchObject({ pendingQuantity: 0, status: "PARTIALLY_RELEASED" });
  expect(await balances()).toEqual({ ready: 8, inCare: 2, pending: 0 });
  expect(await db.stockBalance.findUnique({
    where: { itemId_locationId_status: { itemId, locationId: otherLocationId, status: "READY" } },
  })).toMatchObject({ quantity: 3 });

  await run((tx) => completeStockMaintenance(tx, entry.id, { quantity: 2, notes: "Selesai" }, actor.id));
  await run((tx) => verifyStockMaintenance(tx, entry.id, { result: "FIT_FOR_USE", quantity: 2, notes: "Layak" }, actor.id));
  expect(await db.stockMaintenanceEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({
    status: "COMPLETED", releasedQuantity: 5, pendingQuantity: 0, completedAt: expect.any(Date),
  });
  expect(await balances()).toEqual({ ready: 10, inCare: 0, pending: 0 });
});

it("returns stock that is not yet fit to Dalam maintenance and records every step", async () => {
  const entry = await start(4);
  await run((tx) => completeStockMaintenance(tx, entry.id, { quantity: 4, notes: "Dicuci" }, actor.id));
  await run((tx) => verifyStockMaintenance(tx, entry.id, { result: "UNFIT_FOR_USE", quantity: 1, notes: "Masih bernoda" }, actor.id));
  expect(await balances()).toEqual({ ready: 6, inCare: 1, pending: 3 });
  expect(await db.stockMaintenanceEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({
    pendingQuantity: 3, releasedQuantity: 0, status: "PARTIALLY_RELEASED",
  });
  // the same quantity can be completed again after an unfit result (no key collision)
  await run((tx) => completeStockMaintenance(tx, entry.id, { quantity: 1, notes: "Dicuci ulang" }, actor.id));
  const movements = await db.stockMovement.findMany({ where: { itemId }, orderBy: { createdAt: "asc" } });
  expect(movements.map((move) => [move.fromStatus, move.toStatus, move.quantity])).toEqual([
    ["AVAILABLE", "MAINTENANCE", 4],
    ["MAINTENANCE", "PENDING_VERIFICATION", 4],
    ["PENDING_VERIFICATION", "MAINTENANCE", 1],
    ["MAINTENANCE", "PENDING_VERIFICATION", 1],
  ]);
});

it("rejects completing or verifying more than the remaining quantity", async () => {
  const entry = await start(3);
  await expect(run((tx) => completeStockMaintenance(tx, entry.id, { quantity: 4, notes: "x" }, actor.id)))
    .rejects.toMatchObject({ code: "RELEASE_EXCEEDS_REMAINING" });
  await expect(run((tx) => verifyStockMaintenance(tx, entry.id, { result: "FIT_FOR_USE", quantity: 1, notes: "x" }, actor.id)))
    .rejects.toBeInstanceOf(StockMaintenanceError);
  await expect(run((tx) => verifyStockMaintenance(tx, entry.id, { result: "FIT_FOR_USE", quantity: 1, notes: "x" }, actor.id)))
    .rejects.toMatchObject({ code: "VERIFY_EXCEEDS_PENDING" });
  expect(await balances()).toEqual({ ready: 7, inCare: 3, pending: 0 });
});

it("applies a retried request only once", async () => {
  const requestId = randomUUID();
  const first = await run((tx) => createStockMaintenanceFromAvailable(tx, { requestId, itemId, locationId, quantity: 2, notes: "Cuci" }, actor.id));
  const again = await run((tx) => createStockMaintenanceFromAvailable(tx, { requestId, itemId, locationId, quantity: 2, notes: "Cuci" }, actor.id));
  expect(again.id).toBe(first.id);
  expect(await balances()).toEqual({ ready: 8, inCare: 2, pending: 0 });

  const completeId = randomUUID();
  await run((tx) => completeStockMaintenance(tx, first.id, { requestId: completeId, quantity: 1, notes: "ok" }, actor.id));
  expect(await run((tx) => completeStockMaintenance(tx, first.id, { requestId: completeId, quantity: 1, notes: "ok" }, actor.id)))
    .toMatchObject({ replayed: true });
  const verifyId = randomUUID();
  await run((tx) => verifyStockMaintenance(tx, first.id, { requestId: verifyId, result: "FIT_FOR_USE", quantity: 1, notes: "ok" }, actor.id));
  expect(await run((tx) => verifyStockMaintenance(tx, first.id, { requestId: verifyId, result: "FIT_FOR_USE", quantity: 1, notes: "ok" }, actor.id)))
    .toMatchObject({ replayed: true });
  expect(await balances()).toEqual({ ready: 9, inCare: 1, pending: 0 });
});

it("blocks maintenance changes while the item is frozen by an audit", async () => {
  const entry = await start(2);
  const freeze = await import("../../src/server/stock-audit-freeze");
  vi.spyOn(freeze, "getActiveAuditFreezeState").mockResolvedValue(new Map([[itemId, {}]]) as never);
  await expect(run((tx) => completeStockMaintenance(tx, entry.id, { quantity: 1, notes: "x" }, actor.id)))
    .rejects.toMatchObject({ code: "AUDIT_FROZEN" });
  vi.restoreAllMocks();
});

it("enforces who may complete, verify, and release directly", async () => {
  const entry = await start(2);
  activeUser.mockResolvedValue({ ...actor, roles: ["HK_STAFF"] });
  expect((await post(COMPLETE, entry.id, { quantity: 2, notes: "Dicuci" })).status).toBe(201);
  expect((await post(VERIFY, entry.id, { result: "FIT_FOR_USE", quantity: 2, notes: "ok" })).status).toBe(403);
  expect((await post(RELEASE, entry.id, { quantity: 1, notes: "ok" })).status).toBe(403);
  activeUser.mockResolvedValue({ ...actor, roles: ["MANAGEMENT"] });
  expect((await post(COMPLETE, entry.id, { quantity: 1, notes: "x" })).status).toBe(403);
  activeUser.mockResolvedValue({ ...actor, roles: ["HK_SUPERVISOR"] });
  const verified = await post(VERIFY, entry.id, { result: "FIT_FOR_USE", quantity: 2, notes: "ok" });
  expect(verified.status).toBe(201);
  expect(await verified.json()).toMatchObject({ status: "COMPLETED" });
  expect((await post(VERIFY, entry.id, { result: "FIT_FOR_USE", quantity: 1, notes: "ok" })).status).toBe(409);
  expect((await post(VERIFY, entry.id, { result: "MAYBE", quantity: 1, notes: "ok" })).status).toBe(400);
  expect((await post(COMPLETE, randomUUID(), { quantity: 1, notes: "ok" })).status).toBe(404);
});

it("lists cases by filter and department scope", async () => {
  const entry = await start(3);
  await run((tx) => completeStockMaintenance(tx, entry.id, { quantity: 1, notes: "Selesai" }, actor.id));
  const active = await listStockMaintenance({ departments: ["HK"], filter: "ACTIVE", q: "handuk" });
  expect(active.find((row) => row.id === entry.id)).toMatchObject({ inCareQuantity: 2, pendingQuantity: 1 });
  expect((await listStockMaintenance({ departments: ["HK"], filter: "PENDING_VERIFICATION" })).some((row) => row.id === entry.id)).toBe(true);
  expect((await listStockMaintenance({ departments: ["HK"], filter: "COMPLETED" })).some((row) => row.id === entry.id)).toBe(false);
  expect((await listStockMaintenance({ departments: ["FB"], filter: "ALL" })).some((row) => row.id === entry.id)).toBe(false);
});

it("shows quantity stock movements in the global history, scoped by department", async () => {
  const entry = await start(2);
  await run((tx) => completeStockMaintenance(tx, entry.id, { quantity: 2, notes: "Selesai" }, actor.id));
  const item = await db.item.findUniqueOrThrow({ where: { id: itemId } });
  const all = await listGlobalHistory({ q: item.name, activity: "ALL" }, { departments: ["HK", "FB"] });
  const stockRows = all.rows.filter((row) => row.stock);
  expect(stockRows.map((row) => [row.action, row.stock?.quantity, row.stock?.to])).toEqual([
    ["STOCK_CONDITION_TRANSFER", 2, "PENDING_VERIFICATION"],
    ["STOCK_CONDITION_TRANSFER", 2, "MAINTENANCE"],
  ]);
  expect(stockRows[0]).toMatchObject({ unit: null, detail: null, actorName: actor.name });
  expect((await listGlobalHistory({ q: item.name, activity: "MAINTENANCE" }, { departments: ["HK"] })).rows).toHaveLength(2);
  expect((await listGlobalHistory({ q: item.name, activity: "BORROWING" }, { departments: ["HK"] })).rows).toHaveLength(0);
  expect((await listGlobalHistory({ q: item.name, activity: "ALL" }, { departments: ["FB"] })).rows).toHaveLength(0);
});

const mismatch = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof StockMaintenanceError ? error.code : error),
  );

it("rejects a create replay that reuses the request id with a different quantity, item, or actor", async () => {
  const requestId = randomUUID();
  await run((tx) => createStockMaintenanceFromAvailable(tx, { requestId, itemId, locationId, quantity: 2, notes: "Cuci" }, actor.id));

  expect(await mismatch(run((tx) => createStockMaintenanceFromAvailable(tx, { requestId, itemId, locationId, quantity: 3, notes: "Cuci" }, actor.id))))
    .toBe("REQUEST_MISMATCH");
  const stranger = await db.user.create({ data: { name: "Lain", email: `${randomUUID()}@example.test` } });
  try {
    expect(await mismatch(run((tx) => createStockMaintenanceFromAvailable(tx, { requestId, itemId, locationId, quantity: 2, notes: "Cuci" }, stranger.id))))
      .toBe("REQUEST_MISMATCH");
  } finally {
    await db.user.delete({ where: { id: stranger.id } });
  }
  expect((await balances()).inCare).toBe(2);
});

it("rejects a complete or verify replay that reuses the request id for another entry or quantity", async () => {
  const first = await start(4);
  const second = await start(3);
  const completeId = randomUUID();
  await run((tx) => completeStockMaintenance(tx, first.id, { requestId: completeId, quantity: 2, notes: "ok" }, actor.id));

  expect(await mismatch(run((tx) => completeStockMaintenance(tx, first.id, { requestId: completeId, quantity: 1, notes: "ok" }, actor.id))))
    .toBe("REQUEST_MISMATCH");
  expect(await mismatch(run((tx) => completeStockMaintenance(tx, second.id, { requestId: completeId, quantity: 2, notes: "ok" }, actor.id))))
    .toBe("REQUEST_MISMATCH");

  const verifyId = randomUUID();
  await run((tx) => verifyStockMaintenance(tx, first.id, { requestId: verifyId, result: "FIT_FOR_USE", quantity: 1, notes: "ok" }, actor.id));
  expect(await mismatch(run((tx) => verifyStockMaintenance(tx, first.id, { requestId: verifyId, result: "FIT_FOR_USE", quantity: 2, notes: "ok" }, actor.id))))
    .toBe("REQUEST_MISMATCH");
  expect(await balances()).toEqual({ ready: 10 - 7 + 1, inCare: 7 - 2, pending: 1 });
});

it("lets only one of two concurrent completions of the same stock succeed", async () => {
  const entry = await start(2);
  const outcomes = await Promise.allSettled([
    run((tx) => completeStockMaintenance(tx, entry.id, { requestId: randomUUID(), quantity: 2, notes: "a" }, actor.id)),
    run((tx) => completeStockMaintenance(tx, entry.id, { requestId: randomUUID(), quantity: 2, notes: "b" }, actor.id)),
  ]);

  expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
  expect(await balances()).toEqual({ ready: 8, inCare: 0, pending: 2 });
});

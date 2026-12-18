import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { GET } from "../../src/app/api/history/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;
type HistoryResponse = {
  rows: {
    id: string;
    action: string;
    actorName: string;
    unit: { id: string; itemId: string; itemName: string; unitCode: string };
    detail: { type: "guest" | "loss" | "maintenance"; id: string } | null;
  }[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number; hasNextPage: boolean };
};

const mockGetActiveUser = vi.mocked(getActiveUser);
let actor: ActiveUser;
let userId: string | undefined;
let itemId: string;
let unitId: string;
let itemName: string;

function get(query: Record<string, string> = {}) {
  const url = new URL("http://localhost/api/history");
  for (const [key, value] of Object.entries({ q: itemName, ...query })) {
    url.searchParams.set(key, value);
  }
  return GET(new Request(url));
}

async function record(
  action: string,
  newValues: Record<string, string> = {},
  createdAt = new Date("2026-10-29T05:00:00.000Z"),
  entityType = "ITEM_UNIT",
  entityId = unitId,
) {
  return db.auditEvent.create({
    data: {
      actorId: actor.id,
      action,
      entityType,
      entityId,
      createdAt,
      newValues: { ...newValues, requestHash: "private-test-value", storageKey: "private-test-key" },
    },
    select: { id: true },
  });
}

beforeEach(async () => {
  mockGetActiveUser.mockReset();
  const user = await db.user.create({
    data: { name: "Global history test", email: `${randomUUID()}@example.test` },
  });
  userId = user.id;
  actor = { id: user.id, name: user.name, isActive: true, roles: ["HK_STAFF"] };
  mockGetActiveUser.mockResolvedValue(actor);

  itemName = `Global history ${randomUUID()}`;
  const item = await db.item.create({
    data: {
      name: itemName,
      normalizedName: itemName.toLowerCase(),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  itemId = item.id;
  const unit = await db.itemUnit.create({
    data: { itemId, createdById: actor.id, updatedById: actor.id },
  });
  unitId = unit.id;
});

afterEach(async () => {
  if (!userId) return;
  await db.$transaction([
    db.auditEvent.deleteMany({ where: { actorId: userId } }),
    db.itemUnit.deleteMany({ where: { createdById: userId } }),
    db.item.deleteMany({ where: { createdById: userId } }),
    db.user.delete({ where: { id: userId } }),
  ]);
  userId = undefined;
});

afterAll(() => db.$disconnect());

it("reads the activity page and its total in one database statement", async () => {
  const event = await record("STOCK_UNIT_CREATED");
  const query = vi.spyOn(db, "$queryRaw");
  const transaction = vi.spyOn(db, "$transaction");
  try {
    const first = await (await get({ page: "1" })).json();
    const beyond = await (await get({ page: "2" })).json();
    expect(first).toMatchObject({ rows: [{ id: event.id }], pagination: { total: 1 } });
    expect(beyond).toMatchObject({
      rows: [],
      pagination: { total: 1, totalPages: 1, hasNextPage: false },
    });
    expect(query).toHaveBeenCalledTimes(2);
    expect(transaction).not.toHaveBeenCalled();
  } finally {
    query.mockRestore();
    transaction.mockRestore();
  }
});

it("requires history permission and does not cache responses", async () => {
  mockGetActiveUser.mockResolvedValue(null);
  expect((await get()).status).toBe(401);

  mockGetActiveUser.mockResolvedValue({ ...actor, roles: ["SYSTEM_ADMIN"] });
  expect((await get()).status).toBe(403);

  for (const role of ["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const) {
    mockGetActiveUser.mockResolvedValue({ ...actor, roles: [role] });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
});

it("returns stable ten-row pages, a full total, and no duplicates", async () => {
  const events = await Promise.all(Array.from({ length: 12 }, () => record("ITEM_UNIT_DETAILS_UPDATED")));
  const firstResponse = await get();
  const first = (await firstResponse.json()) as HistoryResponse;
  const second = (await (await get({ page: "2" })).json()) as HistoryResponse;

  expect(first.pagination).toMatchObject({ page: 1, pageSize: 10, total: 12, totalPages: 2, hasNextPage: true });
  expect(first.rows).toHaveLength(10);
  expect(second.rows).toHaveLength(2);
  expect(first.rows.map(row => row.id)).toEqual(events.map(event => event.id).sort().reverse().slice(0, 10));
  expect(new Set([...first.rows, ...second.rows].map(row => row.id)).size).toBe(12);
  expect((await (await get({ page: "3" })).json() as HistoryResponse).rows).toHaveLength(0);
});

it("filters the supported activity groups and excludes non-unit audit events", async () => {
  await record("BORROWING_ISSUED");
  await record("BORROWING_RETURNED");
  await record("BORROWING_LOSS_REPORTED");
  await record("ITEM_UNIT_MAINTENANCE_COMPLETED");
  await record("STOCK_UNIT_CREATED");
  await record("ITEM_CREATED", {}, new Date(), "ITEM", itemId);

  for (const [activity, action] of [
    ["BORROWING", "BORROWING_ISSUED"],
    ["RETURN", "BORROWING_RETURNED"],
    ["LOSS", "BORROWING_LOSS_REPORTED"],
    ["MAINTENANCE", "ITEM_UNIT_MAINTENANCE_COMPLETED"],
    ["INVENTORY", "STOCK_UNIT_CREATED"],
  ]) {
    const response = (await (await get({ activity })).json()) as HistoryResponse;
    expect(response.pagination.total).toBe(1);
    expect(response.rows[0]?.action).toBe(action);
  }
  expect(((await (await get()).json()) as HistoryResponse).pagination.total).toBe(5);
});

it("treats search characters literally and searches item, serial, and unit code", async () => {
  await db.itemUnit.update({ where: { id: unitId }, data: { serialNumber: "serial%_match" } });
  await record("STOCK_UNIT_CREATED");

  expect(((await (await get({ q: "%_match" })).json()) as HistoryResponse).pagination.total).toBe(1);
  expect(((await (await get({ q: itemName.slice(-8) })).json()) as HistoryResponse).pagination.total).toBe(1);
  const unit = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId }, select: { unitNumber: true } });
  expect(((await (await get({ q: `HK-${String(unit.unitNumber).padStart(6, "0")}` })).json()) as HistoryResponse).pagination.total).toBe(1);
});

it("uses inclusive Jakarta date bounds and keeps inactive retired units in history", async () => {
  await db.item.update({ where: { id: itemId }, data: { isActive: false } });
  await db.itemUnit.update({ where: { id: unitId }, data: { lifecycle: "RETIRED" } });
  await record("STOCK_UNIT_CREATED", {}, new Date("2026-10-28T16:59:59.999Z"));
  await record("ITEM_UNIT_DETAILS_UPDATED", {}, new Date("2026-10-28T17:00:00.000Z"));
  await record("ITEM_UNIT_DETAILS_UPDATED", {}, new Date("2026-10-29T16:59:59.999Z"));
  await record("STOCK_UNIT_CREATED", {}, new Date("2026-10-29T17:00:00.000Z"));

  const response = (await (await get({ from: "2026-10-29", to: "2026-10-29" })).json()) as HistoryResponse;
  expect(response.pagination.total).toBe(2);
  expect(response.rows.every(row => row.unit.id === unitId && row.unit.itemId === itemId)).toBe(true);
});

it("links only recognized guest, loss, and maintenance records and omits audit payloads", async () => {
  const guestVisitId = randomUUID();
  const lossReportId = randomUUID();
  const handoverId = randomUUID();
  const verificationId = randomUUID();
  await record("BORROWING_ISSUED", { guestVisitId });
  await record("BORROWING_LOSS_APPROVED", { lossReportId });
  const handover = await record("ITEM_UNIT_SENT_TO_ENGINEERING", { handoverId });
  await record("ITEM_UNIT_MAINTENANCE_COMPLETED", { handoverId });
  await record("ITEM_UNIT_VERIFIED", { maintenanceHandoverId: verificationId });
  await record("BORROWING_RETURNED", { guestVisitId: "not-a-uuid" });

  const response = (await (await get()).json()) as HistoryResponse;
  const byId = new Map(response.rows.map(row => [row.id, row]));
  expect(byId.get((await db.auditEvent.findFirstOrThrow({ where: { action: "BORROWING_ISSUED", entityId: unitId }, select: { id: true } })).id)?.detail).toEqual({ type: "guest", id: guestVisitId });
  expect(response.rows.find(row => row.action === "BORROWING_LOSS_APPROVED")?.detail).toEqual({ type: "loss", id: lossReportId });
  expect(byId.get(handover.id)?.detail).toEqual({ type: "maintenance", id: handover.id });
  expect(response.rows.find(row => row.action === "ITEM_UNIT_MAINTENANCE_COMPLETED")?.detail).toEqual({ type: "maintenance", id: handoverId });
  expect(response.rows.find(row => row.action === "ITEM_UNIT_VERIFIED")?.detail).toEqual({ type: "maintenance", id: verificationId });
  expect(response.rows.find(row => row.action === "BORROWING_RETURNED")?.detail).toBeNull();
  expect(response.rows[0]).toMatchObject({ actorName: actor.name, unit: { itemName, id: unitId } });
  expect(response.rows[0]).not.toHaveProperty("newValues");
  expect(JSON.stringify(response)).not.toContain("private-test");
});

const invalidQueries: Record<string, string>[] = [
  { page: "0" },
  { activity: "UNKNOWN" },
  { from: "2026-10-30", to: "2026-10-29" },
  { unexpected: "value" },
];

it.each(invalidQueries)("rejects invalid query parameters %#", async query => {
  expect((await get(query)).status).toBe(400);
});

it("rejects repeated query parameters", async () => {
  const response = await GET(new Request("http://localhost/api/history?page=1&page=2"));
  expect(response.status).toBe(400);
});

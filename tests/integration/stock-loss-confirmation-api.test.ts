import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { POST as REPORT_MISSING } from "../../src/app/api/item-unit-missing-reports/route";
import { POST as CONFIRM_LOSS } from "../../src/app/api/item-unit-loss-confirmations/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { getItemUnitHistory } from "../../src/server/item-unit-history";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;
const mockUser = vi.mocked(getActiveUser);
let actor: ActiveUser;
let userId: string | undefined;
let unitId: string;
let missingReportId: string;

function post(handler: typeof REPORT_MISSING | typeof CONFIRM_LOSS, path: string, body: unknown) {
  return handler(new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

function confirmationInput() {
  return db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }).then(unit => ({
    requestId: randomUUID(),
    missingReportId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit dipastikan tidak ditemukan setelah pemeriksaan ulang.",
  }));
}

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  mockUser.mockReset();
  const user = await db.user.create({
    data: { name: "Stock loss test", email: `${randomUUID()}@example.test` },
  });
  userId = user.id;
  actor = { id: user.id, name: user.name, isActive: true, roles: ["HK_SUPERVISOR"] };
  mockUser.mockResolvedValue(actor);
  const name = `Stock loss ${randomUUID()}`;
  const item = await db.item.create({
    data: { name, normalizedName: name.toLowerCase(), createdById: actor.id, updatedById: actor.id },
  });
  const unit = await db.itemUnit.create({
    data: { itemId: item.id, createdById: actor.id, updatedById: actor.id },
  });
  unitId = unit.id;
  missingReportId = randomUUID();
  const report = await post(REPORT_MISSING, "/api/item-unit-missing-reports", {
    requestId: missingReportId,
    unitId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit tidak ditemukan di lokasi terakhir.",
  });
  expect(report.status).toBe(201);
});

afterEach(async () => {
  vi.unstubAllEnvs();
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

it("confirms the latest missing report once and preserves physical facts on retry", async () => {
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  const body = await confirmationInput();
  const first = await post(CONFIRM_LOSS, "/api/item-unit-loss-confirmations", body);
  expect(first.status).toBe(201);
  const saved = await first.json();
  const retry = await post(CONFIRM_LOSS, "/api/item-unit-loss-confirmations", body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toMatchObject({ confirmation: saved.confirmation, replayed: true });

  const after = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  expect(after).toMatchObject({
    lifecycle: before.lifecycle,
    custody: before.custody,
    condition: before.condition,
    readiness: "ON_HOLD",
    lossState: "LOST",
    locationId: before.locationId,
  });
  expect(await db.borrowingLine.count({ where: { unitId, status: "OUTSTANDING" } })).toBe(0);
  expect(await db.auditEvent.count({ where: { id: body.requestId, action: "ITEM_UNIT_LOST_CONFIRMED" } })).toBe(1);
  const history = await getItemUnitHistory({ unitId, page: "1", pageSize: "10" });
  const confirmation = history?.events.find(event => event.action === "ITEM_UNIT_LOST_CONFIRMED");
  expect(confirmation?.newValues).toMatchObject({ missingReportId, lossState: "LOST", readiness: "ON_HOLD" });
  expect(confirmation?.newValues).not.toHaveProperty("requestHash");

  const conflictingRetry = await post(CONFIRM_LOSS, "/api/item-unit-loss-confirmations", {
    ...body,
    notes: "Catatan berbeda.",
  });
  expect(conflictingRetry.status).toBe(409);
});

it.each(["HK_STAFF", "MANAGEMENT", "SYSTEM_ADMIN"] as const)("denies %s from confirming stock LOST", async role => {
  mockUser.mockResolvedValue({ ...actor, roles: [role] });
  const response = await post(CONFIRM_LOSS, "/api/item-unit-loss-confirmations", await confirmationInput());
  expect(response.status).toBe(403);
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } })).toMatchObject({
    lossState: "MISSING",
    readiness: "ON_HOLD",
  });
});

it("serializes concurrent confirmations and rejects the stale second request", async () => {
  const body = await confirmationInput();
  const [first, second] = await Promise.all([
    post(CONFIRM_LOSS, "/api/item-unit-loss-confirmations", body),
    post(CONFIRM_LOSS, "/api/item-unit-loss-confirmations", { ...body, requestId: randomUUID() }),
  ]);
  expect([first.status, second.status].sort()).toEqual([201, 409]);
  expect(await db.auditEvent.count({ where: { entityId: unitId, action: "ITEM_UNIT_LOST_CONFIRMED" } })).toBe(1);
});

it("rejects a stale unit version without changing MISSING state", async () => {
  const body = await confirmationInput();
  const response = await post(CONFIRM_LOSS, "/api/item-unit-loss-confirmations", {
    ...body,
    expectedUpdatedAt: new Date("2000-01-01T00:00:00.000Z").toISOString(),
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "STALE_UNIT" });
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } })).toMatchObject({
    lossState: "MISSING",
    readiness: "ON_HOLD",
  });
});

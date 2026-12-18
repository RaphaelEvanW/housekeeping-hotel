import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  GET,
  POST as REPORT,
} from "../../src/app/api/item-unit-missing-reports/route";
import { POST as CONFIRM } from "../../src/app/api/item-unit-loss-confirmations/route";
import { POST as RECOVER_MISSING } from "../../src/app/api/item-unit-missing-recoveries/route";
import { POST as RECOVER_LOST } from "../../src/app/api/item-unit-recoveries/route";
import { POST as RETIRE } from "../../src/app/api/item-unit-retirements/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { getItemUnitHistory } from "../../src/server/item-unit-history";

vi.mock("../../src/server/get-active-user", () => ({
  getActiveUser: vi.fn(),
}));

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;

const mockUser = vi.mocked(getActiveUser);
let actor: ActiveUser;
let userId: string | undefined;
let itemId: string;
let itemName: string;
let unitId: string;
let locationId: string | undefined;

function post(handler: typeof REPORT, body: unknown) {
  return handler(new Request("http://localhost:3000/api/test", {
    method: "POST",
    headers: {
      Origin: "http://localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }));
}

function get(query: Record<string, string> = {}) {
  const url = new URL("http://localhost:3000/api/item-unit-missing-reports");
  url.search = new URLSearchParams({
    q: itemName,
    status: "ALL",
    ...query,
  }).toString();
  return GET(new Request(url));
}

async function reportInput(targetId = unitId) {
  const unit = await db.itemUnit.findUniqueOrThrow({
    where: { id: targetId },
  });
  return {
    requestId: randomUUID(),
    unitId: targetId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit tidak ditemukan di lokasi terakhir.",
  };
}

async function report(targetId = unitId) {
  const body = await reportInput(targetId);
  expect((await post(REPORT, body)).status).toBe(201);
  return body;
}

async function confirm(missingReportId: string, targetId = unitId) {
  const unit = await db.itemUnit.findUniqueOrThrow({
    where: { id: targetId },
  });
  const body = {
    requestId: randomUUID(),
    missingReportId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit dikonfirmasi hilang.",
  };
  expect((await post(CONFIRM, body)).status).toBe(201);
  return body;
}

async function recover(
  missingReportId: string,
  lossConfirmationId?: string,
  targetId = unitId,
) {
  const unit = await db.itemUnit.findUniqueOrThrow({
    where: { id: targetId },
  });
  const body = {
    requestId: randomUUID(),
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    occurredAt: new Date().toISOString(),
    locationId: locationId!,
    condition: "GOOD",
    notes: "Unit ditemukan dan diterima di gudang.",
    ...(lossConfirmationId
      ? { lossConfirmationId }
      : { missingReportId }),
  };
  expect((await post(
    lossConfirmationId ? RECOVER_LOST : RECOVER_MISSING,
    body,
  )).status).toBe(201);
  return body;
}

async function createUnit() {
  return db.itemUnit.create({
    data: {
      itemId,
      locationId,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
}

beforeEach(async () => {
  userId = undefined;
  locationId = undefined;
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  mockUser.mockReset();

  const user = await db.user.create({
    data: {
      name: "Stock missing reports test",
      email: `${randomUUID()}@example.test`,
    },
  });
  userId = user.id;
  actor = {
    id: user.id,
    name: user.name,
    isActive: true,
    roles: ["HK_SUPERVISOR"],
  };
  mockUser.mockResolvedValue(actor);

  itemName = `Missing reports ${randomUUID()}`;
  const item = await db.item.create({
    data: {
      name: itemName,
      normalizedName: itemName.toLowerCase(),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  itemId = item.id;

  const location = await db.location.create({
    data: {
      code: `MISSING_REPORTS_${randomUUID()}`,
      name: "Missing reports test storage",
    },
  });
  locationId = location.id;
  unitId = (await createUnit()).id;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (!userId) return;

  await db.$transaction([
    db.auditEvent.deleteMany({ where: { actorId: userId } }),
    db.borrowingLine.deleteMany({
      where: { borrowing: { issuedById: userId } },
    }),
    db.borrowing.deleteMany({ where: { issuedById: userId } }),
    db.guestVisit.deleteMany({ where: { createdById: userId } }),
    db.itemUnit.deleteMany({ where: { createdById: userId } }),
    db.item.deleteMany({ where: { createdById: userId } }),
    db.location.deleteMany({ where: { id: locationId } }),
    db.user.delete({ where: { id: userId } }),
  ]);
  userId = undefined;
  locationId = undefined;
});

afterAll(() => db.$disconnect());

it.each(["HK_STAFF", "HK_SUPERVISOR"] as const)(
  "allows %s to report MISSING without changing physical facts",
  async role => {
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    const before = await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    });
    const body = await reportInput();
    const response = await post(REPORT, body);
    expect(response.status).toBe(201);

    const after = await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    });
    expect(after).toMatchObject({
      lifecycle: before.lifecycle,
      custody: before.custody,
      locationId: before.locationId,
      condition: before.condition,
      lossState: "MISSING",
      readiness: "ON_HOLD",
    });
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(await db.borrowingLine.count({ where: { unitId } })).toBe(0);

    const history = await getItemUnitHistory({ unitId });
    const event = history?.events.find(entry => entry.id === body.requestId);
    expect(event?.newValues).not.toHaveProperty("requestHash");
  },
);

it.each(["MANAGEMENT", "SYSTEM_ADMIN"] as const)(
  "denies MISSING reporting by %s",
  async role => {
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    const body = await reportInput();
    expect((await post(REPORT, body)).status).toBe(403);
    expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
  },
);

it.each(["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const)(
  "allows %s to read reports",
  async role => {
    const saved = await report();
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      reports: [{
        id: saved.requestId,
        status: "MISSING",
        lossConfirmationId: null,
        recovery: null,
        unit: { id: unitId, lossState: "MISSING", readiness: "ON_HOLD" },
      }],
      pagination: { total: 1 },
    });
  },
);

it("requires authentication and denies IT-only read access", async () => {
  const body = await reportInput();
  mockUser.mockResolvedValue(null);
  expect((await get()).status).toBe(401);
  expect((await post(REPORT, body)).status).toBe(401);
  mockUser.mockResolvedValue({ ...actor, roles: ["SYSTEM_ADMIN"] });
  expect((await get()).status).toBe(403);
});

it("tracks each report separately from the current unit state", async () => {
  const first = await report();
  const recovered = await recover(first.requestId);
  const second = await report();
  const confirmed = await confirm(second.requestId);

  const response = await get();
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.pagination.total).toBe(2);
  expect(result.reports).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: first.requestId,
      status: "RECOVERED",
      lossConfirmationId: null,
      recovery: { id: recovered.requestId, occurredAt: recovered.occurredAt },
      unit: expect.objectContaining({ id: unitId, lossState: "LOST" }),
    }),
    expect.objectContaining({
      id: second.requestId,
      status: "LOST",
      lossConfirmationId: confirmed.requestId,
      recovery: null,
    }),
  ]));
  expect(JSON.stringify(result)).not.toContain("requestHash");

  const filtered = await get({ status: "LOST" }).then(value => value.json());
  expect(filtered.reports).toMatchObject([{ id: second.requestId }]);
  expect(filtered.pagination.total).toBe(1);

  const missing = await get({ status: "MISSING" }).then(value => value.json());
  expect(missing.reports).toEqual([]);
  expect(missing.pagination.total).toBe(0);

  const lateRecovery = await recover(second.requestId, confirmed.requestId);
  const complete = await get({ status: "RECOVERED" }).then(value => value.json());
  expect(complete.pagination.total).toBe(2);
  expect(complete.reports).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: second.requestId,
      lossConfirmationId: confirmed.requestId,
      recovery: {
        id: lateRecovery.requestId,
        occurredAt: lateRecovery.occurredAt,
      },
    }),
  ]));
});

it("paginates reports with stable totals", async () => {
  const first = await report();
  const otherUnit = await createUnit();
  const second = await report(otherUnit.id);

  const firstResponse = await get({ pageSize: "1" });
  const secondResponse = await get({ pageSize: "1", page: "2" });
  expect(firstResponse.status).toBe(200);
  expect(secondResponse.status).toBe(200);
  const one = await firstResponse.json();
  const two = await secondResponse.json();

  expect(one.pagination).toMatchObject({
    total: 2, totalPages: 2, hasNextPage: true,
  });
  expect(two.pagination.hasNextPage).toBe(false);
  expect([one.reports[0].id, two.reports[0].id].sort())
    .toEqual([first.requestId, second.requestId].sort());

  const empty = await get({ pageSize: "1", page: "3" })
    .then(response => response.json());
  expect(empty.reports).toEqual([]);
  expect(empty.pagination.total).toBe(2);
});

it("searches serial numbers and treats wildcard characters literally", async () => {
  const serial = `SERIAL-${randomUUID()}`;
  await db.itemUnit.update({
    where: { id: unitId },
    data: { serialNumber: serial },
  });
  const saved = await report();
  const bySerial = await get({ q: serial.toLowerCase() })
    .then(response => response.json());
  expect(bySerial.reports).toMatchObject([{ id: saved.requestId }]);

  const literalName = `${itemName} %_\\`;
  await db.item.update({
    where: { id: itemId },
    data: { name: literalName, normalizedName: literalName.toLowerCase() },
  });
  const literal = await get({ q: literalName })
    .then(response => response.json());
  expect(literal.reports).toMatchObject([{ id: saved.requestId }]);
});

it("keeps recovered reports readable after retirement and type deactivation", async () => {
  const saved = await report();
  await recover(saved.requestId);
  const unit = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  expect((await post(RETIRE, {
    requestId: randomUUID(),
    unitId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit dihentikan dari penggunaan.",
  })).status).toBe(201);
  await db.item.update({
    where: { id: itemId },
    data: { isActive: false },
  });

  const response = await get();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    reports: [{
      id: saved.requestId,
      status: "RECOVERED",
      unit: {
        lifecycle: "RETIRED",
        item: { id: itemId, isActive: false },
      },
    }],
  });
});

it("replays MISSING reporting without changing subsequent unit edits", async () => {
  const body = await report();
  const changed = await db.itemUnit.update({
    where: { id: unitId },
    data: { notes: "Subsequent clerical edit" },
  });
  const retry = await post(REPORT, body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toMatchObject({ replayed: true });
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toEqual(changed);

  const conflict = await post(REPORT, { ...body, notes: "Different report" });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
});

it.each([true, false])(
  "serializes reports with identical request IDs: %s",
  async sameRequest => {
    const body = await reportInput();
    const responses = await Promise.all([
      post(REPORT, body),
      post(REPORT, {
        ...body, requestId: sameRequest ? body.requestId : randomUUID(),
      }),
    ]);
    expect(responses.map(response => response.status).sort())
      .toEqual(sameRequest ? [200, 201] : [201, 409]);
    expect(await db.auditEvent.count({
      where: {
        entityType: "ITEM_UNIT",
        entityId: unitId,
        action: "ITEM_UNIT_MISSING_REPORTED",
      },
    })).toBe(1);
  },
);

it.each([
  { lifecycle: "RETIRED" },
  { custody: "GUEST" },
  { custody: "ENGINEERING" },
  { lossState: "MISSING" },
  { lossState: "LOST" },
] as const)("rejects ineligible stock without changing it: %j", async data => {
  await db.itemUnit.update({ where: { id: unitId }, data });
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  const body = await reportInput();
  const response = await post(REPORT, body);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "UNIT_STATE_CONFLICT" });
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects an outstanding borrowing even when custody says Housekeeping", async () => {
  const visit = await db.guestVisit.create({
    data: {
      primaryGuestName: "Missing report fixture",
      normalizedPrimaryGuestName: "missing report fixture",
      roomNumber: "MISSING",
      checkInDate: new Date("2026-10-01"),
      plannedCheckoutDate: new Date("2026-10-03"),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  await db.borrowing.create({
    data: {
      guestVisitId: visit.id,
      requestHash: "a".repeat(64),
      primaryGuestNameSnapshot: "Missing report fixture",
      roomNumberSnapshot: "MISSING",
      issuedById: actor.id,
      lines: { create: { unitId, conditionAtIssue: "GOOD" } },
    },
  });

  const response = await post(REPORT, await reportInput());
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "OUTSTANDING_BORROWING" });
});

it("rolls back MISSING state when audit persistence fails", async () => {
  const body = await reportInput();
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  const failure = new Error("Missing report audit failed");
  const transact = db.$transaction.bind(db);

  vi.spyOn(db, "$transaction").mockImplementationOnce((callback, options) =>
    transact(async tx => callback(new Proxy(tx, {
      get(target, key) {
        if (key === "auditEvent") return new Proxy(target.auditEvent, {
          get(delegate, operation) {
            if (operation === "create") return async () => { throw failure; };
            return Reflect.get(delegate, operation);
          },
        });
        return Reflect.get(target, key);
      },
    })), options),
  );

  await expect(post(REPORT, body)).rejects.toBe(failure);
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects stale versions, invalid reports and invalid list parameters", async () => {
  const body = await reportInput();
  const stale = await post(REPORT, {
    ...body, expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
  });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: "STALE_UNIT" });
  expect((await post(REPORT, { ...body, notes: "   " })).status).toBe(400);
  expect((await post(REPORT, { ...body, unitId: randomUUID() })).status).toBe(404);

  const invalidQueries: Record<string, string>[] = [
    { page: "0" },
    { pageSize: "51" },
    { status: "INVALID" },
    { unknown: "value" },
  ];

  for (const query of invalidQueries) {
    expect((await get(query)).status).toBe(400);
  }

  const repeated = await GET(new Request(
    "http://localhost:3000/api/item-unit-missing-reports?page=1&page=2",
  ));
  expect(repeated.status).toBe(400);
});

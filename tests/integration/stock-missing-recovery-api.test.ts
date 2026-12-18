import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { POST as REPORT_MISSING } from "../../src/app/api/item-unit-missing-reports/route";
import { POST as CONFIRM_LOSS } from "../../src/app/api/item-unit-loss-confirmations/route";
import { POST as RECOVER_MISSING } from "../../src/app/api/item-unit-missing-recoveries/route";
import { POST as RECOVER_LOST } from "../../src/app/api/item-unit-recoveries/route";
import { GET as GET_HISTORY } from "../../src/app/api/history/route";
import type { UnitCondition, UnitReadiness } from "../../src/generated/prisma/enums";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { getItemUnitHistory } from "../../src/server/item-unit-history";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;

const mockUser = vi.mocked(getActiveUser);
const recoveryAction = "ITEM_UNIT_PHYSICALLY_RECOVERED";
let actor: ActiveUser;
let userId: string | undefined;
let itemId: string;
let itemName: string;
let locationId: string | undefined;
let unitId: string;
let missingReportId: string;

function post(handler: typeof RECOVER_MISSING, body: unknown) {
  return handler(new Request("http://localhost:3000/api/test", {
    method: "POST",
    headers: {
      Origin: "http://localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }));
}

async function createMissing(
  readiness: UnitReadiness = "CLEAR",
  condition: UnitCondition = "GOOD",
) {
  const unit = await db.itemUnit.create({
    data: {
      itemId,
      readiness,
      condition,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  unitId = unit.id;
  missingReportId = randomUUID();

  expect((await post(REPORT_MISSING, {
    requestId: missingReportId,
    unitId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit tidak ditemukan di lokasi terakhir.",
  })).status).toBe(201);
}

async function recoveryInput() {
  const unit = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  return {
    requestId: randomUUID(),
    missingReportId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    occurredAt: new Date().toISOString(),
    locationId: locationId!,
    condition: "GOOD",
    notes: "Unit ditemukan dan diterima di gudang.",
  };
}

async function confirmationInput() {
  const unit = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  return {
    requestId: randomUUID(),
    missingReportId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit dikonfirmasi hilang.",
  };
}

async function lostRecoveryInput() {
  const confirmation = await confirmationInput();
  expect((await post(CONFIRM_LOSS, confirmation)).status).toBe(201);

  const receipt = await recoveryInput();
  return {
    requestId: receipt.requestId,
    lossConfirmationId: confirmation.requestId,
    expectedUpdatedAt: receipt.expectedUpdatedAt,
    occurredAt: receipt.occurredAt,
    locationId: receipt.locationId,
    condition: receipt.condition,
    notes: receipt.notes,
  };
}

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  mockUser.mockReset();

  const user = await db.user.create({
    data: { name: "Missing recovery test", email: `${randomUUID()}@example.test` },
  });
  userId = user.id;
  actor = {
    id: user.id,
    name: user.name,
    isActive: true,
    roles: ["HK_SUPERVISOR"],
  };
  mockUser.mockResolvedValue(actor);

  itemName = `Missing recovery ${randomUUID()}`;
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
    data: { code: `RECOVERY_${randomUUID()}`, name: "Recovery test storage" },
  });
  locationId = location.id;
  await createMissing();
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (!userId) return;

  await db.$transaction([
    db.auditEvent.deleteMany({ where: { actorId: userId } }),
    db.borrowingLine.deleteMany({ where: { unit: { createdById: userId } } }),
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
  "allows %s to receive MISSING stock without LOST approval",
  async role => {
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
    const body = await recoveryInput();
    const response = await post(RECOVER_MISSING, body);

    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      recovery: {
        id: body.requestId,
        unitId,
        condition: "GOOD",
        readiness: "CLEAR",
        locationId,
        occurredAt: body.occurredAt,
        recordedBy: { id: actor.id },
      },
      replayed: false,
    });

    const unit = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
    expect(unit).toMatchObject({
      lifecycle: before.lifecycle,
      custody: "HOUSEKEEPING",
      lossState: "NONE",
      condition: "GOOD",
      readiness: "CLEAR",
      locationId,
      updatedById: actor.id,
    });
    expect(unit.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(await db.borrowingLine.count({ where: { unitId } })).toBe(0);
    expect(await db.auditEvent.count({
      where: { entityId: unitId, action: "ITEM_UNIT_LOST_CONFIRMED" },
    })).toBe(0);

    const event = await db.auditEvent.findUniqueOrThrow({
      where: { id: body.requestId },
    });
    expect(event.oldValues).toMatchObject({
      lossState: "MISSING",
      readiness: "ON_HOLD",
    });
    expect(event.newValues).toMatchObject({
      missingReportId,
      lossState: "NONE",
      condition: "GOOD",
      readiness: "CLEAR",
    });
    expect(event.newValues).not.toHaveProperty("lossConfirmationId");

    const history = await getItemUnitHistory({
      unitId, page: "1", pageSize: "10",
    });
    const visible = history?.events.find(entry => entry.id === body.requestId);
    expect(visible?.action).toBe(recoveryAction);
    expect(visible?.newValues).not.toHaveProperty("requestHash");

    const url = new URL("http://localhost:3000/api/history");
    url.searchParams.set("q", itemName);
    url.searchParams.set("activity", "LOSS");
    const globalResponse = await GET_HISTORY(new Request(url));
    expect(globalResponse.status).toBe(200);
    const globalHistory = await globalResponse.json();
    expect(globalHistory.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: body.requestId, action: recoveryAction }),
    ]));
    expect(JSON.stringify(globalHistory)).not.toContain("requestHash");
  },
);

it.each(["MANAGEMENT", "SYSTEM_ADMIN"] as const)(
  "denies %s from receiving MISSING stock",
  async role => {
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    const body = await recoveryInput();
    expect((await post(RECOVER_MISSING, body)).status).toBe(403);
    expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
  },
);

it("requires an authenticated active user", async () => {
  mockUser.mockResolvedValue(null);
  expect((await post(RECOVER_MISSING, await recoveryInput())).status).toBe(401);
});

it("replays the saved receipt without restoring an older unit state", async () => {
  const body = await recoveryInput();
  const first = await post(RECOVER_MISSING, body);
  expect(first.status).toBe(201);
  const saved = await first.json();

  const changed = await db.itemUnit.update({
    where: { id: unitId },
    data: { notes: "Subsequent clerical edit", updatedAt: new Date(Date.now() + 1000) },
  });
  const retry = await post(RECOVER_MISSING, body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({ recovery: saved.recovery, replayed: true });
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } })).toEqual(changed);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(1);

  const conflict = await post(RECOVER_MISSING, { ...body, notes: "Different notes" });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
});

it.each([
  ["CLEAR", "GOOD", "CLEAR"],
  ["ON_HOLD", "GOOD", "ON_HOLD"],
  ["PENDING_INSPECTION", "GOOD", "PENDING_INSPECTION"],
  ["PENDING_VERIFICATION", "GOOD", "PENDING_VERIFICATION"],
  ["CLEAR", "DAMAGED", "PENDING_INSPECTION"],
] as const)(
  "restores %s with received condition %s as %s",
  async (previousReadiness, condition, expectedReadiness) => {
    await createMissing(previousReadiness);
    const response = await post(RECOVER_MISSING, {
      ...await recoveryInput(), condition,
    });
    expect(response.status).toBe(201);
    expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
      .toMatchObject({ lossState: "NONE", condition, readiness: expectedReadiness });
  },
);

it.each(["GOOD", "MINOR_DAMAGE", "MISSING_PART"] as const)(
  "rejects changing previously DAMAGED stock to %s through recovery",
  async condition => {
    await createMissing("ON_HOLD", "DAMAGED");
    const response = await post(RECOVER_MISSING, {
      ...await recoveryInput(), condition,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "CONDITION_CONFLICT" });
  },
);

it("accepts the existing damage classification while preserving its hold", async () => {
  await createMissing("ON_HOLD", "DAMAGED");
  const response = await post(RECOVER_MISSING, {
    ...await recoveryInput(), condition: "DAMAGED",
  });
  expect(response.status).toBe(201);
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toMatchObject({ condition: "DAMAGED", readiness: "ON_HOLD", lossState: "NONE" });
});

it.each([
  { override: { notes: "" }, status: 400, error: "INVALID_INPUT" },
  { override: { condition: "MISSING" }, status: 400, error: "INVALID_INPUT" },
  { override: { expectedUpdatedAt: "2000-01-01T00:00:00.000Z" }, status: 409, error: "STALE_UNIT" },
  { override: { occurredAt: "2000-01-01T00:00:00.000Z" }, status: 400, error: "INVALID_TIME" },
  { override: { occurredAt: "2999-01-01T00:00:00.000Z" }, status: 400, error: "INVALID_TIME" },
])("rejects $error without saving a receipt", async ({ override, status, error }) => {
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  const body = { ...await recoveryInput(), ...override };
  const response = await post(RECOVER_MISSING, body);
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error });
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } })).toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects nonexistent reports and locations, and inactive locations", async () => {
  const body = await recoveryInput();
  const missingReport = await post(RECOVER_MISSING, {
    ...body, missingReportId: randomUUID(),
  });
  expect(missingReport.status).toBe(404);
  expect(await missingReport.json()).toMatchObject({ error: "REPORT_NOT_FOUND" });

  const missingLocation = await post(RECOVER_MISSING, {
    ...body, locationId: randomUUID(),
  });
  expect(missingLocation.status).toBe(400);
  expect(await missingLocation.json()).toMatchObject({ error: "INVALID_LOCATION" });

  await db.location.update({ where: { id: locationId! }, data: { isActive: false } });
  const inactiveLocation = await post(RECOVER_MISSING, body);
  expect(inactiveLocation.status).toBe(400);
  expect(await inactiveLocation.json()).toMatchObject({ error: "INVALID_LOCATION" });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([
  { lifecycle: "RETIRED" },
  { custody: "ENGINEERING" },
  { lossState: "NONE" },
  { readiness: "CLEAR" },
] as const)("rejects an incompatible unit state %j", async data => {
  await db.itemUnit.update({ where: { id: unitId }, data });
  const body = await recoveryInput();
  const response = await post(RECOVER_MISSING, body);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "UNIT_STATE_CONFLICT" });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([true, false])(
  "serializes concurrent recoveries with identical request IDs: %s",
  async sameRequest => {
    const body = await recoveryInput();
    const responses = await Promise.all([
      post(RECOVER_MISSING, body),
      post(RECOVER_MISSING, {
        ...body, requestId: sameRequest ? body.requestId : randomUUID(),
      }),
    ]);
    expect(responses.map(response => response.status).sort())
      .toEqual(sameRequest ? [200, 201] : [201, 409]);
    expect(await db.auditEvent.count({
      where: { entityId: unitId, action: recoveryAction },
    })).toBe(1);
  },
);

it("allows only recovery or LOST confirmation to win the same unit version", async () => {
  const recovery = await recoveryInput();
  const confirmation = await confirmationInput();
  const [received, confirmed] = await Promise.all([
    post(RECOVER_MISSING, recovery),
    post(CONFIRM_LOSS, confirmation),
  ]);
  expect([received.status, confirmed.status].sort()).toEqual([201, 409]);

  const unit = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  if (received.status === 201) {
    expect(unit).toMatchObject({ lossState: "NONE", readiness: "CLEAR" });
    expect(await db.auditEvent.count({ where: { id: confirmation.requestId } })).toBe(0);
  } else {
    expect(unit).toMatchObject({ lossState: "LOST", readiness: "ON_HOLD" });
    expect(await db.auditEvent.count({ where: { id: recovery.requestId } })).toBe(0);
  }
});

it("rejects recovery against an earlier MISSING cycle", async () => {
  const oldReportId = missingReportId;
  expect((await post(RECOVER_MISSING, await recoveryInput())).status).toBe(201);

  const unit = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  missingReportId = randomUUID();
  expect((await post(REPORT_MISSING, {
    requestId: missingReportId,
    unitId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit kembali tidak ditemukan.",
  })).status).toBe(201);

  const body = { ...await recoveryInput(), missingReportId: oldReportId };
  const response = await post(RECOVER_MISSING, body);
  expect(response.status).toBe(409);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects stock recovery when an outstanding guest obligation exists", async () => {
  const visit = await db.guestVisit.create({
    data: {
      primaryGuestName: "Recovery fixture",
      normalizedPrimaryGuestName: "recovery fixture",
      roomNumber: "RECOVERY",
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
      primaryGuestNameSnapshot: "Recovery fixture",
      roomNumberSnapshot: "RECOVERY",
      issuedById: actor.id,
      lines: { create: { unitId, conditionAtIssue: "GOOD" } },
    },
  });

  const body = await recoveryInput();
  const response = await post(RECOVER_MISSING, body);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "OUTSTANDING_BORROWING" });
  expect(await db.borrowingLine.count({ where: { unitId, status: "OUTSTANDING" } })).toBe(1);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rolls back the unit when recovery audit persistence fails", async () => {
  const body = await recoveryInput();
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  const failure = new Error("Recovery audit failed");
  const transact = db.$transaction.bind(db);

  vi.spyOn(db, "$transaction").mockImplementationOnce((callback, options) =>
    transact(async tx => {
      const broken = new Proxy(tx, {
        get(target, key) {
          if (key === "auditEvent") return new Proxy(target.auditEvent, {
            get(delegate, action) {
              if (action === "create") return async () => { throw failure; };
              return Reflect.get(delegate, action);
            },
          });
          return Reflect.get(target, key);
        },
      });
      return callback(broken);
    }, options),
  );

  await expect(post(RECOVER_MISSING, body)).rejects.toBe(failure);
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } })).toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("preserves the LOST endpoint contract, request hash and replay", async () => {
  const confirmation = await confirmationInput();
  expect((await post(CONFIRM_LOSS, confirmation)).status).toBe(201);

  const missingBody = await recoveryInput();
  expect((await post(RECOVER_MISSING, missingBody)).status).toBe(409);

  const body = {
    requestId: randomUUID(),
    expectedUpdatedAt: missingBody.expectedUpdatedAt,
    occurredAt: missingBody.occurredAt,
    locationId: missingBody.locationId,
    condition: "GOOD",
    notes: missingBody.notes,
    lossConfirmationId: confirmation.requestId,
  };
  const first = await post(RECOVER_LOST, body);
  expect(first.status).toBe(201);
  const saved = await first.json();

  const event = await db.auditEvent.findUniqueOrThrow({ where: { id: body.requestId } });
  expect(event.newValues).toMatchObject({
    lossConfirmationId: confirmation.requestId,
    missingReportId,
    requestHash: createHash("sha256").update(JSON.stringify(body)).digest("hex"),
  });

  const retry = await post(RECOVER_LOST, body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({ recovery: saved.recovery, replayed: true });
});


it.each(["HK_STAFF", "HK_SUPERVISOR"] as const)(
  "allows %s to recover confirmed LOST stock with immutable history",
  async role => {
    const body = await lostRecoveryInput();
    const before = await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    });
    mockUser.mockResolvedValue({ ...actor, roles: [role] });

    const response = await post(RECOVER_LOST, body);
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const saved = await response.json();
    expect(saved).toMatchObject({
      recovery: {
        id: body.requestId,
        unitId,
        locationId,
        condition: "GOOD",
        readiness: "CLEAR",
        occurredAt: body.occurredAt,
        recordedBy: { id: actor.id },
      },
      replayed: false,
    });

    const unit = await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    });
    expect(unit).toMatchObject({
      lifecycle: before.lifecycle,
      custody: "HOUSEKEEPING",
      lossState: "NONE",
      condition: "GOOD",
      readiness: "CLEAR",
      locationId,
      updatedById: actor.id,
    });
    expect(unit.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(await db.borrowingLine.count({ where: { unitId } })).toBe(0);

    const event = await db.auditEvent.findUniqueOrThrow({
      where: { id: body.requestId },
    });
    expect(event.oldValues).toMatchObject({
      lossState: "LOST",
      readiness: "ON_HOLD",
    });
    expect(event.newValues).toMatchObject({
      missingReportId,
      lossConfirmationId: body.lossConfirmationId,
      lossState: "NONE",
    });
    expect(await db.auditEvent.count({
      where: { id: { in: [missingReportId, body.lossConfirmationId] } },
    })).toBe(2);

    const history = await getItemUnitHistory({
      unitId, page: "1", pageSize: "10",
    });
    expect(history?.events).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: body.requestId,
        action: recoveryAction,
      }),
    ]));
    expect(JSON.stringify(history)).not.toContain("requestHash");

    const url = new URL("http://localhost:3000/api/history");
    url.searchParams.set("q", itemName);
    url.searchParams.set("activity", "LOSS");
    const globalResponse = await GET_HISTORY(new Request(url));
    expect(globalResponse.status).toBe(200);
    const globalHistory = await globalResponse.json();
    expect(globalHistory.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: body.requestId, action: recoveryAction }),
    ]));
    expect(JSON.stringify(globalHistory)).not.toContain("requestHash");
    expect(JSON.stringify(saved)).not.toContain("requestHash");
  },
);

it.each(["MANAGEMENT", "SYSTEM_ADMIN"] as const)(
  "denies %s from recovering LOST stock",
  async role => {
    const body = await lostRecoveryInput();
    mockUser.mockResolvedValue({ ...actor, roles: [role] });

    expect((await post(RECOVER_LOST, body)).status).toBe(403);
    expect(await db.auditEvent.count({
      where: { id: body.requestId },
    })).toBe(0);
    expect(await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    })).toMatchObject({ lossState: "LOST", readiness: "ON_HOLD" });
  },
);

it("requires authentication for LOST recovery", async () => {
  const body = await lostRecoveryInput();
  mockUser.mockResolvedValue(null);
  expect((await post(RECOVER_LOST, body)).status).toBe(401);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([
  ["CLEAR", "GOOD", "CLEAR"],
  ["ON_HOLD", "GOOD", "ON_HOLD"],
  ["PENDING_INSPECTION", "GOOD", "PENDING_INSPECTION"],
  ["PENDING_VERIFICATION", "GOOD", "PENDING_VERIFICATION"],
  ["CLEAR", "DAMAGED", "PENDING_INSPECTION"],
] as const)(
  "recovers LOST stock with previous %s and condition %s as %s",
  async (previousReadiness, condition, readiness) => {
    await createMissing(previousReadiness);
    const body = { ...await lostRecoveryInput(), condition };

    expect((await post(RECOVER_LOST, body)).status).toBe(201);
    expect(await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    })).toMatchObject({
      lossState: "NONE",
      condition,
      readiness,
    });
  },
);

it("preserves existing damage and rejects repair through LOST recovery", async () => {
  await createMissing("ON_HOLD", "DAMAGED");
  const body = await lostRecoveryInput();

  const rejected = await post(RECOVER_LOST, body);
  expect(rejected.status).toBe(400);
  expect(await rejected.json()).toMatchObject({ error: "CONDITION_CONFLICT" });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);

  expect((await post(RECOVER_LOST, {
    ...body, condition: "DAMAGED",
  })).status).toBe(201);
  expect(await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  })).toMatchObject({
    lossState: "NONE",
    condition: "DAMAGED",
    readiness: "ON_HOLD",
  });
});

it.each([
  { override: { notes: " " }, status: 400, error: "INVALID_INPUT" },
  { override: { condition: "LOST" }, status: 400, error: "INVALID_INPUT" },
  {
    override: { expectedUpdatedAt: "2000-01-01T00:00:00.000Z" },
    status: 409,
    error: "STALE_UNIT",
  },
  {
    override: { occurredAt: "2000-01-01T00:00:00.000Z" },
    status: 400,
    error: "INVALID_TIME",
  },
  {
    override: { occurredAt: "2999-01-01T00:00:00.000Z" },
    status: 400,
    error: "INVALID_TIME",
  },
])("rejects LOST recovery with $error atomically", async ({ override, status, error }) => {
  const body = { ...await lostRecoveryInput(), ...override };
  const before = await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  });

  const response = await post(RECOVER_LOST, body);
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error });
  expect(await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  })).toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("requires a LOST confirmation and an active receipt location", async () => {
  const body = await lostRecoveryInput();

  for (const lossConfirmationId of [randomUUID(), missingReportId]) {
    const response = await post(RECOVER_LOST, { ...body, lossConfirmationId });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: "REPORT_NOT_FOUND" });
  }

  const nonexistentLocation = await post(RECOVER_LOST, {
    ...body, locationId: randomUUID(),
  });
  expect(nonexistentLocation.status).toBe(400);
  expect(await nonexistentLocation.json()).toMatchObject({
    error: "INVALID_LOCATION",
  });

  await db.location.update({
    where: { id: locationId! },
    data: { isActive: false },
  });
  const inactiveLocation = await post(RECOVER_LOST, body);
  expect(inactiveLocation.status).toBe(400);
  expect(await inactiveLocation.json()).toMatchObject({
    error: "INVALID_LOCATION",
  });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([
  { lifecycle: "RETIRED" },
  { custody: "ENGINEERING" },
  { lossState: "MISSING" },
  { readiness: "CLEAR" },
] as const)("rejects LOST recovery after incompatible state change %j", async data => {
  const initial = await lostRecoveryInput();
  await db.itemUnit.update({ where: { id: unitId }, data });
  const before = await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  });
  const body = {
    ...initial,
    expectedUpdatedAt: before.updatedAt.toISOString(),
  };

  const response = await post(RECOVER_LOST, body);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "UNIT_STATE_CONFLICT" });
  expect(await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  })).toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([true, false])(
  "serializes LOST recoveries with identical request IDs: %s",
  async sameRequest => {
    const body = await lostRecoveryInput();
    const responses = await Promise.all([
      post(RECOVER_LOST, body),
      post(RECOVER_LOST, {
        ...body,
        requestId: sameRequest ? body.requestId : randomUUID(),
      }),
    ]);

    expect(responses.map(response => response.status).sort())
      .toEqual(sameRequest ? [200, 201] : [201, 409]);
    expect(await db.auditEvent.count({
      where: { entityId: unitId, action: recoveryAction },
    })).toBe(1);
    expect(await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    })).toMatchObject({ lossState: "NONE" });
  },
);

it("does not replay LOST recovery under changed input or a different actor", async () => {
  const body = await lostRecoveryInput();
  expect((await post(RECOVER_LOST, body)).status).toBe(201);

  const changed = await post(RECOVER_LOST, { ...body, notes: "Different receipt" });
  expect(changed.status).toBe(409);
  expect(await changed.json()).toMatchObject({ error: "REQUEST_CONFLICT" });

  mockUser.mockResolvedValue({
    ...actor,
    id: randomUUID(),
    roles: ["HK_STAFF"],
  });
  const differentActor = await post(RECOVER_LOST, body);
  expect(differentActor.status).toBe(409);
  expect(await differentActor.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
});

it("replays LOST recovery without restoring a later unit state", async () => {
  const body = await lostRecoveryInput();
  const first = await post(RECOVER_LOST, body);
  expect(first.status).toBe(201);
  const saved = await first.json();

  const changed = await db.itemUnit.update({
    where: { id: unitId },
    data: {
      readiness: "ON_HOLD",
      notes: "Subsequent operational hold",
      updatedAt: new Date(Date.now() + 1000),
    },
  });

  const replay = await post(RECOVER_LOST, body);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual({
    recovery: saved.recovery,
    replayed: true,
  });
  expect(await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  })).toEqual(changed);
});

it("rejects a LOST confirmation from an earlier loss cycle", async () => {
  const first = await lostRecoveryInput();
  expect((await post(RECOVER_LOST, first)).status).toBe(201);

  const unit = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  missingReportId = randomUUID();
  expect((await post(REPORT_MISSING, {
    requestId: missingReportId,
    unitId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit kembali tidak ditemukan.",
  })).status).toBe(201);

  const current = await lostRecoveryInput();
  const body = {
    ...current,
    lossConfirmationId: first.lossConfirmationId,
  };
  const response = await post(RECOVER_LOST, body);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "UNIT_STATE_CONFLICT" });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("does not resolve an outstanding guest obligation through stock LOST recovery", async () => {
  const body = await lostRecoveryInput();
  const visit = await db.guestVisit.create({
    data: {
      primaryGuestName: "LOST recovery fixture",
      normalizedPrimaryGuestName: "lost recovery fixture",
      roomNumber: "LOST-RECOVERY",
      checkInDate: new Date("2026-10-01"),
      plannedCheckoutDate: new Date("2026-10-03"),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  await db.borrowing.create({
    data: {
      guestVisitId: visit.id,
      requestHash: "b".repeat(64),
      primaryGuestNameSnapshot: "LOST recovery fixture",
      roomNumberSnapshot: "LOST-RECOVERY",
      issuedById: actor.id,
      lines: { create: { unitId, conditionAtIssue: "GOOD" } },
    },
  });

  const before = await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  });
  const response = await post(RECOVER_LOST, body);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "OUTSTANDING_BORROWING" });
  expect(await db.borrowingLine.count({
    where: { unitId, status: "OUTSTANDING" },
  })).toBe(1);
  expect(await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  })).toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rolls back LOST recovery when audit persistence fails", async () => {
  const body = await lostRecoveryInput();
  const before = await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  });
  const failure = new Error("LOST recovery audit failed");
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

  await expect(post(RECOVER_LOST, body)).rejects.toBe(failure);
  expect(await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  })).toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { POST } from "../../src/app/api/item-unit-retirements/route";
import { GET as GET_HISTORY } from "../../src/app/api/history/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { getItemUnitHistory } from "../../src/server/item-unit-history";

vi.mock("../../src/server/get-active-user", () => ({
  getActiveUser: vi.fn(),
}));

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;

const mockUser = vi.mocked(getActiveUser);
const action = "ITEM_UNIT_RETIRED";
let actor: ActiveUser;
let userId: string | undefined;
let itemId: string;
let itemName: string;
let unitId: string;
let locationId: string | undefined;

function post(body: unknown) {
  return POST(new Request("http://localhost:3000/api/item-unit-retirements", {
    method: "POST",
    headers: {
      Origin: "http://localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }));
}

async function input() {
  const unit = await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  });
  return {
    requestId: randomUUID(),
    unitId,
    expectedUpdatedAt: unit.updatedAt.toISOString(),
    notes: "Unit dihentikan dari penggunaan operasional.",
  };
}

async function savedEvidence(photoUnitId: string, eventEntityId = photoUnitId) {
  const event = await db.auditEvent.create({
    data: {
      actorId: actor.id,
      action: "STOCK_UNIT_CREATED",
      entityType: "ITEM_UNIT",
      entityId: eventEntityId,
    },
  });
  return db.itemUnitPhoto.create({
    data: {
      unitId: photoUnitId,
      auditEventId: event.id,
      photoKey: `retirement-test-${randomUUID()}`,
    },
  });
}

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  mockUser.mockReset();

  const user = await db.user.create({
    data: {
      name: "Retirement API test",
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

  itemName = `Retirement ${randomUUID()}`;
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
      code: `RETIREMENT_${randomUUID()}`,
      name: "Retirement test storage",
    },
  });
  locationId = location.id;

  const unit = await db.itemUnit.create({
    data: {
      itemId,
      locationId,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  unitId = unit.id;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (!userId) return;

  await db.$transaction([
    db.itemUnitPhoto.deleteMany({
      where: { unit: { createdById: userId } },
    }),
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

it.each([
  { condition: "GOOD", readiness: "CLEAR" },
  { condition: "DAMAGED", readiness: "ON_HOLD" },
] as const)("retires without changing physical facts: %j", async data => {
  await db.itemUnit.update({ where: { id: unitId }, data });
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  const body = await input();
  const response = await post(body);

  expect(response.status).toBe(201);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toMatchObject({
    replayed: false,
    retirement: {
      id: body.requestId,
      unitId,
      notes: body.notes,
      recordedBy: { id: actor.id },
      photos: [],
    },
  });

  const after = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  expect(after).toMatchObject({
    lifecycle: "RETIRED",
    custody: before.custody,
    locationId: before.locationId,
    condition: before.condition,
    readiness: before.readiness,
    lossState: before.lossState,
    updatedById: actor.id,
  });
  expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());

  const history = await getItemUnitHistory({
    unitId, page: "1", pageSize: "10",
  });
  const event = history?.events.find(entry => entry.id === body.requestId);
  expect(event).toMatchObject({
    action,
    oldValues: { lifecycle: "ACTIVE" },
    newValues: { lifecycle: "RETIRED", evidencePhotoIds: [] },
  });
  expect(event?.newValues).not.toHaveProperty("requestHash");

  const url = new URL("http://localhost:3000/api/history");
  url.searchParams.set("q", itemName);
  url.searchParams.set("activity", "INVENTORY");
  const globalResponse = await GET_HISTORY(new Request(url));
  expect(globalResponse.status).toBe(200);
  const globalHistory = await globalResponse.json();
  expect(globalHistory.rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: body.requestId, action }),
  ]));
});

it.each(["HK_STAFF", "MANAGEMENT", "SYSTEM_ADMIN"] as const)(
  "denies retirement by %s",
  async role => {
    const body = await input();
    const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
    mockUser.mockResolvedValue({ ...actor, roles: [role] });

    expect((await post(body)).status).toBe(403);
    expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
      .toEqual(before);
    expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
  },
);

it("requires an authenticated active user", async () => {
  const body = await input();
  mockUser.mockResolvedValue(null);
  expect((await post(body)).status).toBe(401);
});

it("references saved evidence without changing its original association", async () => {
  const photo = await savedEvidence(unitId);
  const body = { ...await input(), evidencePhotoIds: [photo.id] };
  const response = await post(body);

  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({
    retirement: {
      photos: [{
        id: photo.id,
        url: `/api/item-units/${unitId}/photos/${photo.id}`,
      }],
    },
  });
  expect(await db.itemUnitPhoto.findUniqueOrThrow({ where: { id: photo.id } }))
    .toEqual(photo);

  const history = await getItemUnitHistory({
    unitId, page: "1", pageSize: "10",
  });
  const event = history?.events.find(entry => entry.id === body.requestId);
  expect(event?.photos).toEqual([{
    id: photo.id,
    url: `/api/item-units/${unitId}/photos/${photo.id}`,
  }]);
});

it("rejects cross-unit evidence and evidence with an unrelated source event", async () => {
  const otherUnit = await db.itemUnit.create({
    data: { itemId, createdById: actor.id, updatedById: actor.id },
  });
  const foreignPhoto = await savedEvidence(otherUnit.id);
  const mismatchedPhoto = await savedEvidence(unitId, otherUnit.id);
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });

  for (const photo of [foreignPhoto, mismatchedPhoto]) {
    const body = { ...await input(), evidencePhotoIds: [photo.id] };
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "INVALID_EVIDENCE" });
    expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
  }
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toEqual(before);
});

it("replays the original result without undoing subsequent changes", async () => {
  const body = await input();
  const first = await post(body);
  expect(first.status).toBe(201);
  const saved = await first.json();

  const changed = await db.itemUnit.update({
    where: { id: unitId },
    data: { notes: "Subsequent clerical edit" },
  });
  const retry = await post(body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({
    retirement: saved.retirement,
    replayed: true,
  });
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toEqual(changed);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(1);

  const conflict = await post({ ...body, notes: "Different retirement reason" });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
});

it.each([
  { lifecycle: "RETIRED" },
  { custody: "GUEST" },
  { custody: "ENGINEERING" },
  { lossState: "MISSING" },
  { lossState: "LOST" },
] as const)("rejects an ineligible unit state %j", async data => {
  await db.itemUnit.update({ where: { id: unitId }, data });
  const body = await input();
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  const response = await post(body);

  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "UNIT_STATE_CONFLICT" });
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects stale versions and missing units", async () => {
  const body = await input();
  const stale = await post({
    ...body, expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
  });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: "STALE_UNIT" });

  const missing = await post({ ...body, unitId: randomUUID() });
  expect(missing.status).toBe(404);
  expect(await missing.json()).toMatchObject({ error: "UNIT_NOT_FOUND" });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects an outstanding obligation even when custody says Housekeeping", async () => {
  const visit = await db.guestVisit.create({
    data: {
      primaryGuestName: "Retirement fixture",
      normalizedPrimaryGuestName: "retirement fixture",
      roomNumber: "RETIREMENT",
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
      primaryGuestNameSnapshot: "Retirement fixture",
      roomNumberSnapshot: "RETIREMENT",
      issuedById: actor.id,
      lines: { create: { unitId, conditionAtIssue: "GOOD" } },
    },
  });

  const body = await input();
  const response = await post(body);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "OUTSTANDING_BORROWING" });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toMatchObject({ lifecycle: "ACTIVE" });
});

it.each([true, false])(
  "serializes concurrent retirement with identical request IDs: %s",
  async sameRequest => {
    const body = await input();
    const responses = await Promise.all([
      post(body),
      post({ ...body, requestId: sameRequest ? body.requestId : randomUUID() }),
    ]);
    expect(responses.map(response => response.status).sort())
      .toEqual(sameRequest ? [200, 201] : [201, 409]);
    expect(await db.auditEvent.count({
      where: { entityId: unitId, action },
    })).toBe(1);
  },
);

it("rolls back the unit when retirement audit persistence fails", async () => {
  const body = await input();
  const before = await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } });
  const failure = new Error("Retirement audit failed");
  const transact = db.$transaction.bind(db);

  vi.spyOn(db, "$transaction").mockImplementationOnce((callback, options) =>
    transact(async tx => {
      const broken = new Proxy(tx, {
        get(target, key) {
          if (key === "auditEvent") return new Proxy(target.auditEvent, {
            get(delegate, operation) {
              if (operation === "create") return async () => { throw failure; };
              return Reflect.get(delegate, operation);
            },
          });
          return Reflect.get(target, key);
        },
      });
      return callback(broken);
    }, options),
  );

  await expect(post(body)).rejects.toBe(failure);
  expect(await db.itemUnit.findUniqueOrThrow({ where: { id: unitId } }))
    .toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([
  { notes: "   " },
  { evidencePhotoIds: ["invalid"] },
  { unexpected: true },
])("rejects malformed retirement input %j", async override => {
  const body = { ...await input(), ...override };
  const response = await post(body);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "INVALID_INPUT" });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

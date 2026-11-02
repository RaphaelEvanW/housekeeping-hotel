import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { POST } from "../../src/app/api/item-unit-reactivations/route";
import { POST as INSPECT } from "../../src/app/api/unit-verifications/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { getItemUnits } from "../../src/server/item-units";
import { getItemUnitHistory } from "../../src/server/item-unit-history";
import type { VerifyUnitsInput } from "../../src/server/verify-units-input";
import * as unitPhotos from "../../src/server/unit-photo";

vi.mock("../../src/server/get-active-user", () => ({
  getActiveUser: vi.fn(),
}));

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;

const mockUser = vi.mocked(getActiveUser);
const storedKeys: string[] = [];
let actor: ActiveUser;
let userId: string | undefined;
let itemId: string;
let unitIds: string[];
let locationId: string | undefined;
let files: File[][];

function currentUnits() {
  return db.itemUnit.findMany({
    where: { id: { in: unitIds } },
    orderBy: { id: "asc" },
  });
}

async function input(): Promise<VerifyUnitsInput> {
  const units = await currentUnits();
  return {
    requestId: randomUUID(),
    units: units.map(unit => ({
      unitId: unit.id,
      expectedUpdatedAt: unit.updatedAt.toISOString(),
      result: "FIT_FOR_USE",
      notes: "Pemeriksaan fisik untuk reaktivasi unit.",
    })),
  };
}

function post(
  body: unknown,
  photos = files,
  handler: typeof POST = POST,
) {
  const form = new FormData();
  form.set("data", JSON.stringify(body));
  photos.forEach((group, index) => {
    group.forEach(file => form.append(`photo-${index}`, file));
  });

  return handler(new Request("http://localhost:3000/api/test", {
    method: "POST",
    headers: { Origin: "http://localhost:3000" },
    body: form,
  }));
}

async function expectNoSave(
  before: Awaited<ReturnType<typeof currentUnits>>,
) {
  expect(await currentUnits()).toEqual(before);
  expect(await db.auditEvent.count({
    where: { actorId: actor.id },
  })).toBe(0);
  expect(await db.itemUnitPhoto.count({
    where: { unitId: { in: unitIds } },
  })).toBe(0);

  for (const key of storedKeys) {
    await expect(unitPhotos.readUnitPhoto(key))
      .rejects.toMatchObject({ code: "ENOENT" });
  }
}

beforeEach(async () => {
  userId = undefined;
  locationId = undefined;
  storedKeys.length = 0;
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  mockUser.mockReset();

  const user = await db.user.create({
    data: {
      name: "Reactivation API test",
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

  const name = `Reactivation ${randomUUID()}`;
  const item = await db.item.create({
    data: {
      name,
      normalizedName: name.toLowerCase(),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  itemId = item.id;

  const location = await db.location.create({
    data: {
      code: `REACTIVATION_${randomUUID()}`,
      name: "Reactivation test storage",
    },
  });
  locationId = location.id;

  const units = await db.itemUnit.createManyAndReturn({
    data: [0, 1].map(() => ({
      itemId,
      locationId,
      lifecycle: "RETIRED" as const,
      readiness: "ON_HOLD" as const,
      createdById: actor.id,
      updatedById: actor.id,
    })),
    select: { id: true },
  });
  unitIds = units.map(unit => unit.id).sort();

  files = [];
  for (const background of ["#ff0000", "#0000ff"]) {
    const bytes = await sharp({
      create: { width: 12, height: 12, channels: 3, background },
    }).png().toBuffer();
    files.push([
      new File([new Uint8Array(bytes)], "verification.png", {
        type: "image/png",
      }),
    ]);
  }

  const store = unitPhotos.storeUnitPhoto;
  vi.spyOn(unitPhotos, "storeUnitPhoto").mockImplementation(async bytes => {
    const key = await store(bytes);
    storedKeys.push(key);
    return key;
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();

  if (userId) {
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
  }

  await Promise.all(
    [...new Set(storedKeys)].map(key => unitPhotos.removeUnitPhoto(key)),
  );
  userId = undefined;
  locationId = undefined;
});

afterAll(() => db.$disconnect());

it("activates FIT units, retains UNFIT units and preserves physical facts", async () => {
  await db.itemUnit.update({
    where: { id: unitIds[1] },
    data: { condition: "DAMAGED" },
  });
  const before = await currentUnits();
  const body = await input();
  body.units[1].result = "UNFIT_FOR_USE";

  const response = await post(body);
  expect(response.status).toBe(201);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const saved = await response.json();
  expect(saved).toMatchObject({
    replayed: false,
    verification: {
      id: body.requestId,
      verifiedBy: { id: actor.id },
      units: [
        {
          unitId: unitIds[0],
          result: "FIT_FOR_USE",
          lifecycle: "ACTIVE",
          readiness: "CLEAR",
          condition: "GOOD",
        },
        {
          unitId: unitIds[1],
          result: "UNFIT_FOR_USE",
          lifecycle: "RETIRED",
          readiness: "ON_HOLD",
          condition: "DAMAGED",
        },
      ],
    },
  });

  const after = await currentUnits();
  for (let index = 0; index < after.length; index++) {
    expect(after[index]).toMatchObject({
      id: before[index].id,
      condition: before[index].condition,
      custody: before[index].custody,
      locationId: before[index].locationId,
      lossState: before[index].lossState,
    });
    expect(after[index].updatedAt.getTime())
      .toBeGreaterThan(before[index].updatedAt.getTime());

    const history = await getItemUnitHistory({
      unitId: after[index].id,
      page: "1",
      pageSize: "10",
    });
    const event = history?.events.find(entry =>
      entry.action === "ITEM_UNIT_VERIFIED",
    );
    expect(event?.newValues).toMatchObject({
      verificationId: body.requestId,
      operation: "REACTIVATION",
      lifecycle: index === 0 ? "ACTIVE" : "RETIRED",
    });
    expect(event?.photos).toHaveLength(1);
  }

  const photos = await db.itemUnitPhoto.findMany({
    where: { unitId: { in: unitIds } },
  });
  expect(photos).toHaveLength(2);
  for (const photo of photos) {
    expect((await unitPhotos.readUnitPhoto(photo.photoKey)).length)
      .toBeGreaterThan(0);
  }

  const borrowable = await getItemUnits(itemId, undefined, true);
  expect(borrowable?.units.map(unit => unit.id)).toEqual([unitIds[0]]);
});

it("does not turn Engineering custody into borrowable Housekeeping stock", async () => {
  await db.itemUnit.update({
    where: { id: unitIds[0] },
    data: { custody: "ENGINEERING" },
  });
  const response = await post(await input());
  expect(response.status).toBe(201);

  expect(await db.itemUnit.findUniqueOrThrow({
    where: { id: unitIds[0] },
  })).toMatchObject({
    lifecycle: "ACTIVE",
    custody: "ENGINEERING",
    locationId,
  });
  const borrowable = await getItemUnits(itemId, undefined, true);
  expect(borrowable?.units.map(unit => unit.id)).toEqual([unitIds[1]]);
});

it.each(["HK_STAFF", "MANAGEMENT", "SYSTEM_ADMIN"] as const)(
  "denies reactivation by %s",
  async role => {
    const body = await input();
    const before = await currentUnits();
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await post(body)).status).toBe(403);
    await expectNoSave(before);
  },
);

it("requires an authenticated active user", async () => {
  const body = await input();
  mockUser.mockResolvedValue(null);
  expect((await post(body)).status).toBe(401);
});

it("requires a new photo for every unit in the batch", async () => {
  const before = await currentUnits();
  const response = await post(await input(), [files[0], []]);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "PHOTOS_REQUIRED" });
  await expectNoSave(before);
});

it("rejects invalid photo bytes without saving the batch", async () => {
  const before = await currentUnits();
  const fake = new File(["not an image"], "fake.png", { type: "image/png" });
  const response = await post(await input(), [files[0], [fake]]);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "INVALID_PHOTO" });
  await expectNoSave(before);
});

it("replays matching metadata and bytes without reverting later changes", async () => {
  const body = await input();
  const first = await post(body);
  expect(first.status).toBe(201);
  const saved = await first.json();

  await db.itemUnit.updateMany({
    where: { id: { in: unitIds } },
    data: { notes: "Subsequent clerical edit" },
  });
  const changed = await currentUnits();

  const retry = await post(body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({
    verification: saved.verification,
    replayed: true,
  });
  expect(await currentUnits()).toEqual(changed);
  expect(await db.itemUnitPhoto.count({
    where: { unitId: { in: unitIds } },
  })).toBe(2);

  const changedNotes = {
    ...body,
    units: body.units.map(unit => ({ ...unit, notes: "Different notes" })),
  };
  const conflict = await post(changedNotes);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: "REQUEST_CONFLICT" });

  const differentBytes = await post(body, [files[1], files[0]]);
  expect(differentBytes.status).toBe(409);
  expect(await differentBytes.json()).toMatchObject({
    error: "REQUEST_CONFLICT",
  });
});

it("does not replay reactivation through the ordinary inspection endpoint", async () => {
  const body = await input();
  expect((await post(body)).status).toBe(201);
  const before = await currentUnits();

  const response = await post(body, files, INSPECT);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
  expect(await currentUnits()).toEqual(before);
});

it.each([
  { lifecycle: "ACTIVE" },
  { custody: "GUEST" },
  { lossState: "MISSING" },
  { lossState: "LOST" },
] as const)("rejects the entire batch for incompatible state %j", async data => {
  await db.itemUnit.update({ where: { id: unitIds[1] }, data });
  const before = await currentUnits();
  const response = await post(await input());

  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: "UNIT_STATE_CONFLICT",
  });
  await expectNoSave(before);
});

it("rejects the entire batch when one unit version is stale", async () => {
  const before = await currentUnits();
  const body = await input();
  body.units[1].expectedUpdatedAt = "2000-01-01T00:00:00.000Z";

  const response = await post(body);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "STALE_UNIT" });
  await expectNoSave(before);
});

it("rejects missing units without partially reactivating existing units", async () => {
  const before = await currentUnits();
  const body = await input();
  body.units[1].unitId = randomUUID();

  const response = await post(body);
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: "UNITS_NOT_FOUND" });
  await expectNoSave(before);
});

it("rejects an outstanding borrowing obligation", async () => {
  const visit = await db.guestVisit.create({
    data: {
      primaryGuestName: "Reactivation fixture",
      normalizedPrimaryGuestName: "reactivation fixture",
      roomNumber: "REACTIVATION",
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
      primaryGuestNameSnapshot: "Reactivation fixture",
      roomNumberSnapshot: "REACTIVATION",
      issuedById: actor.id,
      lines: {
        create: { unitId: unitIds[0], conditionAtIssue: "GOOD" },
      },
    },
  });

  const before = await currentUnits();
  const response = await post(await input());
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error: "OUTSTANDING_BORROWING",
  });
  await expectNoSave(before);
});

it.each([true, false])(
  "serializes concurrent batches with identical request IDs: %s",
  async sameRequest => {
    const body = await input();
    const responses = await Promise.all([
      post(body),
      post({ ...body, requestId: sameRequest ? body.requestId : randomUUID() }),
    ]);
    expect(responses.map(response => response.status).sort())
      .toEqual(sameRequest ? [200, 201] : [201, 409]);

    expect(await db.auditEvent.count({
      where: {
        actorId: actor.id,
        action: "UNIT_REACTIVATION_BATCH_SAVED",
      },
    })).toBe(1);
    expect(await db.itemUnitPhoto.count({
      where: { unitId: { in: unitIds } },
    })).toBe(2);

    const reads = await Promise.allSettled(
      storedKeys.map(key => unitPhotos.readUnitPhoto(key)),
    );
    expect(reads.filter(read => read.status === "fulfilled")).toHaveLength(2);
  },
);

it("rolls back unit changes, batch audit and photos when unit audit fails", async () => {
  const body = await input();
  const before = await currentUnits();
  const failure = new Error("Reactivation unit audit failed");
  const transact = db.$transaction.bind(db);

  vi.spyOn(db, "$transaction").mockImplementationOnce((callback, options) =>
    transact(async tx => {
      const broken = new Proxy(tx, {
        get(target, key) {
          if (key === "auditEvent") return new Proxy(target.auditEvent, {
            get(delegate, operation) {
              if (operation === "create") {
                return async (
                  args: Parameters<typeof target.auditEvent.create>[0],
                ) => {
                  if (args.data.action === "ITEM_UNIT_VERIFIED") throw failure;
                  return target.auditEvent.create(args);
                };
              }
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
  await expectNoSave(before);
});

it("rejects blank notes and duplicate unit selections", async () => {
  const before = await currentUnits();
  const body = await input();
  const blankNotes = {
    ...body,
    units: body.units.map(unit => ({ ...unit, notes: "   " })),
  };
  expect((await post(blankNotes)).status).toBe(400);
  expect((await post({
    ...body, units: [body.units[0], body.units[0]],
  })).status).toBe(400);
  await expectNoSave(before);
});

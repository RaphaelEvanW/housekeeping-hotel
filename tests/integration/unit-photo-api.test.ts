import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { GET } from "../../src/app/api/item-units/[unitId]/photos/[photoId]/route";
import { GET as GET_UNIT_DETAIL } from "../../src/app/api/item-units/[unitId]/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { getItemUnitHistory } from "../../src/server/item-unit-history";
import {
  prepareUnitPhoto,
  readUnitPhoto,
  removeUnitPhoto,
  storeUnitPhoto,
} from "../../src/server/unit-photo";

vi.mock("../../src/server/get-active-user", () => ({
  getActiveUser: vi.fn(),
}));

const user = vi.mocked(getActiveUser);

let actorId: string | undefined;
let unitId: string;
let photoId: string;
let photoKey: string;
const storedKeys: string[] = [];

function getPhoto(targetUnit = unitId, targetPhoto = photoId) {
  return GET(
    new Request(
      `http://localhost:3000/api/item-units/${targetUnit}/photos/${targetPhoto}`,
    ),
    {
      params: Promise.resolve({
        unitId: targetUnit,
        photoId: targetPhoto,
      }),
    },
  );
}

function getDetail(targetUnit = unitId) {
  return GET_UNIT_DETAIL(
    new Request(`http://localhost:3000/api/item-units/${targetUnit}`),
    { params: Promise.resolve({ unitId: targetUnit }) },
  );
}

async function additionalPhoto(
  action: string,
  photoUnitId = unitId,
  eventEntityId = photoUnitId,
  entityType = "ITEM_UNIT",
) {
  if (!actorId) throw new Error("Missing fixture actor");

  const key = await storeUnitPhoto(await readUnitPhoto(photoKey));
  storedKeys.push(key);

  const event = await db.auditEvent.create({
    data: {
      actorId,
      action,
      entityType,
      entityId: eventEntityId,
    },
  });
  return db.itemUnitPhoto.create({
    data: {
      unitId: photoUnitId,
      auditEventId: event.id,
      photoKey: key,
    },
  });
}

beforeEach(async () => {
  actorId = undefined;
  user.mockReset();

  const actor = await db.user.create({
    data: {
      name: "Photo evidence test",
      email: `${randomUUID()}@example.test`,
    },
  });
  actorId = actor.id;

  user.mockResolvedValue({
    id: actor.id,
    name: actor.name,
    isActive: true,
    roles: ["HK_STAFF"],
  });

  const name = `Photo evidence ${randomUUID()}`;
  const item = await db.item.create({
    data: {
      name,
      normalizedName: name.toLowerCase(),
      createdById: actor.id,
      updatedById: actor.id,
    },
  });

  const unit = await db.itemUnit.create({
    data: {
      itemId: item.id,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  unitId = unit.id;

  const event = await db.auditEvent.create({
    data: {
      actorId: actor.id,
      action: "STOCK_UNIT_CREATED",
      entityType: "ITEM_UNIT",
      entityId: unit.id,
    },
  });

  const bytes = await sharp({
    create: {
      width: 16,
      height: 12,
      channels: 3,
      background: "#131B2E",
    },
  }).png().toBuffer();

  const prepared = await prepareUnitPhoto(
    new File([new Uint8Array(bytes)], "unit.png", {
      type: "image/png",
    }),
  );

  photoKey = await storeUnitPhoto(prepared);
  storedKeys.push(photoKey);

  const photo = await db.itemUnitPhoto.create({
    data: {
      unitId,
      auditEventId: event.id,
      photoKey,
    },
  });
  photoId = photo.id;
});

afterEach(async () => {
  try {
    if (!actorId) return;

    await db.itemUnitPhoto.deleteMany({
      where: { unit: { createdById: actorId } },
    });
    await db.auditEvent.deleteMany({ where: { actorId } });
    await db.itemUnit.deleteMany({ where: { createdById: actorId } });
    await db.item.deleteMany({ where: { createdById: actorId } });
    await db.user.delete({ where: { id: actorId } });
  } finally {
    await Promise.all(storedKeys.splice(0).map(removeUnitPhoto));
    actorId = undefined;
    user.mockReset();
  }
});

afterAll(() => db.$disconnect());

it("requires an authorized inventory reader", async () => {
  user.mockResolvedValueOnce(null);
  expect((await getPhoto()).status).toBe(401);

  if (!actorId) throw new Error("Missing fixture actor");
  user.mockResolvedValueOnce({
    id: actorId,
    name: "IT",
    isActive: true,
    roles: ["SYSTEM_ADMIN"],
  });
  expect((await getPhoto()).status).toBe(403);
});

it.each(["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const)(
  "serves private WebP to %s",
  async role => {
    if (!actorId) throw new Error("Missing fixture actor");
    user.mockResolvedValueOnce({
      id: actorId,
      name: "Reader",
      isActive: true,
      roles: [role],
    });

    const response = await getPhoto();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Type")).toBe("image/webp");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const bytes = Buffer.from(await response.arrayBuffer());
    expect((await sharp(bytes).metadata()).format).toBe("webp");
  },
);

it("rejects invalid IDs, missing photos and another unit's URL", async () => {
  expect((await getPhoto("invalid")).status).toBe(404);
  expect((await getPhoto(unitId, randomUUID())).status).toBe(404);
  expect((await getPhoto(randomUUID(), photoId)).status).toBe(404);
});

it("rejects a mismatched audit event", async () => {
  if (!actorId) throw new Error("Missing fixture actor");

  const event = await db.auditEvent.create({
    data: {
      actorId,
      action: "ITEM_UPDATED",
      entityType: "ITEM",
      entityId: randomUUID(),
    },
  });

  await db.itemUnitPhoto.update({
    where: { id: photoId },
    data: { auditEventId: event.id },
  });

  expect((await getPhoto()).status).toBe(404);
});

it("returns 404 for a missing file without deleting its evidence record", async () => {
  await removeUnitPhoto(photoKey);

  expect((await getPhoto()).status).toBe(404);
  expect(
    await db.itemUnitPhoto.findUnique({ where: { id: photoId } }),
  ).not.toBeNull();
});

it("includes private photo URLs in history without exposing storage keys", async () => {
  const history = await getItemUnitHistory({ unitId });

  expect(history?.events[0].photos).toEqual([
    {
      id: photoId,
      url: `/api/item-units/${unitId}/photos/${photoId}`,
    },
  ]);
  expect(JSON.stringify(history)).not.toContain(photoKey);
});

it.each(["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const)(
  "allows %s to read unit detail with private registration-photo references",
  async role => {
    if (!actorId) throw new Error("Missing fixture actor");
    user.mockResolvedValueOnce({
      id: actorId,
      name: "Reader",
      isActive: true,
      roles: [role],
    });
    const before = await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    });
    const auditCount = await db.auditEvent.count({ where: { actorId } });

    const response = await getDetail();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const { unit } = await response.json();

    expect(unit).toMatchObject({
      id: unitId,
      itemId: before.itemId,
      unitNumber: before.unitNumber,
      name: null,
      serialNumber: null,
      notes: null,
      lifecycle: "ACTIVE",
      custody: "HOUSEKEEPING",
      condition: "GOOD",
      readiness: "CLEAR",
      lossState: "NONE",
      location: null,
      createdAt: before.createdAt.toISOString(),
      updatedAt: before.updatedAt.toISOString(),
      registrationPhotos: [{
        id: photoId,
        url: `/api/item-units/${unitId}/photos/${photoId}`,
      }],
    });
    expect(unit.unitCode).toBe(
      `HK-${String(before.unitNumber).padStart(6, "0")}`,
    );
    expect(unit.createdBy).toEqual({
      id: actorId,
      name: "Photo evidence test",
    });
    expect(unit.updatedBy).toEqual(unit.createdBy);
    expect(unit).not.toHaveProperty("photos");
    expect(unit).not.toHaveProperty("createdById");
    expect(unit).not.toHaveProperty("updatedById");
    expect(JSON.stringify(unit)).not.toContain(photoKey);

    expect(await db.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    })).toEqual(before);
    expect(await db.auditEvent.count({ where: { actorId } })).toBe(auditCount);
  },
);

it("denies unauthenticated and IT-only access to unit detail", async () => {
  user.mockResolvedValueOnce(null);
  expect((await getDetail()).status).toBe(401);

  if (!actorId) throw new Error("Missing fixture actor");
  user.mockResolvedValueOnce({
    id: actorId,
    name: "IT",
    isActive: true,
    roles: ["SYSTEM_ADMIN"],
  });
  expect((await getDetail()).status).toBe(403);
});

it("distinguishes invalid and nonexistent unit-detail IDs", async () => {
  const invalid = await getDetail("invalid");
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ error: "INVALID_INPUT" });

  const missing = await getDetail(randomUUID());
  expect(missing.status).toBe(404);
  expect(await missing.json()).toMatchObject({ error: "ITEM_UNIT_NOT_FOUND" });
});

it("keeps creator and updater identities distinct and limited", async () => {
  if (!actorId) throw new Error("Missing fixture actor");
  const editor = await db.user.create({
    data: {
      name: "Unit editor",
      email: `${randomUUID()}@example.test`,
    },
  });

  try {
    await db.itemUnit.update({
      where: { id: unitId },
      data: { updatedById: editor.id },
    });
    const response = await getDetail();
    expect(response.status).toBe(200);
    const { unit } = await response.json();

    expect(unit.createdBy).toEqual({
      id: actorId,
      name: "Photo evidence test",
    });
    expect(unit.updatedBy).toEqual({
      id: editor.id,
      name: "Unit editor",
    });
    expect(JSON.stringify(unit)).not.toContain(editor.email);
  } finally {
    await db.itemUnit.update({
      where: { id: unitId },
      data: { updatedById: actorId },
    });
    await db.user.delete({ where: { id: editor.id } });
  }
});

it("selects only matching registration evidence and preserves all source associations", async () => {
  if (!actorId) throw new Error("Missing fixture actor");
  const existing = await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  });
  const otherUnit = await db.itemUnit.create({
    data: {
      itemId: existing.itemId,
      createdById: actorId,
      updatedById: actorId,
    },
  });

  const secondRegistration = await additionalPhoto("STOCK_UNIT_CREATED");
  await additionalPhoto("BORROWING_ISSUED");
  await additionalPhoto("BORROWING_RETURNED");
  await additionalPhoto("ITEM_UNIT_CONDITION_UPDATED");
  await additionalPhoto("STOCK_UNIT_CREATED", otherUnit.id, unitId);
  await additionalPhoto("STOCK_UNIT_CREATED", unitId, otherUnit.id);
  await additionalPhoto("STOCK_UNIT_CREATED", unitId, unitId, "ITEM");

  const before = await db.itemUnitPhoto.findMany({
    where: { unit: { createdById: actorId } },
    orderBy: { id: "asc" },
  });
  const response = await getDetail();
  expect(response.status).toBe(200);
  const { unit } = await response.json();

  expect(unit.registrationPhotos).toEqual(
    [photoId, secondRegistration.id].sort().map(id => ({
      id,
      url: `/api/item-units/${unitId}/photos/${id}`,
    })),
  );
  expect(await db.itemUnitPhoto.findMany({
    where: { unit: { createdById: actorId } },
    orderBy: { id: "asc" },
  })).toEqual(before);

  const photoResponse = await getPhoto(unitId, secondRegistration.id);
  expect(photoResponse.status).toBe(200);
  expect(photoResponse.headers.get("Cache-Control")).toBe("private, no-store");
  const bytes = Buffer.from(await photoResponse.arrayBuffer());
  expect((await sharp(bytes).metadata()).format).toBe("webp");
});

it("does not substitute operational photos when registration photos are absent", async () => {
  await db.itemUnitPhoto.delete({ where: { id: photoId } });
  await additionalPhoto("BORROWING_ISSUED");
  await additionalPhoto("BORROWING_RETURNED");
  await additionalPhoto("ITEM_UNIT_CONDITION_UPDATED");

  const response = await getDetail();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    unit: { id: unitId, registrationPhotos: [] },
  });
});

it("keeps retired units and their registration evidence readable under inactive types", async () => {
  const existing = await db.itemUnit.findUniqueOrThrow({
    where: { id: unitId },
  });
  await db.item.update({
    where: { id: existing.itemId },
    data: { isActive: false },
  });
  await db.itemUnit.update({
    where: { id: unitId },
    data: { lifecycle: "RETIRED" },
  });

  const response = await getDetail();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    unit: {
      id: unitId,
      lifecycle: "RETIRED",
      item: { id: existing.itemId, isActive: false },
      registrationPhotos: [{
        id: photoId,
        url: `/api/item-units/${unitId}/photos/${photoId}`,
      }],
    },
  });
  expect((await getPhoto()).status).toBe(200);
});

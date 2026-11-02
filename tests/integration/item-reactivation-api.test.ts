import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { GET, POST } from "../../src/app/api/items/[itemId]/reactivations/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import {
  decideItemDeactivation,
  requestItemDeactivation,
} from "../../src/server/item-deactivation";

vi.mock("../../src/server/get-active-user", () => ({
  getActiveUser: vi.fn(),
}));

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;

const mockUser = vi.mocked(getActiveUser);
const action = "ITEM_REACTIVATED";
let actor: ActiveUser;
let userId: string | undefined;
let itemId: string;
let deactivationId: string;

function post(
  body: unknown,
  targetId = itemId,
  headerOverrides: Record<string, string> = {},
) {
  return POST(new Request(
    `http://localhost:3000/api/items/${targetId}/reactivations`,
    {
      method: "POST",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
        ...headerOverrides,
      },
      body: JSON.stringify(body),
    },
  ), { params: Promise.resolve({ itemId: targetId }) });
}

function get(query = "", targetId = itemId) {
  return GET(
    new Request(`http://localhost:3000/api/items/${targetId}/reactivations?${query}`),
    { params: Promise.resolve({ itemId: targetId }) },
  );
}

async function input() {
  const item = await db.item.findUniqueOrThrow({ where: { id: itemId } });
  return {
    requestId: randomUUID(),
    expectedUpdatedAt: item.updatedAt.toISOString(),
    reason: "Jenis barang digunakan kembali.",
  };
}

async function deactivate() {
  const request = await requestItemDeactivation(
    itemId,
    { reason: "Jenis barang sementara tidak digunakan." },
    actor.id,
  );
  return decideItemDeactivation(
    request.id,
    { decision: "APPROVE" },
    actor.id,
  );
}

beforeEach(async () => {
  userId = undefined;
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  mockUser.mockReset();

  const user = await db.user.create({
    data: {
      name: "Item reactivation test",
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

  const name = `Item reactivation ${randomUUID()}`;
  const item = await db.item.create({
    data: {
      name,
      normalizedName: name.toLowerCase(),
      description: "Existing catalog description",
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  itemId = item.id;

  await db.itemUnit.createMany({
    data: [
      {
        itemId,
        createdById: actor.id,
        updatedById: actor.id,
      },
      {
        itemId,
        lifecycle: "RETIRED",
        condition: "DAMAGED",
        readiness: "ON_HOLD",
        createdById: actor.id,
        updatedById: actor.id,
      },
    ],
  });
  deactivationId = (await deactivate()).id;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (!userId) return;

  await db.$transaction([
    db.auditEvent.deleteMany({ where: { actorId: userId } }),
    db.itemDeactivationRequest.deleteMany({
      where: { item: { createdById: userId } },
    }),
    db.itemUnit.deleteMany({ where: { createdById: userId } }),
    db.item.deleteMany({ where: { createdById: userId } }),
    db.user.delete({ where: { id: userId } }),
  ]);
  userId = undefined;
});

afterAll(() => db.$disconnect());

it("reactivates the type while preserving units and previous decisions", async () => {
  const before = await db.item.findUniqueOrThrow({ where: { id: itemId } });
  const units = await db.itemUnit.findMany({
    where: { itemId }, orderBy: { id: "asc" },
  });
  const decision = await db.itemDeactivationRequest.findUniqueOrThrow({
    where: { id: deactivationId },
  });
  const body = await input();

  const response = await post(body);
  expect(response.status).toBe(201);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const saved = await response.json();
  const after = await db.item.findUniqueOrThrow({ where: { id: itemId } });

  expect(saved).toMatchObject({
    replayed: false,
    reactivation: {
      id: body.requestId,
      itemId,
      reason: body.reason,
      isActive: true,
      itemUpdatedAt: after.updatedAt.toISOString(),
      recordedBy: { id: actor.id },
    },
  });
  expect(after).toMatchObject({
    isActive: true,
    name: before.name,
    normalizedName: before.normalizedName,
    description: before.description,
    createdById: before.createdById,
    createdAt: before.createdAt,
    updatedById: actor.id,
  });
  expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  expect(await db.itemUnit.findMany({
    where: { itemId }, orderBy: { id: "asc" },
  })).toEqual(units);
  expect(await db.itemDeactivationRequest.findUniqueOrThrow({
    where: { id: deactivationId },
  })).toEqual(decision);

  const event = await db.auditEvent.findUniqueOrThrow({
    where: { id: body.requestId },
  });
  expect(event).toMatchObject({
    action,
    entityType: "ITEM",
    entityId: itemId,
    oldValues: { isActive: false },
    newValues: { isActive: true },
  });

  const historyResponse = await get();
  expect(historyResponse.status).toBe(200);
  const history = await historyResponse.json();
  expect(history.item).toMatchObject({ id: itemId, isActive: true });
  expect(history.reactivations).toEqual([saved.reactivation]);
  expect(JSON.stringify(history)).not.toContain("requestHash");
});

it.each(["HK_STAFF", "MANAGEMENT", "SYSTEM_ADMIN"] as const)(
  "denies reactivation by %s",
  async role => {
    const body = await input();
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await post(body)).status).toBe(403);
    expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
    expect(await db.item.findUniqueOrThrow({ where: { id: itemId } }))
      .toMatchObject({ isActive: false });
  },
);

it.each(["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const)(
  "allows %s to read an empty reactivation history",
  async role => {
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      item: { id: itemId, isActive: false },
      reactivations: [],
      pagination: { total: 0, hasNextPage: false },
    });
  },
);

it("requires authentication and denies IT-only history access", async () => {
  const body = await input();
  mockUser.mockResolvedValue(null);
  expect((await post(body)).status).toBe(401);
  expect((await get()).status).toBe(401);
  mockUser.mockResolvedValue({ ...actor, roles: ["SYSTEM_ADMIN"] });
  expect((await get()).status).toBe(403);
});

it("replays an old result without undoing subsequent deactivation", async () => {
  const body = await input();
  const first = await post(body);
  expect(first.status).toBe(201);
  const saved = await first.json();

  await deactivate();
  const inactive = await db.item.findUniqueOrThrow({ where: { id: itemId } });
  expect(inactive.isActive).toBe(false);

  const retry = await post(body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({
    reactivation: saved.reactivation,
    replayed: true,
  });
  expect(await db.item.findUniqueOrThrow({ where: { id: itemId } }))
    .toEqual(inactive);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(1);

  const conflict = await post({ ...body, reason: "Different reason" });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
});

it("does not allow an earlier approved deactivation decision to deactivate again", async () => {
  expect((await post(await input())).status).toBe(201);
  await expect(decideItemDeactivation(
    deactivationId, { decision: "APPROVE" }, actor.id,
  )).rejects.toMatchObject({ code: "REQUEST_NOT_PENDING" });

  expect(await db.item.findUniqueOrThrow({ where: { id: itemId } }))
    .toMatchObject({ isActive: true });
});

it("rejects stale versions and a new request for an already active type", async () => {
  const body = await input();
  const stale = await post({
    ...body, expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
  });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: "STALE_ITEM" });

  expect((await post(body)).status).toBe(201);
  const active = await post(await input());
  expect(active.status).toBe(409);
  expect(await active.json()).toMatchObject({ error: "ITEM_ALREADY_ACTIVE" });
});

it.each([true, false])(
  "serializes concurrent requests with identical IDs: %s",
  async sameRequest => {
    const body = await input();
    const responses = await Promise.all([
      post(body),
      post({ ...body, requestId: sameRequest ? body.requestId : randomUUID() }),
    ]);
    expect(responses.map(response => response.status).sort())
      .toEqual(sameRequest ? [200, 201] : [201, 409]);
    expect(await db.auditEvent.count({
      where: { action, entityType: "ITEM", entityId: itemId },
    })).toBe(1);
  },
);

it("paginates only this item's reactivations across repeated cycles", async () => {
  const firstBody = await input();
  expect((await post(firstBody)).status).toBe(201);
  await deactivate();
  const secondBody = await input();
  expect((await post(secondBody)).status).toBe(201);

  await db.auditEvent.create({
    data: {
      actorId: actor.id,
      action,
      entityType: "ITEM",
      entityId: randomUUID(),
      newValues: {
        isActive: true,
        itemUpdatedAt: new Date().toISOString(),
        requestHash: "private-fixture-hash",
      },
    },
  });

  const firstResponse = await get("pageSize=1");
  const secondResponse = await get("pageSize=1&page=2");
  expect(firstResponse.status).toBe(200);
  expect(secondResponse.status).toBe(200);
  const first = await firstResponse.json();
  const second = await secondResponse.json();

  expect(first.pagination).toMatchObject({
    total: 2, totalPages: 2, hasNextPage: true,
  });
  expect(second.pagination.hasNextPage).toBe(false);
  expect([
    first.reactivations[0].id,
    second.reactivations[0].id,
  ].sort()).toEqual([firstBody.requestId, secondBody.requestId].sort());
  expect(JSON.stringify(first)).not.toContain("requestHash");
  expect(JSON.stringify(second)).not.toContain("requestHash");
});

it("rolls back activation and item version when audit persistence fails", async () => {
  const body = await input();
  const before = await db.item.findUniqueOrThrow({ where: { id: itemId } });
  const failure = new Error("Item reactivation audit failed");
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
  expect(await db.item.findUniqueOrThrow({ where: { id: itemId } })).toEqual(before);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([
  { reason: "   " },
  { reason: "x".repeat(1001) },
  { requestId: "invalid" },
  { expectedUpdatedAt: "invalid" },
  { isActive: true },
])("rejects invalid mutation input %j", async override => {
  const body = { ...await input(), ...override };
  const response = await post(body);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "INVALID_INPUT" });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([
  "page=0",
  "pageSize=51",
  "page=1&page=2",
  "status=ALL",
])("rejects invalid history query %s", async query => {
  expect((await get(query)).status).toBe(400);
});

it("handles invalid and nonexistent item IDs", async () => {
  const body = await input();
  expect((await post(body, "invalid")).status).toBe(400);
  expect((await get("", "invalid")).status).toBe(400);
  expect((await post(body, randomUUID())).status).toBe(404);
  expect((await get("", randomUUID())).status).toBe(404);
});

it("enforces origin, JSON media type and body-size limits", async () => {
  const body = await input();
  expect((await post(body, itemId, {
    Origin: "https://invalid.example",
  })).status).toBe(403);
  expect((await post(body, itemId, {
    "Content-Type": "text/plain",
  })).status).toBe(415);
  expect((await post({
    ...body, reason: "x".repeat(256 * 1024),
  })).status).toBe(413);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

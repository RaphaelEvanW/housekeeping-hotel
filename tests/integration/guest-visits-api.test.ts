import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as LIST_GUEST_VISITS, POST } from "../../src/app/api/guest-visits/route";
import { GET, PATCH } from "../../src/app/api/guest-visits/[visitId]/route";
import { POST as CHECKOUT } from "../../src/app/api/guest-visits/[visitId]/checkout/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));
const activeUser = vi.mocked(getActiveUser);
type Actor = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;
let actor: Actor;
let input: { requestId: string; roomNumber: string };

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request("http://localhost/api/guest-visits", {
      method: "POST",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}
function get(id: string) {
  return GET(new Request(`http://localhost/api/guest-visits/${id}`), {
    params: Promise.resolve({ visitId: id }),
  });
}
function checkout(id: string, body: unknown = {}, headers: Record<string, string> = {}) {
  return CHECKOUT(
    new Request(`http://localhost/api/guest-visits/${id}/checkout`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ visitId: id }) },
  );
}
function patchVisit(
  id: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return PATCH(
    new Request(`http://localhost/api/guest-visits/${id}`, {
      method: "PATCH",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ visitId: id }) },
  );
}
function listVisits(query: Record<string, string> = {}) {
  return LIST_GUEST_VISITS(new Request(
    `http://localhost/api/guest-visits?${new URLSearchParams(query)}`,
  ));
}
async function counts(visits: number) {
  expect(await db.guestVisit.count({ where: { createdById: actor.id } })).toBe(
    visits,
  );
  expect(
    await db.auditEvent.count({
      where: { actorId: actor.id, action: "GUEST_VISIT_REGISTERED" },
    }),
  ).toBe(visits);
}

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  activeUser.mockReset();
  const user = await db.user.create({
    data: {
      name: "Guest registration test",
      email: `${randomUUID()}@example.test`,
    },
  });
  actor = { id: user.id, name: user.name, isActive: true, roles: ["HK_STAFF"] };
  activeUser.mockResolvedValue(actor);
  input = { requestId: randomUUID(), roomNumber: `A-${randomUUID().slice(0, 8)}` };
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await db.$transaction([
    db.auditEvent.deleteMany({ where: { actorId: actor.id } }),
    db.guestVisit.deleteMany({ where: { createdById: actor.id } }),
    db.user.delete({ where: { id: actor.id } }),
  ]);
});
afterAll(() => db.$disconnect());

it.each(["HK_STAFF", "HK_SUPERVISOR"] as const)(
  "registers a visit with the room number only and audit as %s",
  async (role) => {
    activeUser.mockResolvedValue({ ...actor, roles: [role] });
    const response = await post(input);
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      visit: {
        id: input.requestId,
        roomNumber: input.roomNumber,
        primaryGuestName: null,
        bookingNumber: null,
        checkInDate: null,
        plannedCheckoutDate: null,
        status: "STAYING",
        isDuplicate: false,
      },
      replayed: false,
    });
    const body = await (await get(input.requestId)).json();
    expect(body.visit).toMatchObject({ roomNumber: input.roomNumber, checkedOutAt: null });
    expect(body.visit).not.toHaveProperty("registrationRequestHash");
    expect(await db.auditEvent.findFirstOrThrow({
      where: { entityId: input.requestId, action: "GUEST_VISIT_REGISTERED" },
    })).toMatchObject({ actorId: actor.id, newValues: { roomNumber: input.roomNumber, status: "STAYING" } });
    await counts(1);
  },
);

it("replays the same request once and rejects a changed payload or another actor", async () => {
  expect((await post(input)).status).toBe(201);
  const replay = await post(input);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toMatchObject({ visit: { id: input.requestId }, replayed: true });
  await counts(1);

  const changed = await post({ ...input, roomNumber: `${input.roomNumber}-X` });
  expect(changed.status).toBe(409);
  expect(await changed.json()).toMatchObject({ error: "REQUEST_CONFLICT" });

  const other = await db.user.create({ data: { name: "Other actor", email: `${randomUUID()}@example.test` } });
  try {
    activeUser.mockResolvedValue({ ...actor, id: other.id });
    expect((await post(input)).status).toBe(409);
  } finally {
    activeUser.mockResolvedValue(actor);
    await db.user.delete({ where: { id: other.id } });
  }
  await counts(1);
});

it("rejects a second STAYING visit in the same room (case-insensitive) and points to the active one", async () => {
  expect((await post(input)).status).toBe(201);
  for (const room of [input.roomNumber, input.roomNumber.toLowerCase(), input.roomNumber.toUpperCase()]) {
    const response = await post({ requestId: randomUUID(), roomNumber: room });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: "POSSIBLE_DUPLICATE", matchingVisitId: input.requestId });
  }
  expect((await post({ requestId: randomUUID(), roomNumber: `${input.roomNumber}-2` })).status).toBe(201);
  await counts(2);
});

it("allows the same room again after the previous visit checked out", async () => {
  expect((await post(input)).status).toBe(201);
  expect((await checkout(input.requestId)).status).toBe(200);
  const next = { requestId: randomUUID(), roomNumber: input.roomNumber };
  expect((await post(next)).status).toBe(201);
  await counts(2);
});

it("allows only one simultaneous first registration for the same room", async () => {
  const responses = await Promise.all([
    post(input),
    post({ requestId: randomUUID(), roomNumber: input.roomNumber.toLowerCase() }),
  ]);
  expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
  await counts(1);
});


it.each(["MANAGEMENT", "SYSTEM_ADMIN"] as const)(
  "denies registration to %s",
  async (role) => {
    activeUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await post(input)).status).toBe(403);
    await counts(0);
  },
);

it("enforces read access, authentication, origin, body limits and validation", async () => {
  activeUser.mockResolvedValue(null);
  expect((await post(input)).status).toBe(401);
  expect((await get(input.requestId)).status).toBe(401);
  activeUser.mockResolvedValue(actor);
  expect((await post(input, { Origin: "https://untrusted.test" })).status).toBe(
    403,
  );
  expect((await post(input, { "Content-Type": "text/plain" })).status).toBe(
    415,
  );
  expect((await post({ ...input, extra: "x".repeat(256 * 1024) })).status).toBe(
    413,
  );
  expect((await post({ ...input, roomNumber: " " })).status).toBe(400);
  expect((await post({ ...input, primaryGuestName: "Nama lama" })).status).toBe(400);
  expect((await post({ requestId: input.requestId })).status).toBe(400);
  expect((await post({ ...input, isDuplicate: true })).status).toBe(400);
  expect(
    (
      await POST(
        new Request("http://localhost/api/guest-visits", {
          method: "POST",
          headers: {
            Origin: "http://localhost:3000",
            "Content-Type": "application/json",
          },
          body: "{",
        }),
      )
    ).status,
  ).toBe(400);
  expect((await get("invalid")).status).toBe(400);
  expect((await get(randomUUID())).status).toBe(404);
  await counts(0);
  expect((await post(input)).status).toBe(201);
  activeUser.mockResolvedValue({ ...actor, roles: ["MANAGEMENT"] });
  expect((await get(input.requestId)).status).toBe(200);
  activeUser.mockResolvedValue({ ...actor, roles: ["SYSTEM_ADMIN"] });
  expect((await get(input.requestId)).status).toBe(403);
});

it("rolls back a registration if its audit fails", async () => {
  const failure = new Error("Audit unavailable");
  const originalTransaction = db.$transaction.bind(db);
  vi.spyOn(db, "$transaction").mockImplementationOnce((callback, options) =>
    originalTransaction(async (tx) => {
      const failingTransaction = new Proxy(tx, {
        get(target, key) {
          if (key === "auditEvent") {
            return new Proxy(target.auditEvent, {
              get(delegate, action) {
                if (action === "create")
                  return async () => {
                    throw failure;
                  };
                return Reflect.get(delegate, action);
              },
            });
          }
          return Reflect.get(target, key);
        },
      });
      return callback(failingTransaction);
    }, options),
  );
  await expect(post(input)).rejects.toBe(failure);
  await counts(0);
});


it("lists real visits with stay filters, room search and stable pagination", async () => {
  const token = input.requestId.slice(0, 8);
  const ids: string[] = [];
  for (let index = 0; index < 3; index++) {
    const id = randomUUID();
    ids.push(id);
    expect((await post({ requestId: id, roomNumber: `R-${token}-${index}` })).status).toBe(201);
  }
  expect((await checkout(ids[2])).status).toBe(200);

  const all = await (await listVisits({ q: token.toUpperCase(), status: "ALL" })).json();
  expect(all.pagination.total).toBe(3);
  expect(new Set(all.visits.map((visit: { id: string }) => visit.id))).toEqual(new Set(ids));
  const staying = await (await listVisits({ q: token, status: "STAYING" })).json();
  expect(staying.visits.map((visit: { id: string }) => visit.id).sort()).toEqual([ids[0], ids[1]].sort());
  const out = await (await listVisits({ q: token, status: "CHECKED_OUT" })).json();
  expect(out.visits.map((visit: { id: string }) => visit.id)).toEqual([ids[2]]);

  const first = await (await listVisits({ q: token, status: "ALL", pageSize: "2", page: "1" })).json();
  const second = await (await listVisits({ q: token, status: "ALL", pageSize: "2", page: "2" })).json();
  expect(first.pagination).toMatchObject({ total: 3, totalPages: 2, hasNextPage: true });
  expect([...first.visits, ...second.visits].map((visit: { id: string }) => visit.id).sort()).toEqual([...ids].sort());
  expect(first.visits.every((visit: { primaryGuestName: unknown }) => visit.primaryGuestName === null)).toBe(true);
});

it("still finds older visits by guest name and escapes wildcard search characters", async () => {
  const token = input.requestId.slice(0, 8);
  const legacy = await db.guestVisit.create({
    data: {
      primaryGuestName: `Legacy ${token}`, normalizedPrimaryGuestName: `legacy ${token}`,
      roomNumber: `L-${token}`, checkInDate: new Date("2026-10-26T00:00:00.000Z"),
      plannedCheckoutDate: new Date("2026-10-28T00:00:00.000Z"), createdById: actor.id, updatedById: actor.id,
    },
  });
  const byName = await (await listVisits({ q: `legacy ${token}`, status: "ALL" })).json();
  expect(byName.visits.map((visit: { id: string }) => visit.id)).toEqual([legacy.id]);

  const literalId = randomUUID();
  expect((await post({ requestId: literalId, roomNumber: `W-${token}%_` })).status).toBe(201);
  expect((await post({ requestId: randomUUID(), roomNumber: `W-${token}XY` })).status).toBe(201);
  const result = await (await listVisits({ q: `W-${token}%_`, status: "ALL" })).json();
  expect(result.visits.map((visit: { id: string }) => visit.id)).toEqual([literalId]);
});


it("validates list parameters and enforces read permissions", async () => {
  for (const role of ["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const) {
    activeUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await listVisits({ q: input.requestId })).status).toBe(200);
  }
  activeUser.mockResolvedValue(actor);
  const invalidQueries: Record<string, string>[] = [
    { page: "0" }, { page: "1.5" }, { pageSize: "51" },
    { status: "INVALID" }, { q: "x".repeat(201) },
  ];
  for (const query of invalidQueries) {
    const response = await listVisits(query);
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
  const empty = await (await listVisits({ q: `absent-${input.requestId}` })).json();
  expect(empty).toMatchObject({ visits: [], pagination: { total: 0, totalPages: 0, hasNextPage: false } });
  activeUser.mockResolvedValue({ ...actor, roles: ["SYSTEM_ADMIN"] });
  expect((await listVisits()).status).toBe(403);
  activeUser.mockResolvedValue(null);
  expect((await listVisits()).status).toBe(401);
});

it.each(["HK_STAFF", "HK_SUPERVISOR"] as const)(
  "checks out a visit with server timestamp and one audit as %s",
  async (role) => {
    activeUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await post(input)).status).toBe(201);
    const before = Date.now();
    const response = await checkout(input.requestId);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const result = await response.json();
    expect(result).toMatchObject({
      visit: { id: input.requestId, status: "CHECKED_OUT" },
      outstandingLines: 0,
      alreadyCheckedOut: false,
    });
    const timestamp = Date.parse(result.visit.checkedOutAt);
    expect(timestamp).toBeGreaterThanOrEqual(before);
    expect(timestamp).toBeLessThanOrEqual(Date.now());
    expect(result.visit).not.toHaveProperty("registrationRequestHash");

    const retry = await checkout(input.requestId);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({
      visit: { checkedOutAt: result.visit.checkedOutAt },
      alreadyCheckedOut: true,
    });
    expect(await db.auditEvent.count({
      where: { entityId: input.requestId, action: "GUEST_VISIT_CHECKED_OUT" },
    })).toBe(1);
    expect(await db.auditEvent.findFirstOrThrow({
      where: { entityId: input.requestId, action: "GUEST_VISIT_CHECKED_OUT" },
    })).toMatchObject({
      actorId: actor.id,
      oldValues: { status: "STAYING", checkedOutAt: null },
      newValues: { status: "CHECKED_OUT", outstandingLines: 0 },
    });
    expect(await (await get(input.requestId)).json()).toMatchObject({ visit: { status: "CHECKED_OUT" } });
    expect(await (await post(input)).json()).toMatchObject({ visit: { status: "CHECKED_OUT" }, replayed: true });
  },
);

it("serializes concurrent checkout retries without duplicate audit or timestamp", async () => {
  expect((await post(input)).status).toBe(201);
  const responses = await Promise.all([checkout(input.requestId), checkout(input.requestId)]);
  expect(responses.map((response) => response.status)).toEqual([200, 200]);
  const results = await Promise.all(responses.map((response) => response.json()));
  expect(results.map((result) => result.alreadyCheckedOut).sort()).toEqual([false, true]);
  expect(results[0].visit.checkedOutAt).toBe(results[1].visit.checkedOutAt);
  expect(await db.auditEvent.count({
    where: { entityId: input.requestId, action: "GUEST_VISIT_CHECKED_OUT" },
  })).toBe(1);
});

it("rejects unauthorized checkout, invalid input, untrusted origins and oversized bodies", async () => {
  expect((await post(input)).status).toBe(201);
  for (const role of ["MANAGEMENT", "SYSTEM_ADMIN"] as const) {
    activeUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await checkout(input.requestId)).status).toBe(403);
  }
  activeUser.mockResolvedValue(null);
  expect((await checkout(input.requestId)).status).toBe(401);
  activeUser.mockResolvedValue(actor);
  expect((await checkout("invalid")).status).toBe(400);
  expect((await checkout(randomUUID())).status).toBe(404);
  expect((await checkout(input.requestId, { acknowledgeOutstanding: "true" })).status).toBe(400);
  expect((await checkout(input.requestId, { checkedOutAt: new Date().toISOString() })).status).toBe(400);
  expect((await checkout(input.requestId, {}, { Origin: "https://untrusted.test" })).status).toBe(403);
  expect((await checkout(input.requestId, {}, { "Content-Type": "text/plain" })).status).toBe(415);
  expect((await checkout(input.requestId, { extra: "x".repeat(256 * 1024) })).status).toBe(413);
  expect(await db.guestVisit.findUniqueOrThrow({ where: { id: input.requestId } })).toMatchObject({
    status: "STAYING", checkedOutAt: null,
  });
});

it("rolls checkout back when its audit cannot be saved", async () => {
  expect((await post(input)).status).toBe(201);
  const failure = new Error("Audit unavailable");
  const originalTransaction = db.$transaction.bind(db);
  vi.spyOn(db, "$transaction").mockImplementationOnce((callback, options) =>
    originalTransaction(async (tx) => {
      const failingTransaction = new Proxy(tx, {
        get(target, key) {
          if (key === "auditEvent") {
            return new Proxy(target.auditEvent, {
              get(delegate, action) {
                if (action === "create") return async () => { throw failure; };
                return Reflect.get(delegate, action);
              },
            });
          }
          return Reflect.get(target, key);
        },
      });
      return callback(failingTransaction);
    }, options),
  );
  await expect(checkout(input.requestId)).rejects.toBe(failure);
  expect(await db.guestVisit.findUniqueOrThrow({ where: { id: input.requestId } })).toMatchObject({
    status: "STAYING", checkedOutAt: null,
  });
  expect(await db.auditEvent.count({
    where: { entityId: input.requestId, action: "GUEST_VISIT_CHECKED_OUT" },
  })).toBe(0);
});


it("corrects the room with reason and audit, keeping registration replay intact", async () => {
  expect((await post(input)).status).toBe(201);
  const before = await db.guestVisit.findUniqueOrThrow({ where: { id: input.requestId } });
  const newRoom = `${input.roomNumber}-B`;
  const response = await patchVisit(input.requestId, {
    expectedUpdatedAt: before.updatedAt.toISOString(),
    roomNumber: newRoom,
    reason: "Dikonfirmasi ulang dengan kartu registrasi.",
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ visit: { roomNumber: newRoom, primaryGuestName: null }, unchanged: false });
  expect((await post(input)).status).toBe(200);
  expect(await db.auditEvent.findFirstOrThrow({ where: { entityId: input.requestId, action: "GUEST_VISIT_UPDATED" } })).toMatchObject({
    actorId: actor.id,
    reason: "Dikonfirmasi ulang dengan kartu registrasi.",
    oldValues: { primaryGuestName: null, roomNumber: input.roomNumber },
    newValues: { primaryGuestName: null, roomNumber: newRoom },
  });
});

it("rejects a room correction into an occupied room and a stale edit", async () => {
  expect((await post(input)).status).toBe(201);
  const other = { requestId: randomUUID(), roomNumber: `${input.roomNumber}-O` };
  expect((await post(other)).status).toBe(201);
  const before = await db.guestVisit.findUniqueOrThrow({ where: { id: input.requestId } });
  const body = { expectedUpdatedAt: before.updatedAt.toISOString(), roomNumber: other.roomNumber.toLowerCase(), reason: "Koreksi kamar berdasarkan konfirmasi tamu." };
  const duplicate = await patchVisit(input.requestId, body);
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toMatchObject({ error: "POSSIBLE_DUPLICATE", matchingVisitId: other.requestId });
  expect((await patchVisit(input.requestId, { ...body, acknowledgeDuplicate: true })).status).toBe(400);
  expect(await db.auditEvent.count({ where: { entityId: input.requestId, action: "GUEST_VISIT_UPDATED" } })).toBe(0);

  const stale = await patchVisit(input.requestId, { ...body, roomNumber: `${input.roomNumber}-S`, expectedUpdatedAt: new Date(before.updatedAt.getTime() - 1000).toISOString() });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: "VISIT_CHANGED" });
});

it("allows moving into a room whose previous visit already checked out", async () => {
  expect((await post(input)).status).toBe(201);
  const previous = { requestId: randomUUID(), roomNumber: `${input.roomNumber}-P` };
  expect((await post(previous)).status).toBe(201);
  expect((await checkout(previous.requestId)).status).toBe(200);
  const current = await db.guestVisit.findUniqueOrThrow({ where: { id: input.requestId } });
  expect((await patchVisit(input.requestId, { expectedUpdatedAt: current.updatedAt.toISOString(), roomNumber: previous.roomNumber.toLowerCase(), reason: "Pindah ke kamar yang sudah kosong." })).status).toBe(200);
});

it("serializes a room correction against a simultaneous registration for the same room", async () => {
  expect((await post(input)).status).toBe(201);
  const current = await db.guestVisit.findUniqueOrThrow({ where: { id: input.requestId } });
  const target = `${input.roomNumber}-T`;
  const second = { requestId: randomUUID(), roomNumber: target.toLowerCase() };
  const responses = await Promise.all([
    patchVisit(input.requestId, { expectedUpdatedAt: current.updatedAt.toISOString(), roomNumber: target, reason: "Pindah kamar." }),
    post(second),
  ]);
  expect(responses.filter((response) => response.ok)).toHaveLength(1);
  const conflict = responses.find((response) => response.status === 409);
  if (!conflict) throw new Error("Expected one room conflict response");
  expect(await conflict.json()).toMatchObject({ error: "POSSIBLE_DUPLICATE" });
  expect(await db.guestVisit.count({ where: { createdById: actor.id, roomNumber: { equals: target, mode: "insensitive" }, status: "STAYING" } })).toBe(1);
});

it("allows only one of two concurrent room transfers into the same room", async () => {
  expect((await post(input)).status).toBe(201);
  const second = { requestId: randomUUID(), roomNumber: `${input.roomNumber}-2` };
  expect((await post(second)).status).toBe(201);
  const visits = await db.guestVisit.findMany({ where: { id: { in: [input.requestId, second.requestId] } }, select: { id: true, updatedAt: true } });
  const target = `${input.roomNumber}-3`;
  const responses = await Promise.all(visits.map((visit) => patchVisit(visit.id, { expectedUpdatedAt: visit.updatedAt.toISOString(), roomNumber: target, reason: "Pindah kamar." })));
  expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  expect(await db.guestVisit.count({ where: { createdById: actor.id, roomNumber: target } })).toBe(1);
  expect(await db.auditEvent.count({ where: { actorId: actor.id, action: "GUEST_VISIT_UPDATED" } })).toBe(1);
});


it("rejects unauthorized and malformed guest visit corrections", async () => {
  expect((await post(input)).status).toBe(201);
  for (const role of ["MANAGEMENT", "SYSTEM_ADMIN"] as const) {
    activeUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await patchVisit(input.requestId, {})).status).toBe(403);
  }
  activeUser.mockResolvedValue(actor);
  const validCorrection = {
    expectedUpdatedAt: new Date().toISOString(),
    roomNumber: "A-102",
    reason: "Koreksi kamar.",
  };
  expect((await patchVisit("invalid", validCorrection)).status).toBe(400);
  expect((await patchVisit(randomUUID(), validCorrection)).status).toBe(404);
  expect((await patchVisit(input.requestId, { roomNumber: "A-102" })).status).toBe(400);
  expect((await patchVisit(input.requestId, { roomNumber: "A-102" }, { Origin: "https://untrusted.test" })).status).toBe(403);
  expect((await patchVisit(input.requestId, { roomNumber: "A-102" }, { "Content-Type": "text/plain" })).status).toBe(415);
  expect((await patchVisit(input.requestId, { payload: "x".repeat(256 * 1024) })).status).toBe(413);
});

import { randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  GET as LIST,
  POST as CREATE,
} from "../../src/app/api/administration/users/route";
import {
  GET as DETAIL,
  PATCH,
} from "../../src/app/api/administration/users/[userId]/route";
import {
  POST as RESET_PASSWORD,
} from "../../src/app/api/administration/users/[userId]/password-reset/route";
import { auth } from "../../src/server/auth";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { seedReferenceData } from "../../prisma/seed-reference";

vi.mock("../../src/server/get-active-user", () => ({
  getActiveUser: vi.fn(),
}));

type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;

const mockUser = vi.mocked(getActiveUser);
let actor: ActiveUser;
let targetId: string;
let domain: string;
let roleIds: Map<string, string>;

function createInput() {
  return {
    requestId: randomUUID(),
    name: "Created account",
    email: `created@${domain}`,
    password: randomUUID(),
    operationalRoles: ["HK_STAFF"],
    reason: "Pembuatan akun operasional.",
  };
}

function create(body: unknown) {
  return CREATE(new Request("http://localhost:3000/api/administration/users", {
    method: "POST",
    headers: {
      Origin: "http://localhost:3000",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  }));
}

function patch(body: unknown, userId = targetId) {
  return PATCH(new Request(
    `http://localhost:3000/api/administration/users/${userId}`,
    {
      method: "PATCH",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  ), { params: Promise.resolve({ userId }) });
}

function detail(userId = targetId, query = "") {
  return DETAIL(
    new Request(`http://localhost:3000/api/administration/users/${userId}?${query}`),
    { params: Promise.resolve({ userId }) },
  );
}

function list(query = "") {
  return LIST(new Request(`http://localhost:3000/api/administration/users?${query}`));
}

async function updateInput(
  changes: Record<string, unknown>,
  userId = targetId,
) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  return {
    requestId: randomUUID(),
    expectedUpdatedAt: user.updatedAt.toISOString(),
    reason: "Perubahan akses operasional.",
    ...changes,
  };
}

function resetPassword(body: unknown, userId = targetId) {
  return RESET_PASSWORD(new Request(
    `http://localhost:3000/api/administration/users/${userId}/password-reset`,
    {
      method: "POST",
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  ), { params: Promise.resolve({ userId }) });
}

async function passwordResetInput(userId = targetId) {
  return {
    ...await updateInput({}, userId),
    newPassword: randomUUID(),
  };
}

async function prepareCredential(userId = targetId) {
  const plainPassword = randomUUID();
  const account = await db.account.create({
    data: {
      userId,
      accountId: userId,
      providerId: "credential",
      password: await hashPassword(plainPassword),
    },
  });
  return { ...account, plainPassword };
}

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "account-administration-test-secret-32-characters");
  mockUser.mockReset();
  domain = `${randomUUID()}.example.test`;

  await db.$transaction(tx => seedReferenceData(tx));
  const roles = await db.role.findMany({ select: { id: true, code: true } });
  roleIds = new Map(roles.map(role => [role.code, role.id]));

  const admin = await db.user.create({
    data: {
      name: "Administration test IT",
      email: `it@${domain}`,
      roles: { create: { roleId: roleIds.get("SYSTEM_ADMIN")! } },
    },
  });
  actor = {
    id: admin.id,
    name: admin.name,
    isActive: true,
    roles: ["SYSTEM_ADMIN"],
  };
  mockUser.mockResolvedValue(actor);

  const target = await db.user.create({
    data: {
      id: `opaque-account-${randomUUID()}`,
      name: "Administration test target",
      email: `target@${domain}`,
      roles: { create: { roleId: roleIds.get("HK_STAFF")! } },
    },
  });
  targetId = target.id;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();

  const users = await db.user.findMany({
    where: { email: { endsWith: `@${domain}` } },
    select: { id: true },
  });
  const ids = users.map(user => user.id);
  await db.$transaction([
    db.auditEvent.deleteMany({ where: { actorId: { in: ids } } }),
    db.user.deleteMany({ where: { id: { in: ids } } }),
  ]);
});

afterAll(() => db.$disconnect());

it("provisions a usable credential without exposing password or its hash", async () => {
  const body = createInput();
  body.name = "  Created   account  ";
  body.email = body.email.toUpperCase();
  const response = await create(body);
  expect(response.status).toBe(201);
  const result = await response.json();
  const userId = result.change.userId as string;

  const account = await db.account.findFirstOrThrow({
    where: { userId, providerId: "credential" },
  });
  expect(account.password).not.toBe(body.password);
  expect(await verifyPassword({
    hash: account.password!,
    password: body.password,
  })).toBe(true);

  const login = await auth.api.signInEmail({
    body: { email: body.email.toLowerCase(), password: body.password },
    asResponse: true,
  });
  expect(login.status).toBe(200);

  const detailResponse = await detail(userId);
  expect(detailResponse.status).toBe(200);
  const saved = await detailResponse.json();
  expect(saved.user).toMatchObject({
    id: userId,
    name: "Created account",
    email: body.email.toLowerCase(),
    isActive: true,
    roles: ["HK_STAFF"],
  });
  expect(saved.events).toMatchObject([{
    id: body.requestId,
    action: "ACCOUNT_CREATED",
    after: { isActive: true, roles: ["HK_STAFF"] },
  }]);
  expect(JSON.stringify(result)).not.toContain(body.password);
  expect(JSON.stringify(saved)).not.toContain(account.password!);
  expect(JSON.stringify(saved)).not.toContain("requestHash");
  const audit = await db.auditEvent.findUniqueOrThrow({
    where: { id: body.requestId },
  });
  expect(JSON.stringify(audit)).not.toContain(body.password);
  expect(JSON.stringify(audit)).not.toContain(account.password!);
});

it("replays provisioning and rejects a changed password under the same request", async () => {
  const body = createInput();
  const first = await create(body);
  expect(first.status).toBe(201);
  const saved = await first.json();
  const retry = await create(body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({ change: saved.change, replayed: true });

  const conflict = await create({ ...body, password: randomUUID() });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
  expect(await db.user.count({ where: { email: body.email } })).toBe(1);

  const duplicate = await create({ ...body, requestId: randomUUID() });
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toMatchObject({ error: "EMAIL_EXISTS" });
});

it("changes HK roles, preserves IT membership and revokes sessions", async () => {
  await db.userRole.create({
    data: { userId: targetId, roleId: roleIds.get("SYSTEM_ADMIN")! },
  });
  await db.session.create({
    data: {
      userId: targetId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
    },
  });

  const body = await updateInput({ operationalRoles: ["HK_SUPERVISOR"] });
  const response = await patch(body);
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({
    change: {
      userId: targetId,
      before: { roles: ["HK_STAFF", "SYSTEM_ADMIN"] },
      after: { roles: ["HK_SUPERVISOR", "SYSTEM_ADMIN"], isActive: true },
    },
  });
  expect(await db.session.count({ where: { userId: targetId } })).toBe(0);
  const saved = await detail().then(result => result.json());
  expect(saved.user.roles).toEqual(["HK_SUPERVISOR", "SYSTEM_ADMIN"]);
});

it("replays access changes without reverting a later activation", async () => {
  const body = await updateInput({ isActive: false });
  const first = await patch(body);
  expect(first.status).toBe(201);
  const saved = await first.json();

  expect((await patch(await updateInput({ isActive: true }))).status).toBe(201);
  const current = await db.user.findUniqueOrThrow({ where: { id: targetId } });
  const retry = await patch(body);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({ change: saved.change, replayed: true });
  expect(await db.user.findUniqueOrThrow({ where: { id: targetId } }))
    .toEqual(current);
  expect(current.isActive).toBe(true);
});

it("allows IT to deactivate Management accounts directly", async () => {
  await db.userRole.create({
    data: { userId: targetId, roleId: roleIds.get("MANAGEMENT")! },
  });
  const response = await patch(await updateInput({ isActive: false }));
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({
    change: {
      userId: targetId,
      after: { isActive: false, roles: ["HK_STAFF", "MANAGEMENT"] },
    },
  });
  expect(await db.user.findUniqueOrThrow({ where: { id: targetId } }))
    .toMatchObject({ isActive: false });
});

it("rejects disabling the last active IT using a controlled global count", async () => {
  const body = await updateInput({ isActive: false }, actor.id);
  const before = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
  const transact = db.$transaction.bind(db);

  vi.spyOn(db, "$transaction").mockImplementationOnce((callback, options) =>
    transact(async tx => callback(new Proxy(tx, {
      get(target, key) {
        if (key === "user") return new Proxy(target.user, {
          get(delegate, operation) {
            if (operation === "count") return async () => 1;
            return Reflect.get(delegate, operation);
          },
        });
        return Reflect.get(target, key);
      },
    })), options),
  );

  const response = await patch(body, actor.id);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "LAST_ACTIVE_IT" });
  expect(await db.user.findUniqueOrThrow({ where: { id: actor.id } }))
    .toEqual(before);
});

it("rechecks IT authority in the mutation transaction", async () => {
  const body = createInput();
  await db.userRole.deleteMany({
    where: { userId: actor.id, roleId: roleIds.get("SYSTEM_ADMIN")! },
  });
  const response = await create(body);
  expect(response.status).toBe(403);
  expect(await db.user.count({ where: { email: body.email } })).toBe(0);
});

it.each(["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const)(
  "denies account administration to %s",
  async role => {
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await list()).status).toBe(403);
    expect((await detail()).status).toBe(403);
    expect((await create(createInput())).status).toBe(403);
    expect((await patch(await updateInput({ isActive: false }))).status).toBe(403);
  },
);

it("requires authentication", async () => {
  mockUser.mockResolvedValue(null);
  expect((await list()).status).toBe(401);
  expect((await detail()).status).toBe(401);
  expect((await create(createInput())).status).toBe(401);
});

it("filters and paginates account records without leaking credentials", async () => {
  const query = `q=${encodeURIComponent(domain)}&pageSize=1`;
  const first = await list(query).then(response => response.json());
  const second = await list(`${query}&page=2`).then(response => response.json());
  expect(first.pagination).toMatchObject({
    total: 2, totalPages: 2, hasNextPage: true,
  });
  expect(second.pagination.hasNextPage).toBe(false);
  expect(first.users[0].id).not.toBe(second.users[0].id);
  expect(JSON.stringify(first)).not.toContain("password");
  expect(JSON.stringify(first)).not.toContain("token");

  const filtered = await list(
    `q=${encodeURIComponent(domain)}&role=SYSTEM_ADMIN`,
  ).then(response => response.json());
  expect(filtered.users).toMatchObject([{ id: actor.id }]);

  expect((await patch(await updateInput({ isActive: false }))).status).toBe(201);
  const inactive = await list(
    `q=${encodeURIComponent(domain)}&status=INACTIVE`,
  ).then(response => response.json());
  expect(inactive.users).toMatchObject([{ id: targetId, isActive: false }]);
});

it.each([true, false])(
  "serializes provisioning with identical request IDs: %s",
  async sameRequest => {
    const body = createInput();
    const responses = await Promise.all([
      create(body),
      create({ ...body, requestId: sameRequest ? body.requestId : randomUUID() }),
    ]);
    expect(responses.map(response => response.status).sort())
      .toEqual(sameRequest ? [200, 201] : [201, 409]);
    expect(await db.user.count({ where: { email: body.email } })).toBe(1);
  },
);

it("rejects a stale account version without changing access", async () => {
  const body = await updateInput({ isActive: false });
  const response = await patch({
    ...body, expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: "STALE_USER" });
  expect(await db.user.findUniqueOrThrow({ where: { id: targetId } }))
    .toMatchObject({ isActive: true });
});

it("rolls back provisioning when audit persistence fails", async () => {
  const body = createInput();
  const failure = new Error("Account audit failed");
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

  await expect(create(body)).rejects.toBe(failure);
  expect(await db.user.count({ where: { email: body.email } })).toBe(0);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it.each([
  { password: "short" },
  { operationalRoles: ["MANAGEMENT"] },
  { operationalRoles: ["SYSTEM_ADMIN"] },
  { reason: "   " },
  { isActive: false },
])("rejects invalid provisioning input %j", async override => {
  expect((await create({ ...createInput(), ...override })).status).toBe(400);
});

it("validates query parameters and unknown account IDs", async () => {
  expect((await list("page=0")).status).toBe(400);
  expect((await list("page=1&page=2")).status).toBe(400);
  expect((await list("unexpected=true")).status).toBe(400);
  expect((await detail("nonexistent-opaque-id")).status).toBe(404);
});

it("creates a Management account directly when IT requests it", async () => {
  const body = { ...createInput(), managementAccess: true };
  const response = await create(body);
  expect(response.status).toBe(201);
  const saved = await response.json();

  const current = await detail(saved.change.userId)
    .then(result => result.json());
  expect(current.user).toMatchObject({
    isActive: true,
    roles: ["HK_STAFF", "MANAGEMENT"],
  });
  expect(current.events).toMatchObject([{
    id: body.requestId,
    action: "ACCOUNT_CREATED",
    after: { roles: ["HK_STAFF", "MANAGEMENT"] },
  }]);
});

it("grants and revokes Management directly while preserving HK and IT assignments", async () => {
  await db.userRole.create({
    data: { userId: targetId, roleId: roleIds.get("SYSTEM_ADMIN")! },
  });
  const protectedAssignments = await db.userRole.findMany({
    where: {
      userId: targetId,
      role: { code: { in: ["HK_STAFF", "SYSTEM_ADMIN"] } },
    },
    orderBy: { roleId: "asc" },
  });

  for (const enabled of [true, false]) {
    await db.session.create({
      data: {
        userId: targetId,
        token: randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    const body = await updateInput({ managementAccess: enabled });
    const response = await patch(body);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      change: {
        userId: targetId,
        reason: body.reason,
        after: {
          roles: enabled
            ? ["HK_STAFF", "MANAGEMENT", "SYSTEM_ADMIN"]
            : ["HK_STAFF", "SYSTEM_ADMIN"],
        },
      },
    });
    expect(await db.session.count({ where: { userId: targetId } })).toBe(0);
    expect(await db.userRole.findMany({
      where: {
        userId: targetId,
        role: { code: { in: ["HK_STAFF", "SYSTEM_ADMIN"] } },
      },
      orderBy: { roleId: "asc" },
    })).toEqual(protectedAssignments);
  }

  const history = await detail().then(result => result.json());
  expect(history.pagination.total).toBe(2);
  expect(JSON.stringify(history)).not.toContain("requestHash");
});

it("allows IT to revoke its own Management role while retaining IT access", async () => {
  await db.userRole.create({
    data: { userId: actor.id, roleId: roleIds.get("MANAGEMENT")! },
  });
  const response = await patch(
    await updateInput({ managementAccess: false }, actor.id),
    actor.id,
  );
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({
    change: {
      userId: actor.id,
      after: { isActive: true, roles: ["SYSTEM_ADMIN"] },
    },
  });

  const current = await detail(actor.id).then(result => result.json());
  expect(current.user.roles).toEqual(["SYSTEM_ADMIN"]);
});

it("replays an earlier grant without undoing a later revocation", async () => {
  const grant = await updateInput({ managementAccess: true });
  const first = await patch(grant);
  expect(first.status).toBe(201);
  const saved = await first.json();

  expect((await patch(
    await updateInput({ managementAccess: false }),
  )).status).toBe(201);
  const beforeRetry = await db.user.findUniqueOrThrow({
    where: { id: targetId },
  });

  const retry = await patch(grant);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({
    change: saved.change,
    replayed: true,
  });
  expect(await db.user.findUniqueOrThrow({ where: { id: targetId } }))
    .toEqual(beforeRetry);
  expect(await db.userRole.count({
    where: { userId: targetId, role: { code: "MANAGEMENT" } },
  })).toBe(0);

  const conflict = await patch({ ...grant, managementAccess: false });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
});

it.each([true, false])(
  "serializes Management grants with identical request IDs: %s",
  async sameRequest => {
    const body = await updateInput({ managementAccess: true });
    const responses = await Promise.all([
      patch(body),
      patch({ ...body, requestId: sameRequest ? body.requestId : randomUUID() }),
    ]);
    expect(responses.map(response => response.status).sort())
      .toEqual(sameRequest ? [200, 201] : [201, 409]);
    expect(await db.userRole.count({
      where: { userId: targetId, role: { code: "MANAGEMENT" } },
    })).toBe(1);
    expect(await db.auditEvent.count({
      where: {
        entityType: "USER",
        entityId: targetId,
        action: "ACCOUNT_ACCESS_CHANGED",
      },
    })).toBe(1);
  },
);

it("rolls back Management membership, account version and session revocation on audit failure", async () => {
  const body = await updateInput({ managementAccess: true });
  const before = await db.user.findUniqueOrThrow({ where: { id: targetId } });
  const memberships = await db.userRole.findMany({
    where: { userId: targetId },
    orderBy: { roleId: "asc" },
  });
  const session = await db.session.create({
    data: {
      userId: targetId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
    },
  });

  const failure = new Error("Management access audit failed");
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

  await expect(patch(body)).rejects.toBe(failure);
  expect(await db.user.findUniqueOrThrow({ where: { id: targetId } }))
    .toEqual(before);
  expect(await db.userRole.findMany({
    where: { userId: targetId },
    orderBy: { roleId: "asc" },
  })).toEqual(memberships);
  expect(await db.session.findUniqueOrThrow({ where: { id: session.id } }))
    .toEqual(session);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects a stale Management change and invalid Management input", async () => {
  const grant = await updateInput({ managementAccess: true });
  expect((await patch(grant)).status).toBe(201);

  const stale = await patch({
    ...await updateInput({ managementAccess: false }),
    expectedUpdatedAt: grant.expectedUpdatedAt,
  });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: "STALE_USER" });
  expect(await db.userRole.count({
    where: { userId: targetId, role: { code: "MANAGEMENT" } },
  })).toBe(1);

  expect((await patch(
    await updateInput({ managementAccess: "yes" }),
  )).status).toBe(400);
  expect((await create({
    ...createInput(), managementAccess: "yes",
  })).status).toBe(400);
});


it("resets a usable password, revokes sessions and records safe history", async () => {
  const credential = await prepareCredential();
  const before = await db.user.findUniqueOrThrow({ where: { id: targetId } });
  const memberships = await db.userRole.findMany({
    where: { userId: targetId },
    orderBy: { roleId: "asc" },
  });

  const login = (password: string) => auth.api.signInEmail({
    body: { email: before.email, password },
    asResponse: true,
  });

  expect((await login(credential.plainPassword)).status).toBe(200);
  expect(await db.session.count({ where: { userId: targetId } })).toBeGreaterThan(0);

  const body = await passwordResetInput();
  const response = await resetPassword(body);
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("no-store");

  const result = await response.json();
  expect(result).toMatchObject({
    replayed: false,
    change: {
      id: body.requestId,
      action: "ACCOUNT_PASSWORD_RESET",
      userId: targetId,
      reason: body.reason,
      before: { isActive: true, roles: ["HK_STAFF"] },
      after: { isActive: true, roles: ["HK_STAFF"] },
    },
  });
  expect(await db.session.count({ where: { userId: targetId } })).toBe(0);

  const after = await db.user.findUniqueOrThrow({ where: { id: targetId } });
  expect(after).toMatchObject({
    name: before.name,
    email: before.email,
    isActive: before.isActive,
  });
  expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  expect(await db.userRole.findMany({
    where: { userId: targetId },
    orderBy: { roleId: "asc" },
  })).toEqual(memberships);

  expect((await login(credential.plainPassword)).status).toBe(401);
  expect((await login(body.newPassword)).status).toBe(200);

  const savedCredential = await db.account.findUniqueOrThrow({
    where: { id: credential.id },
  });
  const audit = await db.auditEvent.findUniqueOrThrow({
    where: { id: body.requestId },
  });
  const history = await detail().then(value => value.json());
  expect(history.events).toContainEqual(expect.objectContaining({
    id: body.requestId,
    action: "ACCOUNT_PASSWORD_RESET",
  }));

  for (const value of [result, history, audit]) {
    const serialized = JSON.stringify(value);
    expect(serialized).not.toContain(body.newPassword);
    expect(serialized).not.toContain(credential.plainPassword);
    expect(serialized).not.toContain(savedCredential.password!);
  }
  expect(JSON.stringify(history)).not.toContain("requestHash");
  expect(JSON.stringify(result)).not.toContain("requestHash");
});

it("replays an old reset without restoring its password or deleting newer sessions", async () => {
  const credential = await prepareCredential();
  const first = await passwordResetInput();
  expect((await resetPassword(first)).status).toBe(201);

  const second = await passwordResetInput();
  expect((await resetPassword(second)).status).toBe(201);

  const session = await db.session.create({
    data: {
      userId: targetId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
    },
  });

  const replay = await resetPassword(first);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toMatchObject({
    replayed: true,
    change: { id: first.requestId },
  });
  expect(await db.session.findUnique({ where: { id: session.id } })).not.toBeNull();

  const current = await db.account.findUniqueOrThrow({
    where: { id: credential.id },
  });
  expect(await verifyPassword({
    hash: current.password!,
    password: second.newPassword,
  })).toBe(true);
  expect(await verifyPassword({
    hash: current.password!,
    password: first.newPassword,
  })).toBe(false);

  const conflict = await resetPassword({ ...first, newPassword: randomUUID() });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: "REQUEST_CONFLICT" });
});

it.each([true, false])("serializes concurrent password resets, same request=%s", async same => {
  await prepareCredential();
  const first = await passwordResetInput();
  const second = same
    ? first
    : { ...first, requestId: randomUUID(), newPassword: randomUUID() };

  const responses = await Promise.all([
    resetPassword(first),
    resetPassword(second),
  ]);
  expect(responses.map(response => response.status).sort())
    .toEqual(same ? [200, 201] : [201, 409]);
  expect(await db.auditEvent.count({
    where: {
      entityType: "USER",
      entityId: targetId,
      action: "ACCOUNT_PASSWORD_RESET",
    },
  })).toBe(1);
});

it.each(["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const)(
  "rejects password reset by %s",
  async role => {
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    expect((await resetPassword(await passwordResetInput())).status).toBe(403);
  },
);

it("requires authentication and rechecks current IT authority in the database", async () => {
  const body = await passwordResetInput();
  mockUser.mockResolvedValue(null);
  expect((await resetPassword(body)).status).toBe(401);

  mockUser.mockResolvedValue(actor);
  await db.userRole.deleteMany({ where: { userId: actor.id } });
  expect((await resetPassword(body)).status).toBe(403);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("allows IT self-reset while preserving IT membership", async () => {
  await prepareCredential(actor.id);
  const memberships = await db.userRole.findMany({
    where: { userId: actor.id },
  });

  const body = await passwordResetInput(actor.id);
  expect((await resetPassword(body, actor.id)).status).toBe(201);
  expect(await db.userRole.findMany({
    where: { userId: actor.id },
  })).toEqual(memberships);
  expect(await db.user.findUniqueOrThrow({ where: { id: actor.id } }))
    .toMatchObject({ isActive: true });
});

it("resets an inactive Management account without activating it or changing roles", async () => {
  await db.user.update({
    where: { id: targetId },
    data: {
      isActive: false,
      roles: { create: { roleId: roleIds.get("MANAGEMENT")! } },
    },
  });
  const credential = await prepareCredential();
  const memberships = await db.userRole.findMany({
    where: { userId: targetId },
    orderBy: { roleId: "asc" },
  });
  const body = await passwordResetInput();

  expect((await resetPassword(body)).status).toBe(201);
  expect(await db.user.findUniqueOrThrow({ where: { id: targetId } }))
    .toMatchObject({ isActive: false });
  expect(await db.userRole.findMany({
    where: { userId: targetId },
    orderBy: { roleId: "asc" },
  })).toEqual(memberships);

  const saved = await db.account.findUniqueOrThrow({
    where: { id: credential.id },
  });
  expect(await verifyPassword({
    hash: saved.password!,
    password: body.newPassword,
  })).toBe(true);
});

it("rejects missing or ambiguous password credentials without recording a reset", async () => {
  const body = await passwordResetInput();
  const missing = await resetPassword(body);
  expect(missing.status).toBe(409);
  expect(await missing.json()).toMatchObject({
    error: "CREDENTIAL_STATE_CONFLICT",
  });

  await prepareCredential();
  await db.account.create({
    data: {
      userId: targetId,
      accountId: randomUUID(),
      providerId: "credential",
      password: await hashPassword(randomUUID()),
    },
  });

  const ambiguous = await resetPassword(body);
  expect(ambiguous.status).toBe(409);
  expect(await ambiguous.json()).toMatchObject({
    error: "CREDENTIAL_STATE_CONFLICT",
  });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects stale, invalid and unknown password-reset targets", async () => {
  const credential = await prepareCredential();
  const body = await passwordResetInput();

  const stale = await resetPassword({
    ...body,
    expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
  });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: "STALE_USER" });

  const invalidInputs: Record<string, unknown>[] = [
    { newPassword: "short" },
    { newPassword: "x".repeat(129) },
    { reason: "   " },
    { isActive: true },
    { expectedUpdatedAt: "invalid" },
    { requestId: "invalid" },
  ];
  for (const override of invalidInputs) {
    expect((await resetPassword({ ...body, ...override })).status).toBe(400);
  }

  expect((await resetPassword(body, "nonexistent-opaque-id")).status).toBe(404);
  expect(await db.account.findUniqueOrThrow({ where: { id: credential.id } }))
    .toMatchObject({ password: credential.password });
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

it("rejects untrusted origins and non-JSON password resets", async () => {
  const body = await passwordResetInput();
  const cases = [
    { origin: "https://untrusted.example", mediaType: "application/json", status: 403 },
    { origin: "http://localhost:3000", mediaType: "text/plain", status: 415 },
  ];

  for (const entry of cases) {
    const response = await RESET_PASSWORD(new Request(
      `http://localhost:3000/api/administration/users/${targetId}/password-reset`,
      {
        method: "POST",
        headers: { Origin: entry.origin, "Content-Type": entry.mediaType },
        body: JSON.stringify(body),
      },
    ), { params: Promise.resolve({ userId: targetId }) });
    expect(response.status).toBe(entry.status);
  }
});

it("rolls back password, version and session revocation when reset audit fails", async () => {
  const credential = await prepareCredential();
  const before = await db.user.findUniqueOrThrow({ where: { id: targetId } });
  const session = await db.session.create({
    data: {
      userId: targetId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  const body = await passwordResetInput();
  const failure = new Error("Password reset audit failed");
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

  await expect(resetPassword(body)).rejects.toBe(failure);
  expect(await db.account.findUniqueOrThrow({ where: { id: credential.id } }))
    .toMatchObject({ password: credential.password });
  expect(await db.user.findUniqueOrThrow({ where: { id: targetId } })).toEqual(before);
  expect(await db.session.findUnique({ where: { id: session.id } })).toEqual(session);
  expect(await db.auditEvent.count({ where: { id: body.requestId } })).toBe(0);
});

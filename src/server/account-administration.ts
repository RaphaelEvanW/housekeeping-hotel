import "server-only";

import { createHmac, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";

import { Prisma } from "@/generated/prisma/client";
import type { RoleCode } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import {
  accountDetailInputSchema,
  accountIdSchema,
  createAccountInputSchema,
  listAccountsInputSchema,
  resetAccountPasswordInputSchema,
  updateAccountAccessInputSchema,
} from "@/server/account-administration-input";

const messages = {
  INVALID_INPUT: "Parameter administrasi akun tidak valid.",
  FORBIDDEN: "Akun IT aktif diperlukan untuk tindakan ini.",
  USER_NOT_FOUND: "Akun tidak ditemukan.",
  CREDENTIAL_STATE_CONFLICT: "Akun harus memiliki tepat satu credential password.",
  EMAIL_EXISTS: "Email sudah digunakan oleh akun lain.",
  STALE_USER: "Data akun sudah berubah. Muat ulang sebelum melanjutkan.",
  NO_CHANGE: "Tidak ada perubahan status atau role.",
  LAST_ACTIVE_IT: "IT aktif terakhir tidak boleh dinonaktifkan.",
  REFERENCE_DATA_MISSING: "Role referensi belum tersedia.",
  REQUEST_CONFLICT: "ID permintaan atau akun sudah digunakan untuk pencatatan lain.",
  RETRY_REQUIRED: "Data sedang berubah. Ulangi dengan ID permintaan yang sama.",
} as const;

export class AccountAdministrationError extends Error {
  constructor(public readonly code: keyof typeof messages) {
    super(messages[code]);
    this.name = "AccountAdministrationError";
  }
}

const userSelect = {
  id: true,
  name: true,
  email: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  roles: { select: { role: { select: { code: true } } } },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

function userView(user: UserRow) {
  return {
    ...user,
    roles: user.roles.map(entry => entry.role.code).sort(),
  };
}

function snapshot(user: ReturnType<typeof userView>) {
  return {
    isActive: user.isActive,
    roles: user.roles,
    updatedAt: user.updatedAt.toISOString(),
  };
}

const eventSelect = {
  id: true,
  action: true,
  entityId: true,
  entityType: true,
  actorId: true,
  reason: true,
  oldValues: true,
  newValues: true,
  createdAt: true,
  actor: { select: { id: true, name: true } },
} satisfies Prisma.AuditEventSelect;

type SavedEvent = Prisma.AuditEventGetPayload<{
  select: typeof eventSelect;
}>;

function visibleAccess(value: Prisma.JsonValue | null) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return {
    isActive: typeof value.isActive === "boolean" ? value.isActive : null,
    roles: Array.isArray(value.roles)
      ? value.roles.filter((role): role is string => typeof role === "string")
      : [],
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : null,
  };
}

function eventView(event: SavedEvent) {
  return {
    id: event.id,
    action: event.action,
    userId: event.entityId,
    reason: event.reason,
    recordedAt: event.createdAt,
    recordedBy: event.actor,
    before: visibleAccess(event.oldValues),
    after: visibleAccess(event.newValues),
  };
}

function fingerprint(action: string, userId: string | null, input: unknown) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Authentication secret is not configured");

  // A keyed fingerprint avoids storing an offline-checkable password digest in audit.
  return createHmac("sha256", secret)
    .update(JSON.stringify({ action, userId, input }))
    .digest("hex");
}

async function lockAdministration(
  tx: Prisma.TransactionClient,
  actorId: string,
  targetId: string | null,
) {
  await tx.$queryRaw`
    SELECT 1 FROM pg_advisory_xact_lock(
      hashtextextended('account-administration', 0)
    )
  `;

  const ids = [...new Set([actorId, ...(targetId ? [targetId] : [])])].sort();
  await tx.$queryRaw`
    SELECT id FROM "user"
    WHERE id IN (${Prisma.join(ids)})
    ORDER BY id
    FOR UPDATE
  `;

  const actor = await tx.user.findUnique({
    where: { id: actorId },
    select: userSelect,
  });
  if (
    !actor?.isActive ||
    !actor.roles.some(entry => entry.role.code === "SYSTEM_ADMIN")
  ) {
    throw new AccountAdministrationError("FORBIDDEN");
  }
}

async function roleIds(
  tx: Prisma.TransactionClient,
  codes: readonly RoleCode[],
) {
  const roles = await tx.role.findMany({
    where: { code: { in: [...codes] } },
    select: { id: true },
  });
  if (roles.length !== codes.length) {
    throw new AccountAdministrationError("REFERENCE_DATA_MISSING");
  }
  return roles.map(role => role.id);
}

export async function saveAccount(
  rawInput: unknown,
  actorId: string,
  rawUserId?: string,
) {
  const targetId = rawUserId === undefined
    ? null
    : accountIdSchema.parse(rawUserId);
  const input = targetId === null
    ? createAccountInputSchema.parse(rawInput)
    : updateAccountAccessInputSchema.parse(rawInput);
  const action = targetId === null ? "ACCOUNT_CREATED" : "ACCOUNT_ACCESS_CHANGED";
  const requestHash = fingerprint(action, targetId, input);
  const passwordHash = "password" in input
    ? await hashPassword(input.password)
    : null;

  try {
    return await db.$transaction(async tx => {
      await lockAdministration(tx, actorId, targetId);

      const prior = await tx.auditEvent.findUnique({
        where: { id: input.requestId },
        select: eventSelect,
      });
      if (prior) {
        const values = prior.newValues;
        if (
          prior.action !== action ||
          prior.entityType !== "USER" ||
          (targetId !== null && prior.entityId !== targetId) ||
          prior.actorId !== actorId ||
          !values ||
          typeof values !== "object" ||
          Array.isArray(values) ||
          values.requestHash !== requestHash
        ) {
          throw new AccountAdministrationError("REQUEST_CONFLICT");
        }
        return { change: eventView(prior), replayed: true };
      }

      const userId = targetId ?? randomUUID();
      let before: ReturnType<typeof userView> | null = null;
      let saved: UserRow;

      if ("password" in input) {
        const existing = await tx.user.findFirst({
          where: { email: { equals: input.email, mode: "insensitive" } },
          select: { id: true },
        });
        if (existing) throw new AccountAdministrationError("EMAIL_EXISTS");

        const codes: RoleCode[] = [...input.operationalRoles];
        if (input.managementAccess) codes.push("MANAGEMENT");
        const ids = await roleIds(tx, codes);
        saved = await tx.user.create({
          data: {
            id: userId,
            name: input.name,
            email: input.email,
            isActive: true,
            accounts: {
              create: {
                accountId: userId,
                providerId: "credential",
                password: passwordHash!,
              },
            },
            roles: {
              create: ids.map(roleId => ({ roleId })),
            },
          },
          select: userSelect,
        });
      } else {
        const existing = await tx.user.findUnique({
          where: { id: userId },
          select: userSelect,
        });
        if (!existing) throw new AccountAdministrationError("USER_NOT_FOUND");
        before = userView(existing);

        if (before.updatedAt.toISOString() !== input.expectedUpdatedAt) {
          throw new AccountAdministrationError("STALE_USER");
        }

        const nextActive = input.isActive ?? before.isActive;
        const nextRoleSet = new Set<RoleCode>(before.roles);

        if (input.operationalRoles !== undefined) {
          nextRoleSet.delete("HK_STAFF");
          nextRoleSet.delete("HK_SUPERVISOR");
          for (const role of input.operationalRoles) nextRoleSet.add(role);
        }

        if (input.managementAccess === true) {
          nextRoleSet.add("MANAGEMENT");
        } else if (input.managementAccess === false) {
          nextRoleSet.delete("MANAGEMENT");
        }

        const nextRoles = [...nextRoleSet].sort();
        const rolesChanged = JSON.stringify(nextRoles) !== JSON.stringify(before.roles);

        if (nextActive === before.isActive && !rolesChanged) {
          throw new AccountAdministrationError("NO_CHANGE");
        }
        if (
          before.isActive &&
          !nextActive &&
          before.roles.includes("SYSTEM_ADMIN")
        ) {
          const activeAdmins = await tx.user.count({
            where: {
              isActive: true,
              roles: { some: { role: { code: "SYSTEM_ADMIN" } } },
            },
          });
          if (activeAdmins <= 1) {
            throw new AccountAdministrationError("LAST_ACTIVE_IT");
          }
        }

        if (rolesChanged) {
          const previousRoles = before.roles;
          const added = nextRoles.filter(role => !previousRoles.includes(role));
          const removed = previousRoles.filter(role => !nextRoleSet.has(role));
          const ids = await roleIds(tx, added);

          if (removed.length > 0) {
            await tx.userRole.deleteMany({
              where: {
                userId,
                role: { code: { in: removed } },
              },
            });
          }
          if (ids.length > 0) {
            await tx.userRole.createMany({
              data: ids.map(roleId => ({ userId, roleId })),
            });
          }
        }

        saved = await tx.user.update({
          where: { id: userId },
          data: {
            isActive: nextActive,
            updatedAt: new Date(
              Math.max(Date.now(), before.updatedAt.getTime() + 1),
            ),
          },
          select: userSelect,
        });
        await tx.session.deleteMany({ where: { userId } });
      }

      const after = userView(saved);
      const event = await tx.auditEvent.create({
        data: {
          id: input.requestId,
          actorId,
          action,
          entityType: "USER",
          entityId: userId,
          reason: input.reason,
          ...(before ? { oldValues: snapshot(before) } : {}),
          newValues: { ...snapshot(after), requestHash },
        },
        select: eventSelect,
      });
      return { change: eventView(event), replayed: false };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 15_000,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        throw new AccountAdministrationError("REQUEST_CONFLICT");
      }
      if (error.code === "P2034") {
        throw new AccountAdministrationError("RETRY_REQUIRED");
      }
    }
    throw error;
  }
}

export async function resetAccountPassword(
  rawInput: unknown,
  actorId: string,
  rawUserId: string,
) {
  const userId = accountIdSchema.parse(rawUserId);
  const input = resetAccountPasswordInputSchema.parse(rawInput);
  const action = "ACCOUNT_PASSWORD_RESET";
  const requestHash = fingerprint(action, userId, input);
  const passwordHash = await hashPassword(input.newPassword);

  try {
    return await db.$transaction(async tx => {
      await lockAdministration(tx, actorId, userId);

      const prior = await tx.auditEvent.findUnique({
        where: { id: input.requestId },
        select: eventSelect,
      });

      if (prior) {
        const values = prior.newValues;
        if (
          prior.action !== action ||
          prior.entityType !== "USER" ||
          prior.entityId !== userId ||
          prior.actorId !== actorId ||
          !values ||
          typeof values !== "object" ||
          Array.isArray(values) ||
          values.requestHash !== requestHash
        ) {
          throw new AccountAdministrationError("REQUEST_CONFLICT");
        }
        return { change: eventView(prior), replayed: true };
      }

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: userSelect,
      });
      if (!user) throw new AccountAdministrationError("USER_NOT_FOUND");

      const before = userView(user);
      if (before.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new AccountAdministrationError("STALE_USER");
      }

      await tx.$queryRaw`
        SELECT id FROM "account"
        WHERE "userId" = ${userId} AND "providerId" = 'credential'
        ORDER BY id
        FOR UPDATE
      `;

      const credentials = await tx.account.findMany({
        where: { userId, providerId: "credential" },
        select: { id: true },
      });
      if (credentials.length !== 1) {
        throw new AccountAdministrationError("CREDENTIAL_STATE_CONFLICT");
      }

      await tx.account.update({
        where: { id: credentials[0].id },
        data: { password: passwordHash },
      });

      const saved = await tx.user.update({
        where: { id: userId },
        data: {
          updatedAt: new Date(Math.max(
            Date.now(),
            before.updatedAt.getTime() + 1,
          )),
        },
        select: userSelect,
      });

      await tx.session.deleteMany({ where: { userId } });

      const event = await tx.auditEvent.create({
        data: {
          id: input.requestId,
          actorId,
          action,
          entityType: "USER",
          entityId: userId,
          reason: input.reason,
          oldValues: snapshot(before),
          newValues: {
            ...snapshot(userView(saved)),
            requestHash,
          },
        },
        select: eventSelect,
      });

      return { change: eventView(event), replayed: false };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 15_000,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        throw new AccountAdministrationError("REQUEST_CONFLICT");
      }
      if (error.code === "P2034") {
        throw new AccountAdministrationError("RETRY_REQUIRED");
      }
    }
    throw error;
  }
}

export async function listAccounts(rawInput: unknown) {
  const input = listAccountsInputSchema.parse(rawInput);
  const search = input.q.replace(/[\\%_]/gu, "\\$&");
  const where: Prisma.UserWhereInput = {
    ...(input.status === "ALL" ? {} : {
      isActive: input.status === "ACTIVE",
    }),
    ...(input.role ? {
      roles: { some: { role: { code: input.role } } },
    } : {}),
    ...(search ? {
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ],
    } : {}),
  };

  return db.$transaction(async tx => {
    const users = await tx.user.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: userSelect,
    });
    const total = await tx.user.count({ where });
    return {
      users: users.map(userView),
      pagination: {
        page: input.page,
        pageSize: input.pageSize,
        total,
        totalPages: Math.ceil(total / input.pageSize),
        hasNextPage: input.page * input.pageSize < total,
      },
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function getAccount(rawInput: unknown) {
  const { userId, page, pageSize } = accountDetailInputSchema.parse(rawInput);

  return db.$transaction(async tx => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: userSelect,
    });
    if (!user) return null;

    const where: Prisma.AuditEventWhereInput = {
      entityType: "USER",
      entityId: userId,
      action: {
        in: ["ACCOUNT_CREATED", "ACCOUNT_ACCESS_CHANGED", "ACCOUNT_PASSWORD_RESET"],
      },
    };
    const events = await tx.auditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: eventSelect,
    });
    const total = await tx.auditEvent.count({ where });

    return {
      user: userView(user),
      events: events.map(eventView),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
        hasNextPage: page * pageSize < total,
      },
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

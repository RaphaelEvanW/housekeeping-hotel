import "server-only";

import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import {
  listItemReactivationsInputSchema,
  reactivateItemInputSchema,
  reactivationItemIdSchema,
} from "@/server/item-reactivation-input";

const ACTION = "ITEM_REACTIVATED";

type ErrorCode =
  | "ITEM_NOT_FOUND"
  | "ITEM_ALREADY_ACTIVE"
  | "STALE_ITEM"
  | "REQUEST_CONFLICT"
  | "RETRY_REQUIRED";

export class ItemReactivationError extends Error {
  constructor(public readonly code: ErrorCode, message: string) {
    super(message);
    this.name = "ItemReactivationError";
  }
}

const eventSelect = {
  id: true,
  action: true,
  entityType: true,
  entityId: true,
  actorId: true,
  reason: true,
  newValues: true,
  createdAt: true,
  actor: { select: { id: true, name: true } },
} satisfies Prisma.AuditEventSelect;

type SavedEvent = Prisma.AuditEventGetPayload<{
  select: typeof eventSelect;
}>;

function reactivationView(event: SavedEvent) {
  const values = event.newValues;
  if (
    !values ||
    typeof values !== "object" ||
    Array.isArray(values) ||
    typeof values.itemUpdatedAt !== "string"
  ) {
    throw new Error("Saved item reactivation is incomplete");
  }

  return {
    id: event.id,
    itemId: event.entityId,
    reason: event.reason,
    recordedAt: event.createdAt,
    recordedBy: event.actor,
    isActive: true,
    itemUpdatedAt: values.itemUpdatedAt,
  };
}

export async function reactivateItem(
  rawItemId: string,
  rawInput: unknown,
  actorId: string,
) {
  const itemId = reactivationItemIdSchema.parse(rawItemId);
  const input = reactivateItemInputSchema.parse(rawInput);
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ itemId, ...input }))
    .digest("hex");

  try {
    return await db.$transaction(async tx => {
      const lockKey = `item-reactivation:${input.requestId}`;
      await tx.$queryRaw`
        SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
      `;

      const prior = await tx.auditEvent.findUnique({
        where: { id: input.requestId },
        select: eventSelect,
      });
      if (prior) {
        const values = prior.newValues;
        if (
          prior.action !== ACTION ||
          prior.entityType !== "ITEM" ||
          prior.entityId !== itemId ||
          prior.actorId !== actorId ||
          !values ||
          typeof values !== "object" ||
          Array.isArray(values) ||
          values.requestHash !== requestHash
        ) {
          throw new ItemReactivationError(
            "REQUEST_CONFLICT",
            "ID permintaan sudah digunakan untuk tindakan lain.",
          );
        }
        return {
          reactivation: reactivationView(prior),
          replayed: true,
        };
      }

      await tx.$queryRaw`
        SELECT id FROM item WHERE id = ${itemId} FOR UPDATE
      `;
      const item = await tx.item.findUnique({
        where: { id: itemId },
        select: { id: true, isActive: true, updatedAt: true },
      });
      if (!item) {
        throw new ItemReactivationError(
          "ITEM_NOT_FOUND",
          "Jenis barang tidak ditemukan.",
        );
      }
      if (item.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new ItemReactivationError(
          "STALE_ITEM",
          "Data jenis barang sudah berubah. Muat ulang sebelum melanjutkan.",
        );
      }
      if (item.isActive) {
        throw new ItemReactivationError(
          "ITEM_ALREADY_ACTIVE",
          "Jenis barang sudah aktif.",
        );
      }

      const updatedAt = new Date(
        Math.max(Date.now(), item.updatedAt.getTime() + 1),
      );
      await tx.item.update({
        where: { id: itemId },
        data: {
          isActive: true,
          updatedById: actorId,
          updatedAt,
        },
      });

      const event = await tx.auditEvent.create({
        data: {
          id: input.requestId,
          actorId,
          action: ACTION,
          entityType: "ITEM",
          entityId: itemId,
          reason: input.reason,
          oldValues: { isActive: false },
          newValues: {
            isActive: true,
            itemUpdatedAt: updatedAt.toISOString(),
            requestHash,
          },
        },
        select: eventSelect,
      });

      return {
        reactivation: reactivationView(event),
        replayed: false,
      };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 15_000,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        throw new ItemReactivationError(
          "REQUEST_CONFLICT",
          "ID permintaan sudah digunakan untuk tindakan lain.",
        );
      }
      if (error.code === "P2034") {
        throw new ItemReactivationError(
          "RETRY_REQUIRED",
          "Data sedang berubah. Ulangi dengan ID permintaan yang sama.",
        );
      }
    }
    throw error;
  }
}

export async function listItemReactivations(rawInput: unknown) {
  const { itemId, page, pageSize } =
    listItemReactivationsInputSchema.parse(rawInput);

  return db.$transaction(async tx => {
    const item = await tx.item.findUnique({
      where: { id: itemId },
      select: {
        id: true,
        name: true,
        isActive: true,
        updatedAt: true,
      },
    });
    if (!item) return null;

    const where: Prisma.AuditEventWhereInput = {
      action: ACTION,
      entityType: "ITEM",
      entityId: itemId,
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
      item,
      reactivations: events.map(reactivationView),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
        hasNextPage: page * pageSize < total,
      },
    };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}

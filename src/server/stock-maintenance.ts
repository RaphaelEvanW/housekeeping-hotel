import "server-only";

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import {
  getActiveAuditFreezeState,
  recordStockMovement,
} from "@/server/stock-audit-freeze";

export const createStockMaintenanceSchema = z.object({
  requestId: z.string().uuid().optional(),
  itemId: z.string().uuid(),
  locationId: z.string().uuid(),
  quantity: z.number().int().positive().max(1_000_000),
  notes: z.string().trim().min(1, "Alasan kerusakan wajib diisi.").max(1000),
});

export const releaseStockMaintenanceSchema = z.object({
  locationId: z.string().uuid().optional(),
  quantity: z.number().int().positive().max(1_000_000),
  notes: z.string().trim().min(1, "Catatan hasil perbaikan wajib diisi.").max(1000),
});

export const completeStockMaintenanceSchema = z.object({
  requestId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  quantity: z.number().int().positive().max(1_000_000),
  notes: z.string().trim().min(1, "Catatan hasil maintenance wajib diisi.").max(1000),
});

export const verifyStockMaintenanceSchema = z.object({
  requestId: z.string().uuid().optional(),
  result: z.enum(["FIT_FOR_USE", "UNFIT_FOR_USE"]),
  locationId: z.string().uuid().optional(),
  quantity: z.number().int().positive().max(1_000_000),
  notes: z.string().trim().min(1, "Catatan pemeriksaan wajib diisi.").max(1000),
});

export class StockMaintenanceError extends Error {
  constructor(
    readonly code:
      | "AUDIT_FROZEN"
      | "ITEM_UNAVAILABLE"
      | "LOCATION_UNAVAILABLE"
      | "STOCK_UNAVAILABLE"
      | "ENTRY_NOT_FOUND"
      | "RELEASE_EXCEEDS_REMAINING"
      | "VERIFY_EXCEEDS_PENDING"
      | "REQUEST_MISMATCH",
  ) {
    super(code);
  }
}

/** Serializes everything done under one requestId, so a double click or retry waits for the first call. */
async function lockRequest(tx: Prisma.TransactionClient, requestId: string | undefined) {
  if (requestId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"stock-maintenance:" + requestId}))`;
}

/** Row locks on the entry and the item's balances so two actors cannot spend the same quantity. */
async function lockEntryAndBalances(tx: Prisma.TransactionClient, entryId: string) {
  const rows = await tx.$queryRaw<{ itemId: string }[]>`
    SELECT "itemId" FROM "stock_maintenance_entry" WHERE id = ${entryId} FOR UPDATE
  `;
  if (!rows[0]) throw new StockMaintenanceError("ENTRY_NOT_FOUND");
  await tx.$queryRaw`SELECT "itemId" FROM "stock_balance" WHERE "itemId" = ${rows[0].itemId} FOR UPDATE`;
}

/** A replayed requestId is only a replay when the same actor repeats the same operation. */
async function assertReplayMatches(
  tx: Prisma.TransactionClient,
  movement: { createdById: string; referenceId: string | null; movementType: string; quantity: number },
  expected: { actorId: string; entryId: string; quantity: number },
) {
  let entryId = movement.referenceId;
  if (movement.movementType === "MAINTENANCE_RELEASE" && movement.referenceId) {
    const release = await tx.stockMaintenanceRelease.findUnique({ where: { id: movement.referenceId }, select: { entryId: true } });
    entryId = release?.entryId ?? null;
  }
  if (movement.createdById !== expected.actorId || entryId !== expected.entryId || movement.quantity !== expected.quantity) {
    throw new StockMaintenanceError("REQUEST_MISMATCH");
  }
}

async function addBalance(
  tx: Prisma.TransactionClient,
  itemId: string,
  locationId: string,
  status: "READY" | "IN_CARE" | "PENDING_VERIFICATION",
  quantity: number,
) {
  await tx.$executeRaw`
    INSERT INTO "stock_balance" ("itemId", "locationId", "status", "quantity")
    VALUES (${itemId}, ${locationId}, ${status}::"StockBalanceStatus", ${quantity})
    ON CONFLICT ("itemId", "locationId", "status")
    DO UPDATE SET "quantity" = "stock_balance"."quantity" + EXCLUDED."quantity"
  `;
}

async function takeBalance(
  tx: Prisma.TransactionClient,
  itemId: string,
  status: "IN_CARE" | "PENDING_VERIFICATION",
  quantity: number,
  preferredLocationId: string,
) {
  const balances = await tx.stockBalance.findMany({
    where: { itemId, status, quantity: { gt: 0 } },
    orderBy: { locationId: "asc" },
  });
  balances.sort(
    (a, b) => Number(b.locationId === preferredLocationId) - Number(a.locationId === preferredLocationId),
  );
  let remaining = quantity;
  for (const balance of balances) {
    const take = Math.min(remaining, balance.quantity);
    if (take <= 0) continue;
    await tx.stockBalance.update({
      where: { itemId_locationId_status: { itemId, locationId: balance.locationId, status } },
      data: { quantity: { decrement: take } },
    });
    remaining -= take;
  }
  if (remaining > 0) throw new StockMaintenanceError("STOCK_UNAVAILABLE");
}

function entryStatus(entry: { quantity: number; releasedQuantity: number; pendingQuantity: number }) {
  if (entry.releasedQuantity >= entry.quantity) return "COMPLETED" as const;
  return entry.releasedQuantity > 0 || entry.pendingQuantity > 0
    ? ("PARTIALLY_RELEASED" as const)
    : ("IN_MAINTENANCE" as const);
}

async function activeLocation(tx: Prisma.TransactionClient, locationId: string) {
  const location = await tx.location.findFirst({
    where: { id: locationId, isActive: true, code: { not: "WITH_GUEST" } },
    select: { id: true },
  });
  if (!location) throw new StockMaintenanceError("LOCATION_UNAVAILABLE");
}

export async function createStockMaintenanceFromAvailable(
  tx: Prisma.TransactionClient,
  rawInput: unknown,
  actorId: string,
) {
  const input = createStockMaintenanceSchema.parse(rawInput);
  await lockRequest(tx, input.requestId);
  if (input.requestId) {
    const existing = await tx.stockMaintenanceEntry.findUnique({ where: { id: input.requestId } });
    if (existing) {
      if (existing.createdById !== actorId || existing.itemId !== input.itemId || existing.quantity !== input.quantity) {
        throw new StockMaintenanceError("REQUEST_MISMATCH");
      }
      return existing;
    }
  }
  // Serialize competing writers on this item's balances before reading them.
  await tx.$queryRaw`SELECT "itemId" FROM "stock_balance" WHERE "itemId" = ${input.itemId} FOR UPDATE`;

  const freezeMap = await getActiveAuditFreezeState(tx, [input.itemId]);
  if (freezeMap.has(input.itemId)) {
    throw new StockMaintenanceError("AUDIT_FROZEN");
  }

  const item = await tx.item.findFirst({
    where: { id: input.itemId, isActive: true },
    select: { id: true },
  });
  if (!item) throw new StockMaintenanceError("ITEM_UNAVAILABLE");

  const location = await tx.location.findFirst({
    where: { id: input.locationId, isActive: true, code: { not: "WITH_GUEST" } },
    select: { id: true },
  });
  if (!location) throw new StockMaintenanceError("LOCATION_UNAVAILABLE");

  const balance = await tx.stockBalance.findUnique({
    where: {
      itemId_locationId_status: {
        itemId: input.itemId,
        locationId: input.locationId,
        status: "READY",
      },
    },
    select: { quantity: true },
  });
  if (!balance || balance.quantity < input.quantity) {
    throw new StockMaintenanceError("STOCK_UNAVAILABLE");
  }

  await tx.stockBalance.update({
    where: {
      itemId_locationId_status: {
        itemId: input.itemId,
        locationId: input.locationId,
        status: "READY",
      },
    },
    data: { quantity: { decrement: input.quantity } },
  });

  await tx.$executeRaw`
    INSERT INTO "stock_balance" ("itemId", "locationId", "status", "quantity")
    VALUES (${input.itemId}, ${input.locationId}, 'IN_CARE'::"StockBalanceStatus", ${input.quantity})
    ON CONFLICT ("itemId", "locationId", "status")
    DO UPDATE SET "quantity" = "stock_balance"."quantity" + EXCLUDED."quantity"
  `;

  const entry = await tx.stockMaintenanceEntry.create({
    data: {
      ...(input.requestId ? { id: input.requestId } : {}),
      itemId: input.itemId,
      locationId: input.locationId,
      sourceType: "AVAILABLE",
      quantity: input.quantity,
      releasedQuantity: 0,
      status: "IN_MAINTENANCE",
      notes: input.notes,
      createdById: actorId,
    },
  });

  await recordStockMovement(tx, {
    movementKey: `ME-OUT-${entry.id}`,
    itemId: input.itemId,
    movementType: "CONDITION_TRANSFER",
    fromStatus: "AVAILABLE",
    toStatus: "MAINTENANCE",
    quantity: input.quantity,
    referenceId: entry.id,
    notes: input.notes,
    createdById: actorId,
  });

  return entry;
}

export async function releaseStockMaintenance(
  tx: Prisma.TransactionClient,
  entryId: string,
  rawInput: unknown,
  actorId: string,
) {
  const input = releaseStockMaintenanceSchema.parse(rawInput);

  await lockEntryAndBalances(tx, entryId);
  const entry = await tx.stockMaintenanceEntry.findUnique({
    where: { id: entryId },
  });
  if (!entry) throw new StockMaintenanceError("ENTRY_NOT_FOUND");

  const freezeMap = await getActiveAuditFreezeState(tx, [entry.itemId]);
  if (freezeMap.has(entry.itemId)) {
    throw new StockMaintenanceError("AUDIT_FROZEN");
  }

  const remaining = entry.quantity - entry.releasedQuantity - entry.pendingQuantity;
  if (input.quantity > remaining) {
    throw new StockMaintenanceError("RELEASE_EXCEEDS_REMAINING");
  }

  const targetLocationId = input.locationId ?? entry.locationId;
  const location = await tx.location.findFirst({
    where: { id: targetLocationId, isActive: true, code: { not: "WITH_GUEST" } },
    select: { id: true },
  });
  if (!location) throw new StockMaintenanceError("LOCATION_UNAVAILABLE");

  // Decrement IN_CARE from entry.locationId (or available IN_CARE balances)
  const inCareBalances = await tx.stockBalance.findMany({
    where: { itemId: entry.itemId, status: "IN_CARE", quantity: { gt: 0 } },
    orderBy: { locationId: "asc" },
  });
  let toDecrement = input.quantity;
  for (const b of inCareBalances) {
    const take = Math.min(toDecrement, b.quantity);
    if (take <= 0) continue;
    await tx.stockBalance.update({
      where: {
        itemId_locationId_status: {
          itemId: entry.itemId,
          locationId: b.locationId,
          status: "IN_CARE",
        },
      },
      data: { quantity: { decrement: take } },
    });
    toDecrement -= take;
  }
  if (toDecrement > 0) {
    throw new StockMaintenanceError("STOCK_UNAVAILABLE");
  }

  await tx.$executeRaw`
    INSERT INTO "stock_balance" ("itemId", "locationId", "status", "quantity")
    VALUES (${entry.itemId}, ${targetLocationId}, 'READY'::"StockBalanceStatus", ${input.quantity})
    ON CONFLICT ("itemId", "locationId", "status")
    DO UPDATE SET "quantity" = "stock_balance"."quantity" + EXCLUDED."quantity"
  `;

  const release = await tx.stockMaintenanceRelease.create({
    data: {
      entryId: entry.id,
      locationId: targetLocationId,
      quantity: input.quantity,
      notes: input.notes,
      createdById: actorId,
    },
  });

  const newReleased = entry.releasedQuantity + input.quantity;
  const isCompleted = newReleased >= entry.quantity;
  await tx.stockMaintenanceEntry.update({
    where: { id: entry.id },
    data: {
      releasedQuantity: newReleased,
      status: isCompleted ? "COMPLETED" : "PARTIALLY_RELEASED",
      completedAt: isCompleted ? new Date() : null,
    },
  });

  await recordStockMovement(tx, {
    movementKey: `MR-RELEASE-${release.id}`,
    itemId: entry.itemId,
    movementType: "MAINTENANCE_RELEASE",
    fromStatus: "MAINTENANCE",
    toStatus: "AVAILABLE",
    quantity: input.quantity,
    referenceId: release.id,
    notes: input.notes,
    createdById: actorId,
  });

  return { release, newReleased, status: isCompleted ? "COMPLETED" : "PARTIALLY_RELEASED" };
}

/**
 * Handling is finished and the stock is back in HK custody: IN_CARE -> PENDING_VERIFICATION.
 * A Supervisor must verify it before it becomes READY (PROJECT.md section 1, 5 November 2026).
 */
export async function completeStockMaintenance(
  tx: Prisma.TransactionClient,
  entryId: string,
  rawInput: unknown,
  actorId: string,
) {
  const input = completeStockMaintenanceSchema.parse(rawInput);
  const movementKey = input.requestId ? `MC-${input.requestId}` : undefined;
  await lockRequest(tx, input.requestId);
  const replay = movementKey ? await tx.stockMovement.findUnique({ where: { movementKey } }) : null;
  if (replay) {
    await assertReplayMatches(tx, replay, { actorId, entryId, quantity: input.quantity });
    const done = await tx.stockMaintenanceEntry.findUnique({ where: { id: entryId } });
    if (!done) throw new StockMaintenanceError("ENTRY_NOT_FOUND");
    return { entryId: done.id, pendingQuantity: done.pendingQuantity, status: done.status, replayed: true };
  }

  await lockEntryAndBalances(tx, entryId);
  const entry = await tx.stockMaintenanceEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new StockMaintenanceError("ENTRY_NOT_FOUND");
  if ((await getActiveAuditFreezeState(tx, [entry.itemId])).has(entry.itemId)) {
    throw new StockMaintenanceError("AUDIT_FROZEN");
  }
  const inCare = entry.quantity - entry.releasedQuantity - entry.pendingQuantity;
  if (input.quantity > inCare) throw new StockMaintenanceError("RELEASE_EXCEEDS_REMAINING");

  const locationId = input.locationId ?? entry.locationId;
  await activeLocation(tx, locationId);

  await takeBalance(tx, entry.itemId, "IN_CARE", input.quantity, entry.locationId);
  await addBalance(tx, entry.itemId, locationId, "PENDING_VERIFICATION", input.quantity);

  const pendingQuantity = entry.pendingQuantity + input.quantity;
  const status = entryStatus({ ...entry, pendingQuantity });
  await tx.stockMaintenanceEntry.update({
    where: { id: entry.id },
    data: { pendingQuantity, status },
  });

  await recordStockMovement(tx, {
    movementKey,
    itemId: entry.itemId,
    movementType: "CONDITION_TRANSFER",
    fromStatus: "MAINTENANCE",
    toStatus: "PENDING_VERIFICATION",
    quantity: input.quantity,
    referenceId: entry.id,
    notes: input.notes,
    createdById: actorId,
  });

  return { entryId: entry.id, pendingQuantity, status };
}

/**
 * Supervisor verification of handled stock: FIT_FOR_USE -> READY, UNFIT_FOR_USE -> back to IN_CARE.
 */
export async function verifyStockMaintenance(
  tx: Prisma.TransactionClient,
  entryId: string,
  rawInput: unknown,
  actorId: string,
) {
  const input = verifyStockMaintenanceSchema.parse(rawInput);
  const movementKey = input.requestId ? `MV-${input.requestId}` : undefined;
  await lockRequest(tx, input.requestId);
  const replay = movementKey ? await tx.stockMovement.findUnique({ where: { movementKey } }) : null;
  if (replay) {
    await assertReplayMatches(tx, replay, { actorId, entryId, quantity: input.quantity });
    const done = await tx.stockMaintenanceEntry.findUnique({ where: { id: entryId } });
    if (!done) throw new StockMaintenanceError("ENTRY_NOT_FOUND");
    return { entryId: done.id, result: input.result, pendingQuantity: done.pendingQuantity, status: done.status, replayed: true };
  }

  await lockEntryAndBalances(tx, entryId);
  const entry = await tx.stockMaintenanceEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new StockMaintenanceError("ENTRY_NOT_FOUND");
  if ((await getActiveAuditFreezeState(tx, [entry.itemId])).has(entry.itemId)) {
    throw new StockMaintenanceError("AUDIT_FROZEN");
  }
  if (input.quantity > entry.pendingQuantity) {
    throw new StockMaintenanceError("VERIFY_EXCEEDS_PENDING");
  }

  const locationId = input.locationId ?? entry.locationId;
  await activeLocation(tx, locationId);

  await takeBalance(tx, entry.itemId, "PENDING_VERIFICATION", input.quantity, locationId);

  if (input.result === "UNFIT_FOR_USE") {
    await addBalance(tx, entry.itemId, entry.locationId, "IN_CARE", input.quantity);
    const pendingQuantity = entry.pendingQuantity - input.quantity;
    const status = entryStatus({ ...entry, pendingQuantity });
    await tx.stockMaintenanceEntry.update({
      where: { id: entry.id },
      data: { pendingQuantity, status },
    });
    await recordStockMovement(tx, {
      movementKey,
      itemId: entry.itemId,
      movementType: "CONDITION_TRANSFER",
      fromStatus: "PENDING_VERIFICATION",
      toStatus: "MAINTENANCE",
      quantity: input.quantity,
      referenceId: entry.id,
      notes: input.notes,
      createdById: actorId,
    });
    return { entryId: entry.id, result: input.result, pendingQuantity, status };
  }

  await addBalance(tx, entry.itemId, locationId, "READY", input.quantity);
  const release = await tx.stockMaintenanceRelease.create({
    data: {
      entryId: entry.id,
      locationId,
      quantity: input.quantity,
      notes: input.notes,
      createdById: actorId,
    },
  });
  const releasedQuantity = entry.releasedQuantity + input.quantity;
  const pendingQuantity = entry.pendingQuantity - input.quantity;
  const status = entryStatus({ ...entry, releasedQuantity, pendingQuantity });
  await tx.stockMaintenanceEntry.update({
    where: { id: entry.id },
    data: {
      releasedQuantity,
      pendingQuantity,
      status,
      completedAt: status === "COMPLETED" ? new Date() : null,
    },
  });
  await recordStockMovement(tx, {
    movementKey: movementKey ?? `MR-RELEASE-${release.id}`,
    itemId: entry.itemId,
    movementType: "MAINTENANCE_RELEASE",
    fromStatus: "PENDING_VERIFICATION",
    toStatus: "AVAILABLE",
    quantity: input.quantity,
    referenceId: release.id,
    notes: input.notes,
    createdById: actorId,
  });
  return { entryId: entry.id, result: input.result, releaseId: release.id, pendingQuantity, status };
}

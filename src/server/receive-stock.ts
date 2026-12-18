import "server-only";

import { createHash } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import { receiveStockInputSchema } from "@/server/receive-stock-input";
import {
  getActiveAuditFreezeState,
  recordStockMovement,
} from "@/server/stock-audit-freeze";

type StoredStockPhoto = { key: string; sha256: string };

export class StockReceiptError extends Error {
  constructor(
    readonly code:
      | "PHOTOS_REQUIRED"
      | "REQUEST_CONFLICT"
      | "ITEM_UNAVAILABLE"
      | "LOCATION_UNAVAILABLE"
      | "AUDIT_FROZEN",
  ) {
    super(code);
  }
}

export async function receiveStock(
  tx: Prisma.TransactionClient,
  rawInput: unknown,
  actorId: string,
  photos: readonly StoredStockPhoto[],
) {
  const input = receiveStockInputSchema.parse(rawInput);

  if (photos.length === 0) {
    throw new StockReceiptError("PHOTOS_REQUIRED");
  }

  const requestHash = createHash("sha256").update(JSON.stringify({
    operation: "quantity-stock-receipt",
    itemId: input.itemId,
    initialLocationId: input.initialLocationId,
    quantity: input.quantity,
    photoHashes: photos.map((photo) => photo.sha256),
  })).digest("hex");

  const lockKey = `stock:${input.requestId}`;
  await tx.$queryRaw`
    SELECT 1 AS locked
    FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
  `;

  const existing = await tx.stockBatch.findUnique({
    where: { id: input.requestId },
    select: { createdById: true, requestHash: true },
  });
  if (existing) {
    if (existing.createdById !== actorId || existing.requestHash !== requestHash) {
      throw new StockReceiptError("REQUEST_CONFLICT");
    }
    return { id: input.requestId, replayed: true };
  }

  const items = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "item"
    WHERE "id" = ${input.itemId} AND "isActive"
    FOR SHARE
  `;
  if (items.length === 0) {
    throw new StockReceiptError("ITEM_UNAVAILABLE");
  }

  const freezeMap = await getActiveAuditFreezeState(tx, [input.itemId]);
  if (freezeMap.has(input.itemId)) {
    throw new StockReceiptError("AUDIT_FROZEN");
  }

  const locations = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "location"
    WHERE "id" = ${input.initialLocationId}
      AND "isActive"
      AND "code" <> 'WITH_GUEST'
    FOR SHARE
  `;
  if (locations.length === 0) {
    throw new StockReceiptError("LOCATION_UNAVAILABLE");
  }

  await tx.$executeRaw`
    INSERT INTO "stock_balance" ("itemId", "locationId", "status", "quantity")
    VALUES (${input.itemId}, ${input.initialLocationId}, 'READY', ${input.quantity})
    ON CONFLICT ("itemId", "locationId", "status")
    DO UPDATE SET "quantity" = "stock_balance"."quantity" + EXCLUDED."quantity"
  `;

  await tx.stockBatch.create({
    data: {
      id: input.requestId,
      itemId: input.itemId,
      initialLocationId: input.initialLocationId,
      quantity: input.quantity,
      createdById: actorId,
      requestHash,
      photos: {
        create: photos.map((photo) => ({ photoKey: photo.key })),
      },
    },
  });

  await recordStockMovement(tx, {
    movementKey: `STOCK-IN-${input.requestId}`,
    itemId: input.itemId,
    movementType: "STOCK_IN",
    fromStatus: "OPENING",
    toStatus: "AVAILABLE",
    quantity: input.quantity,
    referenceId: input.requestId,
    notes: "Penambahan stok masuk",
    createdById: actorId,
  });

  return { id: input.requestId, replayed: false };
}

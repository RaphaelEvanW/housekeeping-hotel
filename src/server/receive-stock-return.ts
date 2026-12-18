import "server-only";

import { createHash } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import type { ReceiveStockReturnInput } from "@/server/receive-stock-return-input";
import { decrementStockBorrowingQuantity } from "@/server/stock-borrowing-quantity";
import { recordStockMovement } from "@/server/stock-audit-freeze";

type StoredReturnPhoto = {
  key: string;
  sha256: string;
};

export class StockReturnError extends Error {
  constructor(
    readonly code:
      | "PHOTOS_REQUIRED"
      | "REQUEST_CONFLICT"
      | "LOCATION_UNAVAILABLE"
      | "QUANTITY_UNAVAILABLE"
      | "VISIT_NOT_FOUND",
  ) {
    super(code);
  }
}

export async function receiveStockReturn(
  tx: Prisma.TransactionClient,
  input: ReceiveStockReturnInput,
  actorId: string,
  photos: readonly StoredReturnPhoto[],
  signatureKey?: string,
  /** SHA-256 of the uploaded signature image, so a replay must carry the same signature. */
  signatureSha256?: string,
) {
  const lines = input.lines.map((line) => ({
    borrowingLineId: line.borrowingLineId,
    quantity: line.quantity,
    condition: line.condition,
    needsCare: line.needsCare || line.condition !== "GOOD",
    locationId: line.locationId ?? input.defaultLocationId,
  }));

  if (lines.some((line) => line.condition !== "GOOD") && photos.length === 0) {
    throw new StockReturnError("PHOTOS_REQUIRED");
  }

  const requestHash = createHash("sha256")
    .update(JSON.stringify({
      operation: "stock-return",
      guestVisitId: input.guestVisitId,
      defaultLocationId: input.defaultLocationId,
      lines,
      photoHashes: photos.map((photo) => photo.sha256),
      signatureSha256: signatureSha256 ?? null,
      signerName: input.signerName ?? null,
    }))
    .digest("hex");

  const lockKey = `return:${input.requestId}`;
  await tx.$queryRaw`
    SELECT 1 AS locked
    FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
  `;

  const existing = await tx.returnBatch.findUnique({
    where: { id: input.requestId },
    select: { id: true, receivedById: true, requestHash: true },
  });

  if (existing) {
    if (existing.receivedById !== actorId || existing.requestHash !== requestHash) {
      throw new StockReturnError("REQUEST_CONFLICT");
    }
    return { id: existing.id, replayed: true };
  }

  const visits = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "guest_visit"
    WHERE "id" = ${input.guestVisitId}
    FOR SHARE
  `;

  if (visits.length === 0) {
    throw new StockReturnError("VISIT_NOT_FOUND");
  }

  const locationIds = [...new Set([
    input.defaultLocationId,
    ...lines.map((line) => line.locationId),
  ])];
  const locations = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "location"
    WHERE "id" = ANY(${locationIds}::text[]) AND "isActive"
    ORDER BY "id"
    FOR SHARE
  `;

  if (locations.length !== locationIds.length) {
    throw new StockReturnError("LOCATION_UNAVAILABLE");
  }

  const quantities = new Map<string, number>();
  for (const line of lines) {
    const previous = quantities.get(line.borrowingLineId) ?? 0;
    quantities.set(line.borrowingLineId, previous + line.quantity);
  }

  const borrowingLineIds = [...quantities.keys()].sort();
  for (const borrowingLineId of borrowingLineIds) {
    const quantity = quantities.get(borrowingLineId)!;
    if (quantity > 2_147_483_647) {
      throw new StockReturnError("QUANTITY_UNAVAILABLE");
    }

    const accepted = await decrementStockBorrowingQuantity(tx, {
      borrowingLineId,
      guestVisitId: input.guestVisitId,
      quantity,
    });
    if (!accepted) {
      throw new StockReturnError("QUANTITY_UNAVAILABLE");
    }
  }

  const borrowed = await tx.stockBorrowingLine.findMany({
    where: { id: { in: borrowingLineIds } },
    select: { id: true, itemId: true },
  });
  const itemIds = new Map(borrowed.map((line) => [line.id, line.itemId]));

  const balances = lines.map((line) => ({
    itemId: itemIds.get(line.borrowingLineId)!,
    locationId: line.locationId,
    status: line.needsCare ? "IN_CARE" : "READY",
    quantity: line.quantity,
  }));

  balances.sort((left, right) =>
    left.itemId.localeCompare(right.itemId)
    || left.locationId.localeCompare(right.locationId)
    || left.status.localeCompare(right.status),
  );

  for (const balance of balances) {
    await tx.$executeRaw`
      INSERT INTO "stock_balance" ("itemId", "locationId", "status", "quantity")
      VALUES (
        ${balance.itemId},
        ${balance.locationId},
        ${balance.status}::"StockBalanceStatus",
        ${balance.quantity}
      )
      ON CONFLICT ("itemId", "locationId", "status")
      DO UPDATE SET "quantity" = "stock_balance"."quantity" + EXCLUDED."quantity"
    `;
  }

  const batch = await tx.returnBatch.create({
    data: {
      id: input.requestId,
      requestHash,
      guestVisitId: input.guestVisitId,
      defaultLocationId: input.defaultLocationId,
      receivedById: actorId,
      signatureKey: signatureKey ?? null,
      signerName: input.signerName ?? null,
      stockLines: {
        create: lines.map((line) => ({
          stockBorrowingLineId: line.borrowingLineId,
          quantity: line.quantity,
          condition: line.condition,
          locationId: line.locationId,
          needsCare: line.needsCare,
        })),
      },
      stockPhotos: {
        create: photos.map((photo) => ({ photoKey: photo.key })),
      },
    },
    select: {
      id: true,
      stockLines: {
        select: {
          id: true,
          stockBorrowingLineId: true,
          locationId: true,
          quantity: true,
          condition: true,
          needsCare: true,
        },
      },
    },
  });

  for (const rl of batch.stockLines) {
    const itemId = itemIds.get(rl.stockBorrowingLineId)!;
    await recordStockMovement(tx, {
      movementKey: `RETURN-${rl.id}`,
      itemId,
      movementType: "RETURN",
      fromStatus: "BORROWED",
      toStatus: rl.needsCare ? "MAINTENANCE" : "AVAILABLE",
      quantity: rl.quantity,
      referenceId: batch.id,
      notes: rl.needsCare
        ? `Pengembalian kondisi ${rl.condition} (masuk maintenance)`
        : "Pengembalian kondisi baik",
      createdById: actorId,
    });

    if (rl.needsCare) {
      await tx.stockMaintenanceEntry.create({
        data: {
          itemId,
          locationId: rl.locationId,
          sourceType: "RETURN",
          stockReturnLineId: rl.id,
          quantity: rl.quantity,
          releasedQuantity: 0,
          status: "IN_MAINTENANCE",
          notes: rl.condition === "GOOD" ? "Otomatis dari pengembalian (perlu maintenance)" : `Otomatis dari pengembalian rusak (${rl.condition})`,
          createdById: actorId,
        },
      });
    }
  }

  return { id: batch.id, replayed: false };
}

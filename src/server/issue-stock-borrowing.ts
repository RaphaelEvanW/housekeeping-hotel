import "server-only";

import { createHash } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import { issueStockBorrowingInputSchema } from "@/server/issue-stock-borrowing-input";
import { findStayingVisitInRoom, lockGuestVisitRoom } from "@/server/guest-visits";
import {
  getActiveAuditFreezeState,
  recordStockMovement,
} from "@/server/stock-audit-freeze";

export class StockBorrowingError extends Error {
  constructor(
    readonly code:
      | "PHOTOS_REQUIRED"
      | "REQUEST_CONFLICT"
      | "VISIT_UNAVAILABLE"
      | "ITEM_UNAVAILABLE"
      | "STOCK_UNAVAILABLE"
      | "AUDIT_RESERVE_EXCEEDED",
  ) {
    super(code);
  }
}

export async function issueStockBorrowing(
  tx: Prisma.TransactionClient,
  rawInput: unknown,
  actorId: string,
  photos: readonly { key: string; sha256: string }[],
  signatureKey?: string,
  /** SHA-256 of the uploaded signature image, so a replay must carry the same signature. */
  signatureSha256?: string,
) {
  const input = issueStockBorrowingInputSchema.parse(rawInput);
  if (photos.length === 0) throw new StockBorrowingError("PHOTOS_REQUIRED");

  const lines = [...input.lines].sort((a, b) => a.itemId.localeCompare(b.itemId));
  const requestHash = createHash("sha256").update(JSON.stringify({
    operation: "stock-borrowing",
    guestVisitId: input.guestVisitId ?? null,
    roomNumber: input.roomNumber?.toLowerCase() ?? null,
    lines,
    photoHashes: photos.map((photo) => photo.sha256),
    signatureSha256: signatureSha256 ?? null,
    signerName: input.signerName ?? null,
  })).digest("hex");

  const lockKey = `borrowing:${input.requestId}`;
  await tx.$queryRaw`
    SELECT 1 AS locked
    FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
  `;

  const existing = await tx.borrowing.findUnique({
    where: { id: input.requestId },
    select: { issuedById: true, requestHash: true },
  });
  if (existing) {
    if (existing.issuedById !== actorId || existing.requestHash !== requestHash) {
      throw new StockBorrowingError("REQUEST_CONFLICT");
    }
    return { id: input.requestId, replayed: true };
  }

  // Room-number entry: borrow against the room's STAYING visit, opening one when the room has none.
  let guestVisitId = input.guestVisitId;
  if (!guestVisitId) {
    const room = input.roomNumber!;
    await lockGuestVisitRoom(tx, room);
    const staying = await findStayingVisitInRoom(tx, { roomNumber: room });
    if (staying) {
      guestVisitId = staying.id;
    } else {
      const opened = await tx.guestVisit.create({
        data: {
          roomNumber: room,
          registrationRequestHash: createHash("sha256")
            .update("auto-visit:" + input.requestId)
            .digest("hex"),
          status: "STAYING",
          isDuplicate: false,
          createdById: actorId,
          updatedById: actorId,
        },
        select: { id: true },
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "GUEST_VISIT_REGISTERED",
          entityType: "GUEST_VISIT",
          entityId: opened.id,
          newValues: { roomNumber: room, status: "STAYING", isDuplicate: false, via: "BORROWING" },
        },
      });
      guestVisitId = opened.id;
    }
  }

  const [visit] = await tx.$queryRaw<{
    primaryGuestName: string;
    roomNumber: string;
    status: string;
  }[]>`
    SELECT COALESCE("primaryGuestName", 'Kamar ' || "roomNumber") AS "primaryGuestName", "roomNumber", "status"
    FROM "guest_visit"
    WHERE "id" = ${guestVisitId}
    FOR SHARE
  `;
  if (!visit || visit.status !== "STAYING") {
    throw new StockBorrowingError("VISIT_UNAVAILABLE");
  }

  const itemIds = lines.map((line) => line.itemId);
  const items = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "item"
    WHERE "id" = ANY(${itemIds}::text[]) AND "isActive"
    ORDER BY "id"
    FOR SHARE
  `;
  if (items.length !== itemIds.length) {
    throw new StockBorrowingError("ITEM_UNAVAILABLE");
  }

  // Enforce reserve stock cap for any item currently frozen in an ACTIVE audit.
  const freezeMap = await getActiveAuditFreezeState(tx, itemIds);
  for (const line of lines) {
    const freeze = freezeMap.get(line.itemId);
    if (freeze && line.quantity > freeze.availableReserve) {
      throw new StockBorrowingError("AUDIT_RESERVE_EXCEEDED");
    }
  }

  const balances = await tx.$queryRaw<{
    itemId: string;
    locationId: string;
    quantity: number;
  }[]>`
    SELECT s."itemId", s."locationId", s."quantity"
    FROM "stock_balance" s
    JOIN "location" l ON l."id" = s."locationId"
    WHERE s."itemId" = ANY(${itemIds}::text[])
      AND s."status" = 'READY'
      AND s."quantity" > 0
      AND l."isActive"
      AND l."code" <> 'WITH_GUEST'
    ORDER BY s."itemId", s."locationId"
    FOR UPDATE OF s
  `;

  const issuedLines: Prisma.StockBorrowingLineCreateWithoutBorrowingInput[] = [];

  for (const line of lines) {
    let remaining = line.quantity;
    const allocations: { locationId: string; quantity: number }[] = [];

    for (const balance of balances.filter((row) => row.itemId === line.itemId)) {
      const quantity = Math.min(remaining, balance.quantity);
      if (quantity === 0) continue;

      await tx.stockBalance.update({
        where: {
          itemId_locationId_status: {
            itemId: line.itemId,
            locationId: balance.locationId,
            status: "READY",
          },
        },
        data: { quantity: { decrement: quantity } },
      });
      allocations.push({ locationId: balance.locationId, quantity });
      remaining -= quantity;
    }

    if (remaining > 0) throw new StockBorrowingError("STOCK_UNAVAILABLE");

    issuedLines.push({
      item: { connect: { id: line.itemId } },
      issuedQuantity: line.quantity,
      outstandingQuantity: line.quantity,
      allocations: {
        create: allocations.map(({ locationId, quantity }) => ({
          quantity,
          location: { connect: { id: locationId } },
        })),
      },
    });
  }

  const created = await tx.borrowing.create({
    data: {
      id: input.requestId,
      guestVisitId,
      requestHash,
      primaryGuestNameSnapshot: visit.primaryGuestName,
      roomNumberSnapshot: visit.roomNumber,
      issuedById: actorId,
      signatureKey: signatureKey ?? null,
      signerName: input.signerName ?? null,
      stockLines: { create: issuedLines },
      stockPhotos: { create: photos.map((photo) => ({ photoKey: photo.key })) },
    },
    select: {
      id: true,
      stockLines: { select: { id: true, itemId: true, issuedQuantity: true } },
    },
  });

  for (const sl of created.stockLines) {
    await recordStockMovement(tx, {
      movementKey: `BORROW-${sl.id}`,
      itemId: sl.itemId,
      movementType: "BORROW",
      fromStatus: "AVAILABLE",
      toStatus: "BORROWED",
      quantity: sl.issuedQuantity,
      referenceId: created.id,
      notes: `Dipinjam kamar ${visit.roomNumber} (${visit.primaryGuestName})`,
      createdById: actorId,
    });
  }

  return { id: input.requestId, replayed: false };
}

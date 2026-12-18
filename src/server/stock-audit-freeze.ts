import "server-only";

import type {
  Prisma,
  StockMovementStatus,
  StockMovementType,
} from "@/generated/prisma/client";

export type ActiveAuditFreezeInfo = {
  auditId: string;
  sessionCode: string;
  scopeItemId: string;
  snapshotAt: Date;
  reservedQty: number;
  liveInQty: number;
  liveOutQty: number;
  availableReserve: number;
};

type DbLike = Pick<Prisma.TransactionClient, "$queryRaw" | "stockMovement">;

/**
 * Returns active audit freeze & reserve availability for the given items.
 * An item is frozen whenever it belongs to an ACTIVE StockAudit with isInScope = true.
 */
export async function getActiveAuditFreezeState(
  tx: DbLike,
  itemIds: readonly string[],
): Promise<Map<string, ActiveAuditFreezeInfo>> {
  const uniqueIds = [...new Set(itemIds)];
  if (uniqueIds.length === 0) return new Map();

  type FreezeRow = {
    itemId: string;
    auditId: string;
    sessionCode: string;
    scopeItemId: string;
    snapshotAt: Date;
    reservedQty: number;
    liveInQty: bigint;
    liveOutQty: bigint;
  };

  const rows = await tx.$queryRaw<FreezeRow[]>`
    SELECT
      si."itemId",
      a."id" AS "auditId",
      a."sessionCode",
      si."id" AS "scopeItemId",
      COALESCE(a."snapshotAt", a."startedAt", a."createdAt") AS "snapshotAt",
      si."reservedQty",
      COALESCE((
        SELECT SUM(m."quantity")
        FROM "stock_movement" m
        WHERE m."itemId" = si."itemId"
          AND m."toStatus" = 'AVAILABLE'
          AND m."createdAt" > COALESCE(a."snapshotAt", a."startedAt", a."createdAt")
      ), 0) AS "liveInQty",
      COALESCE((
        SELECT SUM(m."quantity")
        FROM "stock_movement" m
        WHERE m."itemId" = si."itemId"
          AND m."fromStatus" = 'AVAILABLE'
          AND m."createdAt" > COALESCE(a."snapshotAt", a."startedAt", a."createdAt")
      ), 0) AS "liveOutQty"
    FROM "stock_audit_scope_item" si
    JOIN "stock_audit" a ON a."id" = si."auditId"
    WHERE si."itemId" = ANY(${uniqueIds}::text[])
      AND si."isInScope" = true
      AND a."status" = 'ACTIVE'
  `;

  const result = new Map<string, ActiveAuditFreezeInfo>();
  for (const row of rows) {
    const liveInQty = Number(row.liveInQty);
    const liveOutQty = Number(row.liveOutQty);
    const availableReserve = Math.max(0, row.reservedQty - liveOutQty + liveInQty);
    result.set(row.itemId, {
      auditId: row.auditId,
      sessionCode: row.sessionCode,
      scopeItemId: row.scopeItemId,
      snapshotAt: row.snapshotAt,
      reservedQty: row.reservedQty,
      liveInQty,
      liveOutQty,
      availableReserve,
    });
  }
  return result;
}

export async function recordStockMovement(
  tx: Prisma.TransactionClient,
  input: {
    movementKey?: string;
    itemId: string;
    movementType: StockMovementType;
    fromStatus: StockMovementStatus;
    toStatus: StockMovementStatus;
    quantity: number;
    referenceId?: string | null;
    notes?: string | null;
    createdById: string;
  },
) {
  if (input.quantity <= 0) return;

  if (input.movementKey) {
    const existing = await tx.stockMovement.findUnique({
      where: { movementKey: input.movementKey },
      select: { id: true },
    });
    if (existing) return;
  }

  await tx.stockMovement.create({
    data: {
      movementKey: input.movementKey ?? null,
      itemId: input.itemId,
      movementType: input.movementType,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      quantity: input.quantity,
      referenceId: input.referenceId ?? null,
      notes: input.notes ?? null,
      createdById: input.createdById,
    },
  });
}

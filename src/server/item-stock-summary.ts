import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { Department } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { getActiveAuditFreezeState } from "@/server/stock-audit-freeze";

type DbLike = Pick<Prisma.TransactionClient, "$queryRaw" | "stockMovement">;

export type ItemStockSummary = {
  ready: number;
  borrowed: number;
  inCare: number;
  pendingVerification: number;
  missing: number;
  lost: number;
  retired: number;
  isAuditFrozen?: boolean;
  auditReservedQty?: number;
  auditAvailableReserve?: number;
};

type SummaryRow = {
  id: string;
  ready: bigint;
  borrowed: bigint;
  inCare: bigint;
  pendingVerification: bigint;
  missing: bigint;
  lost: bigint;
  retired: bigint;
};

export async function getItemStockSummaries(
  itemIds: string[],
  departments: readonly Department[] = ["HK", "FB"],
  /** Pass the open transaction to read the same snapshot the caller writes in. */
  client: DbLike = db,
) {
  if (itemIds.length === 0) return new Map<string, ItemStockSummary>();

  const [rows, freezeMap] = await Promise.all([
    client.$queryRaw<SummaryRow[]>`
      WITH balances AS (
        SELECT s."itemId",
          SUM(s.quantity) FILTER (
            WHERE s.status = 'READY' AND l."isActive" AND l.code <> 'WITH_GUEST'
          ) AS ready,
          SUM(s.quantity) FILTER (WHERE s.status = 'IN_CARE') AS "inCare",
          SUM(s.quantity) FILTER (
            WHERE s.status = 'PENDING_VERIFICATION'
          ) AS "pendingVerification",
          SUM(s.quantity) FILTER (WHERE s.status = 'MISSING') AS missing,
          SUM(s.quantity) FILTER (WHERE s.status = 'LOST') AS lost,
          SUM(s.quantity) FILTER (WHERE s.status = 'RETIRED') AS retired
        FROM stock_balance s
        JOIN location l ON l.id = s."locationId"
        WHERE s."itemId" = ANY(${itemIds}::text[])
        GROUP BY s."itemId"
      ), loans AS (
        SELECT "itemId", SUM("outstandingQuantity") AS borrowed
        FROM stock_borrowing_line
        WHERE "itemId" = ANY(${itemIds}::text[])
        GROUP BY "itemId"
      )
      SELECT i.id,
        CASE WHEN i."isActive" THEN COALESCE(b.ready, 0) ELSE 0 END AS ready,
        COALESCE(loans.borrowed, 0) AS borrowed,
        COALESCE(b."inCare", 0) AS "inCare",
        COALESCE(b."pendingVerification", 0) AS "pendingVerification",
        COALESCE(b.missing, 0) AS missing,
        COALESCE(b.lost, 0) AS lost,
        COALESCE(b.retired, 0) AS retired
      FROM item i
      LEFT JOIN balances b ON b."itemId" = i.id
      LEFT JOIN loans ON loans."itemId" = i.id
      WHERE i.id = ANY(${itemIds}::text[])
        AND i.department::text = ANY(${[...departments]}::text[])
    `,
    getActiveAuditFreezeState(client, itemIds),
  ]);

  return new Map(rows.map((row) => {
    const freeze = freezeMap.get(row.id);
    return [row.id, {
      ready: Number(row.ready),
      borrowed: Number(row.borrowed),
      inCare: Number(row.inCare),
      pendingVerification: Number(row.pendingVerification),
      missing: Number(row.missing),
      lost: Number(row.lost),
      retired: Number(row.retired),
      isAuditFrozen: Boolean(freeze),
      auditReservedQty: freeze?.reservedQty ?? 0,
      auditAvailableReserve: freeze?.availableReserve ?? 0,
    }];
  }));
}

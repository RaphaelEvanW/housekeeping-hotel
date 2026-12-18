import "server-only";

import type { Department } from "@/generated/prisma/enums";
import { db } from "@/server/db";

type QuantityRecord = {
  ready: bigint;
  inCare: bigint;
  pendingVerification: bigint;
  missing: bigint;
  lost: bigint;
  retired: bigint;
  balanceTotal: bigint;
};

const ALL_DEPARTMENTS: readonly Department[] = ["HK", "FB"];
const ACTIVITY_LIMIT = 5;
const AUDIT_LIMIT = 5;

/**
 * Dashboard counts come from the quantity stock model (stock_balance and
 * stock_borrowing_line). `ready` uses the same definition as the inventory
 * cards: READY stock in an active, non-guest location of an active item.
 * Only items in the caller's departments are counted.
 */
export async function getDashboardSummary(
  departments: readonly Department[] = ALL_DEPARTMENTS,
  options: { includeActivity?: boolean } = {},
) {
  const scope = [...departments];
  const itemScope = { department: { in: scope } };

  const [[balances], [loans], [legacy], activeAudits, frozenItems, movements] =
    await Promise.all([
      db.$queryRaw<QuantityRecord[]>`
        SELECT
          COALESCE(SUM(s.quantity) FILTER (
            WHERE s.status = 'READY' AND l."isActive" AND l.code <> 'WITH_GUEST' AND i."isActive"
          ), 0) AS ready,
          COALESCE(SUM(s.quantity) FILTER (WHERE s.status = 'IN_CARE'), 0) AS "inCare",
          COALESCE(SUM(s.quantity) FILTER (WHERE s.status = 'PENDING_VERIFICATION'), 0) AS "pendingVerification",
          COALESCE(SUM(s.quantity) FILTER (WHERE s.status = 'MISSING'), 0) AS missing,
          COALESCE(SUM(s.quantity) FILTER (WHERE s.status = 'LOST'), 0) AS lost,
          COALESCE(SUM(s.quantity) FILTER (WHERE s.status = 'RETIRED'), 0) AS retired,
          COALESCE(SUM(s.quantity), 0) AS "balanceTotal"
        FROM stock_balance s
        JOIN item i ON i.id = s."itemId"
        JOIN location l ON l.id = s."locationId"
        WHERE i.department::text = ANY(${scope}::text[])
      `,
      db.$queryRaw<{ borrowed: bigint }[]>`
        SELECT COALESCE(SUM(line."outstandingQuantity"), 0) AS borrowed
        FROM stock_borrowing_line line
        JOIN item i ON i.id = line."itemId"
        WHERE i.department::text = ANY(${scope}::text[])
      `,
      // Pre-quantity unit borrowings may still be open; keep them visible.
      // Lines already copied into stock_borrowing_line are counted there, not here.
      db.$queryRaw<{ units: bigint }[]>`
        SELECT COUNT(*) AS units
        FROM borrowing_line line
        JOIN item_unit u ON u.id = line."unitId"
        JOIN item i ON i.id = u."itemId"
        WHERE line.status = 'OUTSTANDING'
          AND i.department::text = ANY(${scope}::text[])
          AND NOT EXISTS (
            SELECT 1 FROM stock_borrowing_line sl
            WHERE sl."borrowingId" = line."borrowingId" AND sl."itemId" = u."itemId"
          )
      `,
      db.stockAudit.findMany({
        where: { status: "ACTIVE", department: { in: scope } },
        orderBy: { startedAt: "desc" },
        take: AUDIT_LIMIT,
        select: {
          id: true,
          sessionCode: true,
          department: true,
          auditDate: true,
          _count: { select: { scopeItems: { where: { isInScope: true } } } },
        },
      }),
      db.stockAuditScopeItem.count({
        where: {
          isInScope: true,
          audit: { status: "ACTIVE", department: { in: scope } },
        },
      }),
      options.includeActivity
        ? db.stockMovement.findMany({
            where: { item: itemScope },
            orderBy: { createdAt: "desc" },
            take: ACTIVITY_LIMIT,
            select: {
              id: true,
              movementType: true,
              quantity: true,
              createdAt: true,
              item: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
    ]);

  const borrowed = Number(loans.borrowed);

  return {
    inventory: {
      registeredQuantity: Number(balances.balanceTotal) + borrowed,
      ready: Number(balances.ready),
      borrowed,
      inCare: Number(balances.inCare),
      pendingVerification: Number(balances.pendingVerification),
      missing: Number(balances.missing),
      lost: Number(balances.lost),
      retired: Number(balances.retired),
    },
    legacyOutstandingUnits: Number(legacy.units),
    audits: {
      frozenItems,
      active: activeAudits.map((audit) => ({
        id: audit.id,
        sessionCode: audit.sessionCode,
        department: audit.department,
        auditDate: audit.auditDate,
        itemCount: audit._count.scopeItems,
      })),
    },
    recentMovements: movements.map((movement) => ({
      id: movement.id,
      type: movement.movementType,
      quantity: movement.quantity,
      createdAt: movement.createdAt,
      itemName: movement.item.name,
    })),
  };
}

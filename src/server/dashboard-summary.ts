import "server-only";

import { db } from "@/server/db";

type SummaryRecord = {
  registeredUnits: bigint;
  readyUnits: bigint;
  retiredUnits: bigint;
  onHoldUnits: bigint;
  pendingInspectionUnits: bigint;
  pendingVerificationUnits: bigint;
  missingUnits: bigint;
  lostUnits: bigint;
  outstandingUnits: bigint;
};

export async function getDashboardSummary() {
  const [summary] = await db.$queryRaw<SummaryRecord[]>`
    WITH units AS (
      SELECT u.lifecycle, u.custody, u.readiness, u."lossState",
        i."isActive" AS "itemActive",
        EXISTS (
          SELECT 1 FROM borrowing_line line
          WHERE line."unitId" = u.id AND line.status = 'OUTSTANDING'
        ) AS outstanding
      FROM item_unit u
      INNER JOIN item i ON i.id = u."itemId"
    )
    SELECT
      COUNT(*) AS "registeredUnits",
      COUNT(*) FILTER (WHERE lifecycle = 'ACTIVE' AND "itemActive"
        AND custody = 'HOUSEKEEPING' AND readiness = 'CLEAR'
        AND "lossState" = 'NONE' AND NOT outstanding) AS "readyUnits",
      COUNT(*) FILTER (WHERE lifecycle = 'RETIRED') AS "retiredUnits",
      COUNT(*) FILTER (WHERE lifecycle = 'ACTIVE' AND readiness = 'ON_HOLD') AS "onHoldUnits",
      COUNT(*) FILTER (WHERE lifecycle = 'ACTIVE'
        AND readiness = 'PENDING_INSPECTION') AS "pendingInspectionUnits",
      COUNT(*) FILTER (WHERE lifecycle = 'ACTIVE'
        AND readiness = 'PENDING_VERIFICATION') AS "pendingVerificationUnits",
      COUNT(*) FILTER (WHERE lifecycle = 'ACTIVE'
        AND "lossState" = 'MISSING') AS "missingUnits",
      COUNT(*) FILTER (WHERE lifecycle = 'ACTIVE'
        AND "lossState" = 'LOST') AS "lostUnits",
      COUNT(*) FILTER (WHERE outstanding) AS "outstandingUnits"
    FROM units
  `;

  return {
    inventory: {
      registeredUnits: Number(summary.registeredUnits),
      readyUnits: Number(summary.readyUnits),
      retiredUnits: Number(summary.retiredUnits),
      onHoldUnits: Number(summary.onHoldUnits),
      pendingInspectionUnits: Number(summary.pendingInspectionUnits),
      pendingVerificationUnits: Number(summary.pendingVerificationUnits),
      missingUnits: Number(summary.missingUnits),
      lostUnits: Number(summary.lostUnits),
    },
    borrowings: { outstandingUnits: Number(summary.outstandingUnits) },
  };
}

import "server-only";

import { Prisma, type ItemUnit } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { listStockMissingReportsInputSchema } from "@/server/list-stock-missing-reports-input";
import { STOCK_MISSING_ACTION } from "@/server/report-stock-missing";

type ReportRow = Pick<
  ItemUnit,
  | "lifecycle"
  | "custody"
  | "condition"
  | "readiness"
  | "lossState"
  | "updatedAt"
  | "locationId"
> & {
  id: string;
  notes: string | null;
  recordedAt: Date;
  reporterId: string;
  reporterName: string;
  status: "MISSING" | "LOST" | "RECOVERED";
  confirmationId: string | null;
  recoveryId: string | null;
  recoveredAt: string | null;
  unitId: string;
  unitNumber: number;
  unitName: string | null;
  serialNumber: string | null;
  itemId: string;
  itemName: string;
  itemActive: boolean;
  locationName: string | null;
  locationCode: string | null;
};

export async function listStockMissingReports(rawInput: unknown) {
  const input = listStockMissingReportsInputSchema.parse(rawInput);
  const conditions: Prisma.Sql[] = [
    Prisma.sql`e.action = ${STOCK_MISSING_ACTION}`,
    Prisma.sql`e."entityType" = 'ITEM_UNIT'`,
  ];

  if (input.q) {
    const pattern = `%${input.q.replace(/[\\%_]/gu, "\\$&")}%`;
    conditions.push(Prisma.sql`(
      i.name ILIKE ${pattern}
      OR u.name ILIKE ${pattern}
      OR u."serialNumber" ILIKE ${pattern}
      OR (
        'HK-' || LPAD(
          u."unitNumber"::text,
          GREATEST(6, LENGTH(u."unitNumber"::text)),
          '0'
        )
      ) ILIKE ${pattern}
    )`);
  }

  const source = Prisma.sql`
    SELECT
      e.id,
      e.reason AS notes,
      e."createdAt" AS "recordedAt",
      actor.id AS "reporterId",
      actor.name AS "reporterName",
      CASE
        WHEN recovery.id IS NOT NULL THEN 'RECOVERED'
        WHEN confirmation.id IS NOT NULL THEN 'LOST'
        ELSE 'MISSING'
      END AS status,
      confirmation.id AS "confirmationId",
      recovery.id AS "recoveryId",
      recovery."occurredAt" AS "recoveredAt",
      u.id AS "unitId",
      u."unitNumber",
      u.name AS "unitName",
      u."serialNumber",
      u.lifecycle,
      u.custody,
      u.condition,
      u.readiness,
      u."lossState",
      u."updatedAt",
      u."locationId",
      location.name AS "locationName",
      location.code AS "locationCode",
      i.id AS "itemId",
      i.name AS "itemName",
      i."isActive" AS "itemActive"
    FROM audit_event e
    INNER JOIN item_unit u ON u.id = e."entityId"
    INNER JOIN item i ON i.id = u."itemId"
    INNER JOIN "user" actor ON actor.id = e."actorId"
    LEFT JOIN location ON location.id = u."locationId"
    LEFT JOIN LATERAL (
      SELECT c.id
      FROM audit_event c
      WHERE c.action = 'ITEM_UNIT_LOST_CONFIRMED'
        AND c."entityType" = 'ITEM_UNIT'
        AND c."entityId" = u.id
        AND c."newValues"->>'missingReportId' = e.id
      ORDER BY c."createdAt" DESC, c.id DESC
      LIMIT 1
    ) confirmation ON TRUE
    LEFT JOIN LATERAL (
      SELECT r.id, r."newValues"->>'occurredAt' AS "occurredAt"
      FROM audit_event r
      WHERE r.action = 'ITEM_UNIT_PHYSICALLY_RECOVERED'
        AND r."entityType" = 'ITEM_UNIT'
        AND r."entityId" = u.id
        AND r."newValues"->>'missingReportId' = e.id
      ORDER BY r."createdAt" DESC, r.id DESC
      LIMIT 1
    ) recovery ON TRUE
    WHERE ${Prisma.join(conditions, " AND ")}
  `;

  const statusFilter = input.status === "ALL"
    ? Prisma.sql`TRUE`
    : Prisma.sql`reports.status = ${input.status}`;

  return db.$transaction(async tx => {
    const counts = await tx.$queryRaw<{ total: bigint }[]>(Prisma.sql`
      SELECT COUNT(*) AS total
      FROM (${source}) reports
      WHERE ${statusFilter}
    `);
    const rows = await tx.$queryRaw<ReportRow[]>(Prisma.sql`
      SELECT reports.*
      FROM (${source}) reports
      WHERE ${statusFilter}
      ORDER BY reports."recordedAt" DESC, reports.id DESC
      LIMIT ${input.pageSize}
      OFFSET ${(input.page - 1) * input.pageSize}
    `);
    const total = Number(counts[0]?.total ?? 0);

    return {
      reports: rows.map(row => ({
        id: row.id,
        notes: row.notes,
        recordedAt: row.recordedAt,
        recordedBy: { id: row.reporterId, name: row.reporterName },
        status: row.status,
        lossConfirmationId: row.confirmationId,
        recovery: row.recoveryId ? {
          id: row.recoveryId,
          occurredAt: row.recoveredAt,
        } : null,
        unit: {
          id: row.unitId,
          unitCode: `HK-${String(row.unitNumber).padStart(6, "0")}`,
          name: row.unitName,
          serialNumber: row.serialNumber,
          lifecycle: row.lifecycle,
          custody: row.custody,
          condition: row.condition,
          readiness: row.readiness,
          lossState: row.lossState,
          updatedAt: row.updatedAt,
          location: row.locationId ? {
            id: row.locationId,
            name: row.locationName,
            code: row.locationCode,
          } : null,
          item: {
            id: row.itemId,
            name: row.itemName,
            isActive: row.itemActive,
          },
        },
      })),
      pagination: {
        page: input.page,
        pageSize: input.pageSize,
        total,
        totalPages: Math.ceil(total / input.pageSize),
        hasNextPage: input.page * input.pageSize < total,
      },
    };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
}

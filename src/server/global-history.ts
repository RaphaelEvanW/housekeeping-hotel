import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { HistoryRow } from "@/lib/global-history-view";
import { db } from "@/server/db";
import { historyDateBounds, globalHistoryInputSchema } from "@/server/global-history-input";

const activityActions = {
  BORROWING: ["BORROWING_ISSUED"],
  RETURN: ["BORROWING_RETURNED"],
  LOSS: [
    "BORROWING_LOSS_REPORTED",
    "BORROWING_LOSS_APPROVED",
    "BORROWING_LOSS_REJECTED",
    "BORROWING_LOSS_CANCELLED",
    "BORROWING_PHYSICALLY_RECOVERED",
    "BORROWING_COMPENSATION_PROPOSED",
    "BORROWING_COMPENSATION_APPROVED",
    "BORROWING_COMPENSATION_REJECTED",
    "BORROWING_REPLACEMENT_PROPOSED",
    "BORROWING_REPLACEMENT_APPROVED",
    "BORROWING_REPLACEMENT_REJECTED",
    "BORROWING_WRITE_OFF_PROPOSED",
    "BORROWING_WRITE_OFF_APPROVED",
    "BORROWING_WRITE_OFF_REJECTED",
    "ITEM_UNIT_MISSING_REPORTED",
    "ITEM_UNIT_LOST_CONFIRMED",
    "ITEM_UNIT_PHYSICALLY_RECOVERED",
  ],
  MAINTENANCE: [
    "ITEM_UNIT_DAMAGE_REPORTED",
    "ITEM_UNIT_CONDITION_UPDATED",
    "ITEM_UNIT_VERIFIED",
    "ITEM_UNIT_SENT_TO_ENGINEERING",
    "ITEM_UNIT_MAINTENANCE_COMPLETED",
    "ITEM_UNIT_RECEIVED_FROM_ENGINEERING",
  ],
  INVENTORY: ["STOCK_UNIT_CREATED", "ITEM_UNIT_DETAILS_UPDATED", "ITEM_UNIT_RETIRED"],
} as const;

type HistoryRecord = {
  id: string;
  action: string;
  createdAt: Date;
  actorName: string;
  unitId: string;
  itemId: string;
  itemName: string;
  unitName: string | null;
  serialNumber: string | null;
  unitNumber: number;
  guestVisitId: string | null;
  lossReportId: string | null;
  handoverId: string | null;
  maintenanceHandoverId: string | null;
};

function detailFor(row: HistoryRecord): HistoryRow["detail"] {
  const value = row.action.startsWith("BORROWING_")
    ? row.action.startsWith("BORROWING_LOSS_") ||
      row.action.startsWith("BORROWING_PHYSICALLY_") ||
      row.action.startsWith("BORROWING_COMPENSATION_") ||
      row.action.startsWith("BORROWING_REPLACEMENT_") ||
      row.action.startsWith("BORROWING_WRITE_OFF_")
      ? row.lossReportId
      : row.guestVisitId
    : row.action === "ITEM_UNIT_SENT_TO_ENGINEERING"
      ? row.id
      : row.action === "ITEM_UNIT_VERIFIED"
        ? row.maintenanceHandoverId
        : row.handoverId;
  const parsedId = value ? /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value) : false;

  if (!parsedId) return null;
  if (row.action === "BORROWING_ISSUED" || row.action === "BORROWING_RETURNED") {
    return { type: "guest", id: value! };
  }
  if (row.action.startsWith("BORROWING_")) return { type: "loss", id: value! };
  return { type: "maintenance", id: value! };
}

export async function listGlobalHistory(rawInput: unknown) {
  const input = globalHistoryInputSchema.parse(rawInput);
  const actions = input.activity === "ALL"
    ? Object.values(activityActions).flat()
    : activityActions[input.activity];
  const { from, toExclusive } = historyDateBounds(input.from, input.to);
  const conditions: Prisma.Sql[] = [
    Prisma.sql`e."entityType" = 'ITEM_UNIT'`,
      Prisma.sql`e.action IN (${Prisma.join([...actions])})`,
  ];

  if (input.q) {
    const pattern = `%${input.q.replace(/[\\%_]/gu, "\\$&")}%`;
    conditions.push(Prisma.sql`(
      i.name ILIKE ${pattern}
      OR u.name ILIKE ${pattern}
      OR u."serialNumber" ILIKE ${pattern}
      OR ('HK-' || LPAD(u."unitNumber"::text, GREATEST(6, LENGTH(u."unitNumber"::text)), '0')) ILIKE ${pattern}
    )`);
  }
  if (from) conditions.push(Prisma.sql`e."createdAt" >= ${from}`);
  if (toExclusive) conditions.push(Prisma.sql`e."createdAt" < ${toExclusive}`);

  const where = Prisma.join(conditions, " AND ");
  const offset = (input.page - 1) * input.pageSize;

  return db.$transaction(async (tx) => {
    const [countRows, records] = await Promise.all([
      tx.$queryRaw<{ total: bigint }[]>(Prisma.sql`
        SELECT COUNT(*) AS total
        FROM audit_event e
        INNER JOIN item_unit u ON u.id = e."entityId"
        INNER JOIN item i ON i.id = u."itemId"
        INNER JOIN "user" actor ON actor.id = e."actorId"
        WHERE ${where}
      `),
      tx.$queryRaw<HistoryRecord[]>(Prisma.sql`
        SELECT
          e.id,
          e.action,
          e."createdAt",
          actor.name AS "actorName",
          u.id AS "unitId",
          u."itemId",
          i.name AS "itemName",
          u.name AS "unitName",
          u."serialNumber",
          u."unitNumber",
          e."newValues"->>'guestVisitId' AS "guestVisitId",
          e."newValues"->>'lossReportId' AS "lossReportId",
          e."newValues"->>'handoverId' AS "handoverId",
          e."newValues"->>'maintenanceHandoverId' AS "maintenanceHandoverId"
        FROM audit_event e
        INNER JOIN item_unit u ON u.id = e."entityId"
        INNER JOIN item i ON i.id = u."itemId"
        INNER JOIN "user" actor ON actor.id = e."actorId"
        WHERE ${where}
        ORDER BY e."createdAt" DESC, e.id DESC
        LIMIT ${input.pageSize} OFFSET ${offset}
      `),
    ]);
    const total = Number(countRows[0]?.total ?? BigInt(0));
    const rows: HistoryRow[] = records.map((row) => ({
      id: row.id,
      action: row.action,
      createdAt: row.createdAt.toISOString(),
      actorName: row.actorName,
      unit: {
        id: row.unitId,
        itemId: row.itemId,
        itemName: row.itemName,
        name: row.unitName,
        serialNumber: row.serialNumber,
        unitCode: `HK-${String(row.unitNumber).padStart(6, "0")}`,
      },
      detail: detailFor(row),
    }));

    return {
      filters: { q: input.q, activity: input.activity, from: input.from, to: input.to },
      rows,
      pagination: {
        page: input.page,
        pageSize: input.pageSize,
        total,
        totalPages: Math.ceil(total / input.pageSize),
        hasNextPage: offset + rows.length < total,
      },
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

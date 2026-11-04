import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { db } from "@/server/db";
import { listItemsInputSchema } from "@/server/list-items-input";
import type { MaintenanceStatus } from "@/lib/maintenance-workflow";

export const maintenanceListInputSchema = listItemsInputSchema.extend({
  status: z.enum(["MAINTENANCE", "WORK_COMPLETED", "WAITING_VERIFICATION", "DONE", "ALL"]).default("ALL"),
}).strict();
export type MaintenanceRow = {
  id: string; unitId: string; unitNumber: number; unitName: string | null; serialNumber: string | null;
  itemId: string; itemName: string; startedAt: Date; recordedBy: string;
  completedId: string | null; receiptId: string | null; verificationId: string | null;
  verificationResult: string | null; status: MaintenanceStatus; latest: boolean;
};
function cycleRows() {
  return Prisma.sql`WITH cycles AS (
    SELECT h.id, u.id AS "unitId", u."unitNumber", u.name AS "unitName", u."serialNumber",
      i.id AS "itemId", i.name AS "itemName", h."createdAt" AS "startedAt", a.name AS "recordedBy",
      c.id AS "completedId", r.id AS "receiptId", v.id AS "verificationId",
      v."newValues"->>'result' AS "verificationResult", (n.id IS NULL) AS latest,
      CASE WHEN r.id IS NOT NULL AND v."newValues"->>'result'='FIT_FOR_USE' THEN 'DONE'
        WHEN r.id IS NOT NULL THEN 'WAITING_VERIFICATION'
        WHEN c.id IS NOT NULL THEN 'WORK_COMPLETED' ELSE 'MAINTENANCE' END AS status
    FROM audit_event h JOIN item_unit u ON u.id=h."entityId"
    JOIN item i ON i.id=u."itemId" JOIN "user" a ON a.id=h."actorId"
    LEFT JOIN LATERAL (
      SELECT x.id,x."createdAt" FROM audit_event x
      WHERE x."entityType"='ITEM_UNIT' AND x."entityId"=u.id AND x.action='ITEM_UNIT_SENT_TO_ENGINEERING'
        AND (x."createdAt",x.id)>(h."createdAt",h.id)
      ORDER BY x."createdAt",x.id LIMIT 1
    ) n ON true
    LEFT JOIN LATERAL (
      SELECT x.id FROM audit_event x WHERE x."entityType"='ITEM_UNIT' AND x."entityId"=u.id
        AND x.action='ITEM_UNIT_MAINTENANCE_COMPLETED' AND x."newValues"->>'handoverId'=h.id
      ORDER BY x."createdAt" DESC,x.id DESC LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
      SELECT x.id,x."createdAt" FROM audit_event x WHERE x."entityType"='ITEM_UNIT' AND x."entityId"=u.id
        AND x.action='ITEM_UNIT_RECEIVED_FROM_ENGINEERING' AND x."newValues"->>'handoverId'=h.id
      ORDER BY x."createdAt" DESC,x.id DESC LIMIT 1
    ) r ON true
    LEFT JOIN LATERAL (
      SELECT x.id,x."newValues" FROM audit_event x WHERE x."entityType"='ITEM_UNIT' AND x."entityId"=u.id
        AND x.action='ITEM_UNIT_VERIFIED' AND r.id IS NOT NULL AND (
          x."newValues"->>'maintenanceHandoverId'=h.id OR (
            x."newValues"->>'maintenanceHandoverId' IS NULL AND x."createdAt">=r."createdAt"
            AND (n.id IS NULL OR x."createdAt"<n."createdAt")
          )
        )
      ORDER BY CASE WHEN x."newValues"->>'result'='FIT_FOR_USE' THEN 0 ELSE 1 END,
        x."createdAt" DESC,x.id DESC LIMIT 1
    ) v ON true
    WHERE h."entityType"='ITEM_UNIT' AND h.action='ITEM_UNIT_SENT_TO_ENGINEERING'
  )`;
}
export async function listMaintenance(rawInput: unknown) {
  const { q, status, page, pageSize } = maintenanceListInputSchema.parse(rawInput);
  const pattern = "%" + q.replace(/[\\%_]/gu, "\\$&") + "%";
  const where = Prisma.sql`WHERE (${status}='ALL' OR status=${status})
    AND (${q}='' OR "unitName" ILIKE ${pattern} OR "itemName" ILIKE ${pattern}
      OR "serialNumber" ILIKE ${pattern} OR ('HK-'||LPAD("unitNumber"::text,6,'0')) ILIKE ${pattern})`;
  const rows = await db.$queryRaw<({ total: number } & (MaintenanceRow | { id: null }))[]>`
    ${cycleRows()},
    matching AS MATERIALIZED (SELECT * FROM cycles ${where})
    SELECT totals.total, page.*
    FROM (SELECT COUNT(*)::integer AS total FROM matching) totals
    LEFT JOIN LATERAL (
      SELECT * FROM matching
      ORDER BY "startedAt" DESC, id DESC
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ) page ON true
    ORDER BY page."startedAt" DESC, page.id DESC
  `;
  const maintenance: MaintenanceRow[] = [];
  let total = 0;
  for (const { total: count, ...row } of rows) {
    total = count;
    if (row.id !== null) maintenance.push(row);
  }
  return { maintenance, pagination: { page, pageSize, total,
    totalPages: Math.ceil(total / pageSize), hasNextPage: page * pageSize < total } };
}
export async function getMaintenanceRow(handoverId: string) {
  const rows = await db.$queryRaw<MaintenanceRow[]>`${cycleRows()} SELECT * FROM cycles WHERE id=${handoverId}`;
  return rows[0] ?? null;
}

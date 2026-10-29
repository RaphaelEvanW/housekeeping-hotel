import "server-only";
import type { Prisma } from "@/generated/prisma/client";

// The caller holds the physical unit row FOR UPDATE.
export async function maintenanceVerificationContext(tx: Prisma.TransactionClient, unitId: string) {
  const handover = await tx.auditEvent.findFirst({
    where: { entityType: "ITEM_UNIT", entityId: unitId, action: "ITEM_UNIT_SENT_TO_ENGINEERING" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true },
  });
  if (!handover) return null;
  const receipt = await tx.auditEvent.findFirst({
    where: { entityType: "ITEM_UNIT", entityId: unitId, action: "ITEM_UNIT_RECEIVED_FROM_ENGINEERING",
      newValues: { path: ["handoverId"], equals: handover.id } },
    select: { createdAt: true },
  });
  if (!receipt) return null;
  const completed = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM audit_event WHERE "entityType"='ITEM_UNIT' AND "entityId"=${unitId}
      AND action='ITEM_UNIT_VERIFIED' AND "newValues"->>'result'='FIT_FOR_USE'
      AND ("newValues"->>'maintenanceHandoverId'=${handover.id}
        OR ("newValues"->>'maintenanceHandoverId' IS NULL AND "createdAt">=${receipt.createdAt}))
    LIMIT 1
  `;
  return completed.length ? null : handover.id;
}

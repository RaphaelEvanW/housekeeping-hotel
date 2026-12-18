import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { completeMaintenanceInputSchema } from "@/server/unit-maintenance-input";
import { UnitMaintenanceError } from "@/server/unit-maintenance";
export const COMPLETION_ACTION = "ITEM_UNIT_MAINTENANCE_COMPLETED";
const select = {
  id: true, action: true, entityType: true, entityId: true, actorId: true,
  reason: true, newValues: true, createdAt: true, actor: { select: { id: true, name: true } },
} satisfies Prisma.AuditEventSelect;
type Saved = Prisma.AuditEventGetPayload<{ select: typeof select }>;
function values(event: Saved) {
  return event.newValues && typeof event.newValues === "object" && !Array.isArray(event.newValues) ? event.newValues : {};
}
function view(event: Saved) {
  const data = values(event);
  return { id: event.id, unitId: event.entityId, action: event.action,
    notes: event.reason, recordedAt: event.createdAt, recordedBy: event.actor,
    after: { handoverId: data.handoverId, condition: data.condition, performedBy: data.performedBy,
      workCompletedAt: data.workCompletedAt, workPerformed: data.workPerformed } };
}
export async function readMaintenanceCompletion(handoverId: string) {
  const event = await db.auditEvent.findFirst({
    where: { action: COMPLETION_ACTION, entityType: "ITEM_UNIT", newValues: { path: ["handoverId"], equals: handoverId } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select,
  });
  return event ? view(event) : null;
}
export async function completeMaintenance(rawInput: unknown, actorId: string) {
  const input = completeMaintenanceInputSchema.parse(rawInput);
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const replay = (event: Saved) => {
    if (event.action !== COMPLETION_ACTION || event.entityType !== "ITEM_UNIT" ||
      event.actorId !== actorId || values(event).handoverId !== input.handoverId || values(event).requestHash !== requestHash) {
      throw new UnitMaintenanceError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
    }
    return { handoverId: input.handoverId, event: view(event), replayed: true };
  };
  try {
    return await db.$transaction(async tx => {
      const key = "unit-maintenance:" + input.requestId;
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      const prior = await tx.auditEvent.findUnique({ where: { id: input.requestId }, select });
      if (prior) return replay(prior);
      const handover = await tx.auditEvent.findUnique({ where: { id: input.handoverId }, select });
      if (!handover || handover.action !== "ITEM_UNIT_SENT_TO_ENGINEERING" || handover.entityType !== "ITEM_UNIT") {
        throw new UnitMaintenanceError("HANDOVER_NOT_FOUND", "Catatan maintenance tidak ditemukan.");
      }
      const unitId = handover.entityId;
      await tx.$queryRaw`SELECT "id" FROM "item_unit" WHERE "id"=${unitId} FOR UPDATE`;
      const unit = await tx.itemUnit.findUnique({ where: { id: unitId } });
      if (!unit) throw new UnitMaintenanceError("UNIT_NOT_FOUND", "Unit tidak ditemukan.");
      const latest = await tx.auditEvent.findFirst({
        where: { entityType: "ITEM_UNIT", entityId: unitId, action: "ITEM_UNIT_SENT_TO_ENGINEERING" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true },
      });
      if (latest?.id !== input.handoverId || unit.lifecycle !== "ACTIVE" ||
        unit.custody !== "ENGINEERING" || unit.readiness !== "ON_HOLD" || unit.lossState !== "NONE") {
        throw new UnitMaintenanceError("UNIT_STATE_CONFLICT", "Unit tidak berada dalam maintenance ini. Muat ulang data.");
      }
      if (unit.updatedAt.toISOString() !== input.expectedUpdatedAt) throw new UnitMaintenanceError("STALE_UNIT", "Data unit sudah berubah. Muat ulang sebelum melanjutkan.");
      if (await tx.borrowingLine.findFirst({ where: { unitId, status: "OUTSTANDING" }, select: { id: true } })) {
        throw new UnitMaintenanceError("OUTSTANDING_BORROWING", "Unit masih memiliki pinjaman aktif.");
      }
      const existing = await tx.auditEvent.findFirst({ where: {
        entityType: "ITEM_UNIT", entityId: unitId, action: { in: [COMPLETION_ACTION, "ITEM_UNIT_RECEIVED_FROM_ENGINEERING"] },
        newValues: { path: ["handoverId"], equals: input.handoverId },
      }, select: { id: true } });
      if (existing) throw new UnitMaintenanceError("UNIT_STATE_CONFLICT", "Hasil maintenance sudah dicatat atau unit sudah diterima.");
      const occurredAt = values(handover).occurredAt, completedAt = Date.parse(input.workCompletedAt);
      if (typeof occurredAt !== "string" || !Number.isFinite(Date.parse(occurredAt)) ||
        completedAt < Date.parse(occurredAt) || completedAt > Date.now()) {
        throw new UnitMaintenanceError("INVALID_TIME", "Waktu selesai harus setelah maintenance dimulai dan tidak boleh di masa depan.");
      }
      await tx.itemUnit.update({ where: { id: unitId }, data: {
        updatedById: actorId, updatedAt: new Date(Math.max(Date.now(), unit.updatedAt.getTime() + 1)),
      } });
      const event = await tx.auditEvent.create({ data: {
        id: input.requestId, action: COMPLETION_ACTION, entityType: "ITEM_UNIT", entityId: unitId,
        actorId, reason: input.workPerformed, newValues: {
          handoverId: input.handoverId, condition: input.condition, workPerformed: input.workPerformed,
          performedBy: input.performedBy, workCompletedAt: input.workCompletedAt, requestHash,
        },
      }, select });
      return { handoverId: input.handoverId, event: view(event), replayed: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new UnitMaintenanceError("RETRY_REQUIRED", "Data sedang berubah. Ulangi dengan ID permintaan yang sama.");
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new UnitMaintenanceError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
    }
    throw error;
  }
}

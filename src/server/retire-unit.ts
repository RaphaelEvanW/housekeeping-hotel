import "server-only";

import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { retirementPhotoIds, retireUnitInputSchema } from "@/server/retire-unit-input";

const ACTION = "ITEM_UNIT_RETIRED";
type ErrorCode = "UNIT_NOT_FOUND" | "UNIT_STATE_CONFLICT" | "OUTSTANDING_BORROWING" | "STALE_UNIT" | "INVALID_EVIDENCE" | "REQUEST_CONFLICT" | "RETRY_REQUIRED";

export class RetireUnitError extends Error {
  constructor(public readonly code: ErrorCode, message: string) {
    super(message);
    this.name = "RetireUnitError";
  }
}

const eventSelect = {
  id: true, action: true, entityType: true, entityId: true, actorId: true,
  reason: true, newValues: true, createdAt: true,
  actor: { select: { id: true, name: true } },
} satisfies Prisma.AuditEventSelect;
type SavedEvent = Prisma.AuditEventGetPayload<{ select: typeof eventSelect }>;

function retirementView(event: SavedEvent) {
  return {
    id: event.id,
    unitId: event.entityId,
    notes: event.reason,
    recordedAt: event.createdAt,
    recordedBy: event.actor,
    photos: retirementPhotoIds(event.newValues).map(id => ({
      id,
      url: "/api/item-units/" + event.entityId + "/photos/" + id,
    })),
  };
}

export async function retireUnit(rawInput: unknown, actorId: string) {
  const input = retireUnitInputSchema.parse(rawInput);
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");

  try {
    return await db.$transaction(async tx => {
      const lockKey = "unit-retirement:" + input.requestId;
      await tx.$queryRaw`
        SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
      `;
      const prior = await tx.auditEvent.findUnique({
        where: { id: input.requestId },
        select: eventSelect,
      });
      if (prior) {
        const values = prior.newValues;
        if (
          prior.action !== ACTION ||
          prior.entityType !== "ITEM_UNIT" ||
          prior.entityId !== input.unitId ||
          prior.actorId !== actorId ||
          !values ||
          typeof values !== "object" ||
          Array.isArray(values) ||
          values.requestHash !== requestHash
        ) {
          throw new RetireUnitError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
        }
        return { retirement: retirementView(prior), replayed: true };
      }

      await tx.$queryRaw`
        SELECT id FROM item_unit WHERE id = ${input.unitId} FOR UPDATE
      `;
      const unit = await tx.itemUnit.findUnique({ where: { id: input.unitId } });
      if (!unit) throw new RetireUnitError("UNIT_NOT_FOUND", "Unit barang tidak ditemukan.");
      if (unit.lifecycle !== "ACTIVE" || unit.custody !== "HOUSEKEEPING" || unit.lossState !== "NONE") {
        throw new RetireUnitError("UNIT_STATE_CONFLICT", "Keadaan unit tidak memenuhi syarat retirement.");
      }
      if (unit.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new RetireUnitError("STALE_UNIT", "Data unit sudah berubah. Muat ulang sebelum melanjutkan.");
      }

      const outstanding = await tx.borrowingLine.findFirst({
        where: { unitId: unit.id, status: "OUTSTANDING" },
        select: { id: true },
      });
      if (outstanding) {
        throw new RetireUnitError("OUTSTANDING_BORROWING", "Unit masih memiliki kewajiban pinjaman.");
      }

      if (input.evidencePhotoIds.length > 0) {
        const photos = await tx.itemUnitPhoto.findMany({
          where: {
            id: { in: input.evidencePhotoIds },
            unitId: unit.id,
            auditEvent: { entityType: "ITEM_UNIT", entityId: unit.id },
          },
          select: { id: true },
        });
        if (photos.length !== input.evidencePhotoIds.length) {
          throw new RetireUnitError("INVALID_EVIDENCE", "Pilih foto bukti yang tersimpan untuk unit ini.");
        }
      }

      await tx.itemUnit.update({
        where: { id: unit.id },
        data: {
          lifecycle: "RETIRED",
          updatedById: actorId,
          updatedAt: new Date(Math.max(Date.now(), unit.updatedAt.getTime() + 1)),
        },
      });
      const event = await tx.auditEvent.create({
        data: {
          id: input.requestId,
          actorId,
          action: ACTION,
          entityType: "ITEM_UNIT",
          entityId: unit.id,
          reason: input.notes,
          oldValues: { lifecycle: unit.lifecycle },
          newValues: {
            lifecycle: "RETIRED",
            evidencePhotoIds: input.evidencePhotoIds,
            requestHash,
          },
        },
        select: eventSelect,
      });
      return { retirement: retirementView(event), replayed: false };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 15_000,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        throw new RetireUnitError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
      }
      if (error.code === "P2034") {
        throw new RetireUnitError("RETRY_REQUIRED", "Data sedang berubah. Ulangi dengan ID permintaan yang sama.");
      }
    }
    throw error;
  }
}

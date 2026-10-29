import "server-only";

import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { confirmStockLossInputSchema } from "@/server/confirm-stock-loss-input";
import { STOCK_MISSING_ACTION, StockMissingError } from "@/server/report-stock-missing";

const ACTION = "ITEM_UNIT_LOST_CONFIRMED";

const eventSelect = {
  id: true, action: true, entityType: true, entityId: true, actorId: true,
  reason: true, newValues: true, createdAt: true,
  actor: { select: { id: true, name: true } },
} satisfies Prisma.AuditEventSelect;
type SavedEvent = Prisma.AuditEventGetPayload<{ select: typeof eventSelect }>;

function confirmationView(event: SavedEvent) {
  return {
    id: event.id,
    unitId: event.entityId,
    notes: event.reason,
    recordedAt: event.createdAt,
    recordedBy: event.actor,
  };
}

export async function confirmStockLoss(rawInput: unknown, actorId: string) {
  const input = confirmStockLossInputSchema.parse(rawInput);
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");

  try {
    return await db.$transaction(async tx => {
      const lockKey = "stock-loss-confirmation:" + input.requestId;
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
          prior.actorId !== actorId ||
          !values ||
          typeof values !== "object" ||
          Array.isArray(values) ||
          values.missingReportId !== input.missingReportId ||
          values.requestHash !== requestHash
        ) {
          throw new StockMissingError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
        }
        return { confirmation: confirmationView(prior), replayed: true };
      }

      const report = await tx.auditEvent.findUnique({
        where: { id: input.missingReportId },
        select: { action: true, entityType: true, entityId: true },
      });
      if (!report || report.action !== STOCK_MISSING_ACTION || report.entityType !== "ITEM_UNIT") {
        throw new StockMissingError("REPORT_NOT_FOUND", "Laporan unit belum ditemukan tidak ditemukan.");
      }

      await tx.$queryRaw`
        SELECT id FROM item_unit WHERE id = ${report.entityId} FOR UPDATE
      `;
      const unit = await tx.itemUnit.findUnique({ where: { id: report.entityId } });
      if (!unit) {
        throw new StockMissingError("UNIT_NOT_FOUND", "Unit barang tidak ditemukan.");
      }
      if (
        unit.lifecycle !== "ACTIVE" ||
        unit.custody !== "HOUSEKEEPING" ||
        unit.lossState !== "MISSING" ||
        unit.readiness !== "ON_HOLD"
      ) {
        throw new StockMissingError("UNIT_STATE_CONFLICT", "Unit tidak dapat dikonfirmasi hilang pada keadaan saat ini.");
      }
      if (unit.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new StockMissingError("STALE_UNIT", "Data unit sudah berubah. Muat ulang sebelum melanjutkan.");
      }

      const latestReport = await tx.auditEvent.findFirst({
        where: {
          action: STOCK_MISSING_ACTION,
          entityType: "ITEM_UNIT",
          entityId: unit.id,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true },
      });
      if (latestReport?.id !== input.missingReportId) {
        throw new StockMissingError("REPORT_NOT_FOUND", "Laporan unit belum ditemukan sudah tidak berlaku.");
      }

      const outstanding = await tx.borrowingLine.findFirst({
        where: { unitId: unit.id, status: "OUTSTANDING" },
        select: { id: true },
      });
      if (outstanding) {
        throw new StockMissingError("OUTSTANDING_BORROWING", "Unit masih memiliki kewajiban pinjaman.");
      }

      await tx.itemUnit.update({
        where: { id: unit.id },
        data: {
          lossState: "LOST",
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
          oldValues: { lossState: unit.lossState, readiness: unit.readiness },
          newValues: {
            missingReportId: input.missingReportId,
            lossState: "LOST",
            readiness: unit.readiness,
            requestHash,
          },
        },
        select: eventSelect,
      });
      return { confirmation: confirmationView(event), replayed: false };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 15_000,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        throw new StockMissingError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
      }
      if (error.code === "P2034") {
        throw new StockMissingError("RETRY_REQUIRED", "Data sedang berubah. Ulangi dengan ID permintaan yang sama.");
      }
    }
    throw error;
  }
}

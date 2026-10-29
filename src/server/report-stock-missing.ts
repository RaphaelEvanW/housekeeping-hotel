import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { reportStockMissingInputSchema } from "@/server/report-stock-missing-input";

export const STOCK_MISSING_ACTION = "ITEM_UNIT_MISSING_REPORTED";
type ErrorCode = "UNIT_NOT_FOUND" | "REPORT_NOT_FOUND" | "UNIT_STATE_CONFLICT" | "OUTSTANDING_BORROWING" | "STALE_UNIT" | "REQUEST_CONFLICT" | "RETRY_REQUIRED" | "CONDITION_CONFLICT" | "INVALID_TIME" | "INVALID_LOCATION";

export class StockMissingError extends Error {
  constructor(public readonly code: ErrorCode, message: string) {
    super(message);
    this.name = "StockMissingError";
  }
}

const eventSelect = {
  id: true, action: true, entityType: true, entityId: true, actorId: true,
  reason: true, newValues: true, createdAt: true,
  actor: { select: { id: true, name: true } },
} satisfies Prisma.AuditEventSelect;
type SavedEvent = Prisma.AuditEventGetPayload<{ select: typeof eventSelect }>;

function reportView(event: SavedEvent) {
  return {
    id: event.id,
    unitId: event.entityId,
    notes: event.reason,
    recordedAt: event.createdAt,
    recordedBy: event.actor,
  };
}

export async function reportStockMissing(rawInput: unknown, actorId: string) {
  const input = reportStockMissingInputSchema.parse(rawInput);
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");

  try {
    return await db.$transaction(async tx => {
      const lockKey = "stock-missing:" + input.requestId;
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
          prior.action !== STOCK_MISSING_ACTION ||
          prior.entityType !== "ITEM_UNIT" ||
          prior.entityId !== input.unitId ||
          prior.actorId !== actorId ||
          !values ||
          typeof values !== "object" ||
          Array.isArray(values) ||
          values.requestHash !== requestHash
        ) {
          throw new StockMissingError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
        }
        return { report: reportView(prior), replayed: true };
      }

      await tx.$queryRaw`
        SELECT id FROM item_unit WHERE id = ${input.unitId} FOR UPDATE
      `;
      const unit = await tx.itemUnit.findUnique({ where: { id: input.unitId } });
      if (!unit) {
        throw new StockMissingError("UNIT_NOT_FOUND", "Unit barang tidak ditemukan.");
      }
      if (
        unit.lifecycle !== "ACTIVE" ||
        unit.custody !== "HOUSEKEEPING" ||
        unit.lossState !== "NONE"
      ) {
        throw new StockMissingError(
          "UNIT_STATE_CONFLICT",
          "Unit tidak dapat dilaporkan belum ditemukan pada keadaan saat ini.",
        );
      }
      if (unit.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new StockMissingError("STALE_UNIT", "Data unit sudah berubah. Muat ulang sebelum melanjutkan.");
      }
      const outstanding = await tx.borrowingLine.findFirst({
        where: { unitId: unit.id, status: "OUTSTANDING" },
        select: { id: true },
      });
      if (outstanding) {
        throw new StockMissingError(
          "OUTSTANDING_BORROWING",
          "Unit masih memiliki kewajiban pinjaman. Periksa melalui detail tamu.",
        );
      }

      await tx.itemUnit.update({
        where: { id: unit.id },
        data: {
          lossState: "MISSING",
          readiness: "ON_HOLD",
          updatedById: actorId,
          updatedAt: new Date(Math.max(Date.now(), unit.updatedAt.getTime() + 1)),
        },
      });
      const event = await tx.auditEvent.create({
        data: {
          id: input.requestId,
          actorId,
          action: STOCK_MISSING_ACTION,
          entityType: "ITEM_UNIT",
          entityId: unit.id,
          reason: input.notes,
          oldValues: {
            lifecycle: unit.lifecycle,
            custody: unit.custody,
            condition: unit.condition,
            readiness: unit.readiness,
            lossState: unit.lossState,
            locationId: unit.locationId,
          },
          newValues: { lossState: "MISSING", readiness: "ON_HOLD", requestHash },
        },
        select: eventSelect,
      });
      return { report: reportView(event), replayed: false };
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

import "server-only";

import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import {
  recoverMissingStockUnitInputSchema,
  recoverStockUnitInputSchema,
} from "@/server/recover-stock-unit-input";
import { STOCK_MISSING_ACTION, StockMissingError } from "@/server/report-stock-missing";

const ACTION = "ITEM_UNIT_PHYSICALLY_RECOVERED";
const readinessValues = ["CLEAR", "ON_HOLD", "PENDING_INSPECTION", "PENDING_VERIFICATION"] as const;

function isReadiness(value: Prisma.JsonValue | undefined): value is (typeof readinessValues)[number] {
  return typeof value === "string" && readinessValues.includes(value as (typeof readinessValues)[number]);
}

function jsonObject(value: Prisma.JsonValue | null): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Prisma.JsonObject
    : {};
}

const eventSelect = {
  id: true, action: true, entityType: true, entityId: true, actorId: true,
  reason: true, newValues: true, createdAt: true,
  actor: { select: { id: true, name: true } },
} satisfies Prisma.AuditEventSelect;
type SavedEvent = Prisma.AuditEventGetPayload<{ select: typeof eventSelect }>;

function recoveryView(event: SavedEvent) {
  const values = jsonObject(event.newValues);
  return {
    id: event.id,
    unitId: event.entityId,
    notes: event.reason,
    recordedAt: event.createdAt,
    recordedBy: event.actor,
    occurredAt: values.occurredAt,
    locationId: values.locationId,
    condition: values.condition,
    readiness: values.readiness,
  };
}

export async function recoverStockUnit(
  rawInput: unknown,
  actorId: string,
  lossState: "LOST" | "MISSING" = "LOST",
) {
  const input = lossState === "MISSING"
    ? recoverMissingStockUnitInputSchema.parse(rawInput)
    : recoverStockUnitInputSchema.parse(rawInput);
  const sourceId = "lossConfirmationId" in input
    ? input.lossConfirmationId
    : input.missingReportId;
  const sourceAction = lossState === "LOST"
    ? "ITEM_UNIT_LOST_CONFIRMED"
    : STOCK_MISSING_ACTION;
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");

  try {
    return await db.$transaction(async tx => {
      const lockKey = "stock-recovery:" + input.requestId;
      await tx.$queryRaw`
        SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
      `;
      const prior = await tx.auditEvent.findUnique({ where: { id: input.requestId }, select: eventSelect });
      if (prior) {
        const values = jsonObject(prior.newValues);
        if (
          prior.action !== ACTION || prior.entityType !== "ITEM_UNIT" ||
          prior.actorId !== actorId ||
          (lossState === "LOST"
            ? values.lossConfirmationId !== sourceId
            : values.missingReportId !== sourceId || values.lossConfirmationId !== undefined) ||
          values.requestHash !== requestHash
        ) {
          throw new StockMissingError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
        }
        return { recovery: recoveryView(prior), replayed: true };
      }

      const source = await tx.auditEvent.findUnique({
        where: { id: sourceId },
        select: { action: true, entityType: true, entityId: true, createdAt: true, newValues: true },
      });
      if (!source || source.action !== sourceAction || source.entityType !== "ITEM_UNIT") {
        throw new StockMissingError("REPORT_NOT_FOUND", "Laporan atau konfirmasi kehilangan stok tidak ditemukan.");
      }

      await tx.$queryRaw`SELECT id FROM item_unit WHERE id = ${source.entityId} FOR UPDATE`;
      const unit = await tx.itemUnit.findUnique({ where: { id: source.entityId } });
      if (!unit) throw new StockMissingError("UNIT_NOT_FOUND", "Unit barang tidak ditemukan.");
      if (
        unit.lifecycle !== "ACTIVE" || unit.custody !== "HOUSEKEEPING" ||
        unit.lossState !== lossState || unit.readiness !== "ON_HOLD"
      ) {
        throw new StockMissingError("UNIT_STATE_CONFLICT", "Keadaan unit sudah berubah. Muat ulang sebelum melanjutkan.");
      }
      if (unit.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new StockMissingError("STALE_UNIT", "Data unit sudah berubah. Muat ulang sebelum melanjutkan.");
      }

      const [latestSource, previousRecovery, outstanding] = await Promise.all([
        tx.auditEvent.findFirst({
          where: { action: sourceAction, entityType: "ITEM_UNIT", entityId: unit.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true },
        }),
        tx.auditEvent.findFirst({
          where: {
            action: ACTION, entityType: "ITEM_UNIT", entityId: unit.id,
            newValues: {
              path: [lossState === "LOST" ? "lossConfirmationId" : "missingReportId"],
              equals: sourceId,
            },
          },
          select: { id: true },
        }),
        tx.borrowingLine.findFirst({ where: { unitId: unit.id, status: "OUTSTANDING" }, select: { id: true } }),
      ]);
      if (latestSource?.id !== sourceId || previousRecovery) {
        throw new StockMissingError("UNIT_STATE_CONFLICT", "Laporan atau konfirmasi kehilangan ini sudah tidak berlaku.");
      }
      if (outstanding) throw new StockMissingError("OUTSTANDING_BORROWING", "Unit masih memiliki kewajiban pinjaman.");
      if (unit.condition !== "GOOD" && input.condition !== unit.condition) {
        throw new StockMissingError("CONDITION_CONFLICT", "Kondisi rusak hanya dapat dipulihkan melalui pencatatan perbaikan.");
      }
      const occurredAt = new Date(input.occurredAt);
      if (occurredAt < source.createdAt || occurredAt > new Date()) {
        throw new StockMissingError("INVALID_TIME", "Waktu penerimaan tidak boleh mendahului pencatatan kehilangan atau berada di masa depan.");
      }

      const missingReportId = lossState === "MISSING"
        ? sourceId
        : jsonObject(source.newValues).missingReportId;
      if (typeof missingReportId !== "string") {
        throw new StockMissingError("UNIT_STATE_CONFLICT", "Riwayat laporan kehilangan tidak lengkap.");
      }
      const missingReport = await tx.auditEvent.findUnique({
        where: { id: missingReportId },
        select: { action: true, entityType: true, entityId: true, oldValues: true },
      });
      const previousReadiness = jsonObject(missingReport?.oldValues ?? null).readiness;
      if (
        !missingReport || missingReport.action !== STOCK_MISSING_ACTION ||
        missingReport.entityType !== "ITEM_UNIT" || missingReport.entityId !== unit.id ||
        !isReadiness(previousReadiness)
      ) {
        throw new StockMissingError("UNIT_STATE_CONFLICT", "Riwayat kesiapan sebelum kehilangan tidak tersedia.");
      }

      const [location] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM location
        WHERE id = ${input.locationId} AND "isActive" = true AND code <> 'WITH_GUEST'
        FOR SHARE
      `;
      if (!location) throw new StockMissingError("INVALID_LOCATION", "Pilih lokasi Housekeeping yang masih aktif.");

      const readiness = previousReadiness !== "CLEAR"
        ? previousReadiness
        : input.condition === "GOOD" ? "CLEAR" : "PENDING_INSPECTION";
      await tx.itemUnit.update({
        where: { id: unit.id },
        data: {
          lossState: "NONE",
          locationId: location.id,
          condition: input.condition,
          readiness,
          updatedById: actorId,
          updatedAt: new Date(Math.max(Date.now(), unit.updatedAt.getTime() + 1)),
        },
      });
      const event = await tx.auditEvent.create({
        data: {
          id: input.requestId, actorId, action: ACTION, entityType: "ITEM_UNIT", entityId: unit.id,
          reason: input.notes,
          oldValues: { lossState: unit.lossState, locationId: unit.locationId, condition: unit.condition, readiness: unit.readiness },
          newValues: {
            ...(lossState === "LOST" ? { lossConfirmationId: sourceId } : {}),
            missingReportId,
            occurredAt: input.occurredAt, lossState: "NONE", locationId: location.id,
            condition: input.condition, readiness, requestHash,
          },
        },
        select: eventSelect,
      });
      return { recovery: recoveryView(event), replayed: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") throw new StockMissingError("REQUEST_CONFLICT", "ID permintaan sudah digunakan untuk pencatatan lain.");
      if (error.code === "P2034") throw new StockMissingError("RETRY_REQUIRED", "Data sedang berubah. Ulangi dengan ID permintaan yang sama.");
    }
    throw error;
  }
}

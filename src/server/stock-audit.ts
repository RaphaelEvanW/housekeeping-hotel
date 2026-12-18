import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Department, Prisma, WarehouseCheckStatus } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { getItemStockSummaries } from "@/server/item-stock-summary";
import {
  getActiveAuditFreezeState,
  recordStockMovement,
} from "@/server/stock-audit-freeze";

export const createStockAuditSchema = z.object({
  department: z.enum(["HK", "FB"]),
  auditDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD."),
  notes: z.string().trim().max(1000).optional(),
});

export const updateDraftScopeItemSchema = z.object({
  isInScope: z.boolean().optional(),
  reservedQty: z.number().int().min(0).max(1_000_000).optional(),
});

export const recordWarehouseCheckSchema = z.object({
  warehouseStatus: z.enum(["TERVERIFIKASI", "BELUM_DAPAT_DIVERIFIKASI"]),
  warehouseQty: z.number().int().min(0).max(1_000_000).nullable().optional(),
  warehouseReason: z.string().trim().max(1000).nullable().optional(),
});

export const recordAuditCheckSchema = z.object({
  verificationStatus: z.enum(["TERVERIFIKASI", "BELUM_DAPAT_DIVERIFIKASI"]),
  verifiedQty: z.number().int().min(0).max(1_000_000).nullable().optional(),
  reason: z.string().trim().max(1000).nullable().optional(),
});

export class StockAuditError extends Error {
  constructor(
    readonly code:
      | "AUDIT_NOT_FOUND"
      | "SCOPE_ITEM_NOT_FOUND"
      | "CHECK_NOT_FOUND"
      | "INVALID_STATUS"
      | "EMPTY_SCOPE"
      | "PARALLEL_ACTIVE_CONFLICT"
      | "RESERVE_EXCEEDS_AVAILABLE"
      | "WAREHOUSE_QTY_REQUIRED"
      | "REASON_REQUIRED"
      | "VERIFIED_QTY_REQUIRED"
      | "INCOMPLETE_AUDIT"
      | "INSUFFICIENT_READY_STOCK"
      | "NO_STORAGE_LOCATION",
    message?: string,
  ) {
    super(message ?? code);
  }
}

function buildSessionCode(auditDate: string) {
  const compact = auditDate.replaceAll("-", "");
  const suffix = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
  return `AUD-${compact}-${suffix}`;
}

export async function createStockAudit(
  tx: Prisma.TransactionClient,
  rawInput: unknown,
  actorId: string,
) {
  const input = createStockAuditSchema.parse(rawInput);
  const sessionCode = buildSessionCode(input.auditDate);

  const activeItems = await tx.item.findMany({
    where: { isActive: true, department: input.department },
    select: { id: true },
    orderBy: { name: "asc" },
  });

  const audit = await tx.stockAudit.create({
    data: {
      sessionCode,
      department: input.department,
      auditDate: new Date(`${input.auditDate}T00:00:00.000Z`),
      status: "DRAFT",
      notes: input.notes || null,
      createdById: actorId,
      scopeItems: {
        create: activeItems.map((item) => ({
          itemId: item.id,
          isInScope: true,
          reservedQty: 0,
        })),
      },
      logs: {
        create: {
          actorId,
          action: "AUDIT_CREATED",
          description: `Sesi dibuat: ${sessionCode} (${input.department}) dengan ${activeItems.length} barang.`,
        },
      },
    },
    select: { id: true, sessionCode: true },
  });

  return audit;
}

export async function updateDraftScopeItem(
  tx: Prisma.TransactionClient,
  auditId: string,
  scopeItemId: string,
  rawInput: unknown,
) {
  const input = updateDraftScopeItemSchema.parse(rawInput);

  const scopeItem = await tx.stockAuditScopeItem.findFirst({
    where: { id: scopeItemId, auditId },
    include: { audit: { select: { status: true } } },
  });
  if (!scopeItem) throw new StockAuditError("SCOPE_ITEM_NOT_FOUND");
  if (scopeItem.audit.status !== "DRAFT") {
    throw new StockAuditError(
      "INVALID_STATUS",
      "Scope dan stok cadangan hanya dapat diubah saat sesi berstatus Draft.",
    );
  }

  if (input.reservedQty !== undefined) {
    const summaries = await getItemStockSummaries([scopeItem.itemId], undefined, tx);
    const available = summaries.get(scopeItem.itemId)?.ready ?? 0;
    if (input.reservedQty > available) {
      throw new StockAuditError(
        "RESERVE_EXCEEDS_AVAILABLE",
        `Stok cadangan (${input.reservedQty}) tidak boleh melebihi stok tersedia saat ini (${available}).`,
      );
    }
  }

  return tx.stockAuditScopeItem.update({
    where: { id: scopeItem.id },
    data: {
      ...(input.isInScope !== undefined ? { isInScope: input.isInScope } : {}),
      ...(input.reservedQty !== undefined ? { reservedQty: input.reservedQty } : {}),
    },
  });
}

export async function startStockAudit(
  tx: Prisma.TransactionClient,
  auditId: string,
  actorId: string,
) {
  const audit = await tx.stockAudit.findUnique({
    where: { id: auditId },
    include: {
      scopeItems: {
        where: { isInScope: true },
        include: { item: { select: { id: true, name: true } } },
      },
    },
  });
  if (!audit) throw new StockAuditError("AUDIT_NOT_FOUND");
  if (audit.status !== "DRAFT") {
    throw new StockAuditError("INVALID_STATUS", "Hanya sesi Draft yang dapat dimulai.");
  }
  if (audit.scopeItems.length === 0) {
    throw new StockAuditError("EMPTY_SCOPE", "Tidak ada barang dalam scope audit.");
  }

  const itemIds = audit.scopeItems.map((si) => si.itemId);

  // Guard: prevent parallel ACTIVE sessions on overlapping items (mirrors SA_StartAudit INTERSECT = 0).
  const overlapping = await tx.stockAuditScopeItem.findFirst({
    where: {
      itemId: { in: itemIds },
      isInScope: true,
      audit: { status: "ACTIVE", id: { not: auditId } },
    },
    select: { id: true, audit: { select: { sessionCode: true } } },
  });
  if (overlapping) {
    throw new StockAuditError(
      "PARALLEL_ACTIVE_CONFLICT",
      `Sebagian barang masih berada dalam sesi audit aktif (${overlapping.audit.sessionCode}).`,
    );
  }

  const summaries = await getItemStockSummaries(itemIds, undefined, tx);

  const openLoans = await tx.stockBorrowingLine.findMany({
    where: { itemId: { in: itemIds }, outstandingQuantity: { gt: 0 } },
    include: {
      borrowing: {
        select: { id: true, roomNumberSnapshot: true, primaryGuestNameSnapshot: true },
      },
    },
  });

  const openMaintenance = await tx.stockMaintenanceEntry.findMany({
    where: {
      itemId: { in: itemIds },
      status: { in: ["IN_MAINTENANCE", "PARTIALLY_RELEASED"] },
    },
  });

  const now = new Date();

  for (const si of audit.scopeItems) {
    const summary = summaries.get(si.itemId);
    const ready = summary?.ready ?? 0;
    const borrowed = summary?.borrowed ?? 0;
    // Open maintenance entries cover both stock still in care and stock awaiting verification.
    const maintenanceQty = (summary?.inCare ?? 0) + (summary?.pendingVerification ?? 0);

    if (si.reservedQty > ready) {
      throw new StockAuditError(
        "RESERVE_EXCEEDS_AVAILABLE",
        `Stok cadangan untuk ${si.item.name} (${si.reservedQty}) melebihi stok tersedia (${ready}).`,
      );
    }

    const itemLoans = openLoans.filter((l) => l.itemId === si.itemId);
    const borrowedInfoSnapshot =
      itemLoans.length === 0
        ? "Tidak ada peminjaman outstanding."
        : itemLoans
            .map(
              (l) =>
                `Kamar ${l.borrowing.roomNumberSnapshot} (${l.borrowing.primaryGuestNameSnapshot}) | Qty: ${l.outstandingQuantity}`,
            )
            .join("; ");

    const itemMaint = openMaintenance.filter(
      (m) => m.itemId === si.itemId && m.quantity > m.releasedQuantity,
    );
    const maintenanceInfoSnapshot =
      itemMaint.length === 0
        ? "Tidak ada maintenance aktif saat snapshot."
        : itemMaint
            .map(
              (m) =>
                `${m.sourceType} | Sisa: ${m.quantity - m.releasedQuantity} | Status: ${m.status}`,
            )
            .join("; ");

    await tx.stockAuditScopeItem.update({
      where: { id: si.id },
      data: {
        snapshotWarehouseQty: ready,
        snapshotBorrowedQty: borrowed,
        snapshotMaintenanceQty: maintenanceQty,
        borrowedInfoSnapshot,
        maintenanceInfoSnapshot,
      },
    });

    for (const loan of itemLoans) {
      await tx.stockAuditCheckDetail.create({
        data: {
          scopeItemId: si.id,
          checkType: "BORROWED",
          stockBorrowingLineId: loan.id,
          expectedQty: loan.outstandingQuantity,
          verificationStatus: "BELUM_DIPERIKSA",
        },
      });
    }

    for (const maint of itemMaint) {
      await tx.stockAuditCheckDetail.create({
        data: {
          scopeItemId: si.id,
          checkType: "MAINTENANCE",
          maintenanceEntryId: maint.id,
          expectedQty: maint.quantity - maint.releasedQuantity,
          verificationStatus: "BELUM_DIPERIKSA",
        },
      });
    }
  }

  await tx.stockAudit.update({
    where: { id: auditId },
    data: {
      status: "ACTIVE",
      snapshotAt: now,
      startedAt: now,
      startedById: actorId,
    },
  });

  await tx.stockAuditLog.create({
    data: {
      auditId,
      actorId,
      action: "AUDIT_STARTED",
      description: `Audit dimulai (${audit.scopeItems.length} barang di-freeze, ${openLoans.length} cek pinjaman, ${openMaintenance.filter((m) => m.quantity > m.releasedQuantity).length} cek maintenance).`,
    },
  });

  return { id: auditId, status: "ACTIVE" as const };
}

export async function recordWarehouseInspection(
  tx: Prisma.TransactionClient,
  auditId: string,
  scopeItemId: string,
  rawInput: unknown,
  actorId: string,
) {
  const input = recordWarehouseCheckSchema.parse(rawInput);

  const scopeItem = await tx.stockAuditScopeItem.findFirst({
    where: { id: scopeItemId, auditId, isInScope: true },
    include: { audit: { select: { status: true } } },
  });
  if (!scopeItem) throw new StockAuditError("SCOPE_ITEM_NOT_FOUND");
  if (scopeItem.audit.status !== "ACTIVE") {
    throw new StockAuditError("INVALID_STATUS", "Pemeriksaan gudang hanya dapat diisi saat audit Active.");
  }

  const snapshotQty = scopeItem.snapshotWarehouseQty ?? 0;
  const expectedWarehouseQty = Math.max(0, snapshotQty - scopeItem.reservedQty);

  let warehouseQty: number | null = null;
  let warehouseDifference: number | null = null;
  const reason = input.warehouseReason?.trim() || null;

  if (input.warehouseStatus === "TERVERIFIKASI") {
    if (input.warehouseQty === null || input.warehouseQty === undefined) {
      throw new StockAuditError("WAREHOUSE_QTY_REQUIRED", "Jumlah fisik di gudang wajib diisi.");
    }
    warehouseQty = input.warehouseQty;
    warehouseDifference = warehouseQty - expectedWarehouseQty;
    if (warehouseDifference !== 0 && !reason) {
      throw new StockAuditError("REASON_REQUIRED", "Alasan selisih wajib diisi.");
    }
  } else {
    if (!reason) {
      throw new StockAuditError("REASON_REQUIRED", "Alasan wajib diisi bila barang belum dapat diverifikasi.");
    }
  }

  const now = new Date();
  const systemNote = `Stok Awal Tersedia: ${snapshotQty} | Stok Cadangan (Reserve): ${scopeItem.reservedQty} | Seharusnya di Gudang (Freeze): ${expectedWarehouseQty}`;

  return tx.stockAuditScopeItem.update({
    where: { id: scopeItem.id },
    data: {
      warehouseStatus: input.warehouseStatus,
      warehouseQty,
      expectedWarehouseQty,
      warehouseDifference,
      warehouseReason: reason,
      systemNote,
      countCutoffAt: now,
      warehouseCountedById: scopeItem.warehouseCountedById ?? actorId,
      warehouseCountedAt: scopeItem.warehouseCountedAt ?? now,
      warehouseUpdatedById: actorId,
      warehouseUpdatedAt: now,
    },
  });
}

export async function recordAuditCheckVerification(
  tx: Prisma.TransactionClient,
  auditId: string,
  checkId: string,
  rawInput: unknown,
  actorId: string,
) {
  const input = recordAuditCheckSchema.parse(rawInput);

  const check = await tx.stockAuditCheckDetail.findFirst({
    where: { id: checkId, scopeItem: { auditId } },
    include: { scopeItem: { include: { audit: { select: { status: true } } } } },
  });
  if (!check) throw new StockAuditError("CHECK_NOT_FOUND");
  if (check.scopeItem.audit.status !== "ACTIVE") {
    throw new StockAuditError("INVALID_STATUS", "Verifikasi cek hanya dapat diisi saat audit Active.");
  }

  let verifiedQty: number | null = null;
  let needsFollowUp = false;
  const reason = input.reason?.trim() || null;

  if (input.verificationStatus === "TERVERIFIKASI") {
    if (input.verifiedQty === null || input.verifiedQty === undefined) {
      throw new StockAuditError("VERIFIED_QTY_REQUIRED", "Jumlah terverifikasi wajib diisi.");
    }
    verifiedQty = input.verifiedQty;
    needsFollowUp = verifiedQty !== check.expectedQty;
  } else {
    verifiedQty = null;
    needsFollowUp = true;
  }

  if (needsFollowUp && !reason) {
    throw new StockAuditError("REASON_REQUIRED", "Alasan wajib diisi bila ada selisih atau belum dapat diverifikasi.");
  }

  const now = new Date();
  return tx.stockAuditCheckDetail.update({
    where: { id: check.id },
    data: {
      verificationStatus: input.verificationStatus,
      verifiedQty,
      reason,
      needsFollowUp,
      countedById: check.countedById ?? actorId,
      countedAt: check.countedAt ?? now,
      updatedById: actorId,
      updatedAt: now,
    },
  });
}

export async function completeStockAudit(
  tx: Prisma.TransactionClient,
  auditId: string,
  actorId: string,
) {
  const audit = await tx.stockAudit.findUnique({
    where: { id: auditId },
    include: {
      scopeItems: {
        where: { isInScope: true },
        include: { checks: true },
      },
    },
  });
  if (!audit) throw new StockAuditError("AUDIT_NOT_FOUND");
  if (audit.status !== "ACTIVE") {
    throw new StockAuditError("INVALID_STATUS", "Hanya sesi Active yang dapat diselesaikan.");
  }

  const counts = computeAuditCounts(audit.scopeItems);
  if (
    counts.scopeItemCount === 0 ||
    counts.warehousePendingCount > 0 ||
    counts.checkPendingCount > 0 ||
    counts.missingReasonCount > 0
  ) {
    throw new StockAuditError(
      "INCOMPLETE_AUDIT",
      "Pastikan semua barang gudang, cek pinjaman/maintenance, dan alasan selisih sudah lengkap sebelum menyelesaikan audit.",
    );
  }

  const preferredCode = audit.department === "FB" ? "FB_MAIN_STORAGE" : "HK_MAIN_STORAGE";
  const defaultLocation =
    (await tx.location.findFirst({ where: { code: preferredCode, isActive: true } })) ??
    (await tx.location.findFirst({ where: { isActive: true, code: { not: "WITH_GUEST" } } }));

  if (!defaultLocation) {
    throw new StockAuditError("NO_STORAGE_LOCATION", "Tidak ditemukan lokasi gudang aktif untuk penyesuaian stok.");
  }

  for (const si of audit.scopeItems) {
    if (
      si.warehouseStatus !== "TERVERIFIKASI" ||
      si.warehouseDifference === null ||
      si.warehouseDifference === 0
    ) {
      continue;
    }

    const diff = si.warehouseDifference;
    if (diff > 0) {
      await tx.$executeRaw`
        INSERT INTO "stock_balance" ("itemId", "locationId", "status", "quantity")
        VALUES (${si.itemId}, ${defaultLocation.id}, 'READY'::"StockBalanceStatus", ${diff})
        ON CONFLICT ("itemId", "locationId", "status")
        DO UPDATE SET "quantity" = "stock_balance"."quantity" + EXCLUDED."quantity"
      `;
    } else {
      let toReduce = Math.abs(diff);
      const balances = await tx.stockBalance.findMany({
        where: {
          itemId: si.itemId,
          status: "READY",
          quantity: { gt: 0 },
          location: { isActive: true, code: { not: "WITH_GUEST" } },
        },
        orderBy: { quantity: "desc" },
      });
      for (const b of balances) {
        const take = Math.min(toReduce, b.quantity);
        if (take <= 0) continue;
        await tx.stockBalance.update({
          where: {
            itemId_locationId_status: {
              itemId: si.itemId,
              locationId: b.locationId,
              status: "READY",
            },
          },
          data: { quantity: { decrement: take } },
        });
        toReduce -= take;
      }
      if (toReduce > 0) {
        // The ledger must match the balance: never record more than was actually removed.
        throw new StockAuditError(
          "INSUFFICIENT_READY_STOCK",
          `Stok siap pakai tidak cukup untuk koreksi audit (kurang ${toReduce} dari ${Math.abs(diff)}). Periksa peminjaman atau maintenance yang berjalan lalu ulangi.`,
        );
      }
    }

    await recordStockMovement(tx, {
      movementKey: `AUDIT-${si.id}`,
      itemId: si.itemId,
      movementType: "STOCK_ADJUSTMENT",
      fromStatus: diff > 0 ? "ADJUSTMENT" : "AVAILABLE",
      toStatus: diff > 0 ? "AVAILABLE" : "ADJUSTMENT",
      quantity: Math.abs(diff),
      referenceId: audit.id,
      notes: `Audit ${audit.sessionCode} | Harapan ${si.expectedWarehouseQty} | Fisik ${si.warehouseQty} | Auditor: ${si.warehouseReason ?? "-"}`,
      createdById: actorId,
    });
  }

  const now = new Date();
  await tx.stockAudit.update({
    where: { id: auditId },
    data: {
      status: "COMPLETED",
      completedAt: now,
      completedById: actorId,
    },
  });

  await tx.stockAuditLog.create({
    data: {
      auditId,
      actorId,
      action: "AUDIT_COMPLETED",
      description: `Audit selesai. Barang selisih: ${counts.differenceItemCount}, Perlu tindak lanjut: ${counts.followUpCount}. Freeze stok dilepas.`,
    },
  });

  return { id: auditId, status: "COMPLETED" as const, counts };
}

export async function cancelStockAudit(
  tx: Prisma.TransactionClient,
  auditId: string,
  actorId: string,
  notes?: string,
) {
  const audit = await tx.stockAudit.findUnique({ where: { id: auditId } });
  if (!audit) throw new StockAuditError("AUDIT_NOT_FOUND");
  if (audit.status !== "DRAFT" && audit.status !== "ACTIVE") {
    throw new StockAuditError("INVALID_STATUS", "Hanya sesi Draft atau Active yang dapat dibatalkan.");
  }

  await tx.stockAudit.update({
    where: { id: auditId },
    data: { status: "CANCELED" },
  });

  await tx.stockAuditLog.create({
    data: {
      auditId,
      actorId,
      action: "AUDIT_CANCELED",
      description: `Audit dibatalkan dari status ${audit.status} tanpa koreksi stok.${notes ? ` Catatan: ${notes}` : ""}`,
    },
  });

  return { id: auditId, status: "CANCELED" as const };
}

export function computeAuditCounts(
  scopeItems: readonly {
    isInScope: boolean;
    warehouseStatus: WarehouseCheckStatus;
    warehouseDifference: number | null;
    warehouseReason: string | null;
    checks: readonly {
      verificationStatus: WarehouseCheckStatus;
      needsFollowUp: boolean;
      reason: string | null;
    }[];
  }[],
) {
  const activeScope = scopeItems.filter((s) => s.isInScope);
  const allChecks = activeScope.flatMap((s) => s.checks);

  const scopeItemCount = activeScope.length;
  const warehousePendingCount = activeScope.filter(
    (s) => s.warehouseStatus === "BELUM_DIPERIKSA",
  ).length;
  const checkPendingCount = allChecks.filter(
    (c) => c.verificationStatus === "BELUM_DIPERIKSA",
  ).length;
  const followUpCount = allChecks.filter((c) => c.needsFollowUp).length;
  const differenceItemCount = activeScope.filter(
    (s) => s.warehouseDifference !== null && s.warehouseDifference !== 0,
  ).length;

  const missingWarehouseReasons = activeScope.filter(
    (s) =>
      (s.warehouseStatus === "BELUM_DAPAT_DIVERIFIKASI" ||
        (s.warehouseDifference !== null && s.warehouseDifference !== 0)) &&
      !s.warehouseReason?.trim(),
  ).length;
  const missingCheckReasons = allChecks.filter(
    (c) => c.needsFollowUp && !c.reason?.trim(),
  ).length;

  return {
    scopeItemCount,
    warehousePendingCount,
    checkPendingCount,
    followUpCount,
    differenceItemCount,
    missingReasonCount: missingWarehouseReasons + missingCheckReasons,
  };
}

export async function listStockAudits(department?: Department) {
  const audits = await db.stockAudit.findMany({
    where: department ? { department } : undefined,
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      createdBy: { select: { name: true, email: true } },
      startedBy: { select: { name: true, email: true } },
      completedBy: { select: { name: true, email: true } },
      scopeItems: {
        select: {
          isInScope: true,
          warehouseStatus: true,
          warehouseDifference: true,
          warehouseReason: true,
          checks: {
            select: { verificationStatus: true, needsFollowUp: true, reason: true },
          },
        },
      },
    },
  });

  return audits.map((a) => ({
    id: a.id,
    sessionCode: a.sessionCode,
    department: a.department,
    auditDate: a.auditDate.toISOString().slice(0, 10),
    status: a.status,
    notes: a.notes,
    snapshotAt: a.snapshotAt?.toISOString() ?? null,
    startedAt: a.startedAt?.toISOString() ?? null,
    completedAt: a.completedAt?.toISOString() ?? null,
    createdAt: a.createdAt.toISOString(),
    createdBy: a.createdBy,
    startedBy: a.startedBy,
    completedBy: a.completedBy,
    counts: computeAuditCounts(a.scopeItems),
  }));
}

export async function getStockAuditDetail(auditId: string) {
  const audit = await db.stockAudit.findUnique({
    where: { id: auditId },
    include: {
      createdBy: { select: { name: true, email: true } },
      startedBy: { select: { name: true, email: true } },
      completedBy: { select: { name: true, email: true } },
      logs: {
        orderBy: { createdAt: "desc" },
        include: { actor: { select: { name: true, email: true } } },
      },
      scopeItems: {
        orderBy: { item: { name: "asc" } },
        include: {
          item: { select: { id: true, name: true, department: true } },
          checks: {
            orderBy: { checkType: "asc" },
            include: {
              stockBorrowingLine: {
                select: {
                  id: true,
                  borrowing: {
                    select: {
                      roomNumberSnapshot: true,
                      primaryGuestNameSnapshot: true,
                    },
                  },
                },
              },
              maintenanceEntry: {
                select: { id: true, sourceType: true, status: true, notes: true },
              },
            },
          },
        },
      },
    },
  });

  if (!audit) return null;

  const itemIds = audit.scopeItems.map((si) => si.itemId);
  const [summaries, freezeMap] = await Promise.all([
    getItemStockSummaries(itemIds),
    audit.status === "ACTIVE" ? getActiveAuditFreezeState(db, itemIds) : Promise.resolve(new Map()),
  ]);

  return {
    id: audit.id,
    sessionCode: audit.sessionCode,
    department: audit.department,
    auditDate: audit.auditDate.toISOString().slice(0, 10),
    status: audit.status,
    notes: audit.notes,
    snapshotAt: audit.snapshotAt?.toISOString() ?? null,
    startedAt: audit.startedAt?.toISOString() ?? null,
    completedAt: audit.completedAt?.toISOString() ?? null,
    createdAt: audit.createdAt.toISOString(),
    createdBy: audit.createdBy,
    startedBy: audit.startedBy,
    completedBy: audit.completedBy,
    counts: computeAuditCounts(audit.scopeItems),
    scopeItems: audit.scopeItems.map((si) => {
      const summary = summaries.get(si.itemId);
      const freeze = freezeMap.get(si.itemId);
      return {
        id: si.id,
        itemId: si.itemId,
        itemName: si.item.name,
        department: si.item.department,
        isInScope: si.isInScope,
        reservedQty: si.reservedQty,
        currentAvailableStock: summary?.ready ?? 0,
        availableReserve: freeze?.availableReserve ?? si.reservedQty,
        liveInQty: freeze?.liveInQty ?? 0,
        liveOutQty: freeze?.liveOutQty ?? 0,
        snapshotWarehouseQty: si.snapshotWarehouseQty,
        snapshotBorrowedQty: si.snapshotBorrowedQty,
        snapshotMaintenanceQty: si.snapshotMaintenanceQty,
        borrowedInfoSnapshot: si.borrowedInfoSnapshot,
        maintenanceInfoSnapshot: si.maintenanceInfoSnapshot,
        warehouseStatus: si.warehouseStatus,
        warehouseQty: si.warehouseQty,
        expectedWarehouseQty: si.expectedWarehouseQty,
        warehouseDifference: si.warehouseDifference,
        warehouseReason: si.warehouseReason,
        systemNote: si.systemNote,
        countCutoffAt: si.countCutoffAt?.toISOString() ?? null,
        checks: si.checks.map((c) => ({
          id: c.id,
          checkType: c.checkType,
          expectedQty: c.expectedQty,
          verificationStatus: c.verificationStatus,
          verifiedQty: c.verifiedQty,
          reason: c.reason,
          needsFollowUp: c.needsFollowUp,
          referenceLabel:
            c.checkType === "BORROWED" && c.stockBorrowingLine
              ? `Kamar ${c.stockBorrowingLine.borrowing.roomNumberSnapshot} — ${c.stockBorrowingLine.borrowing.primaryGuestNameSnapshot}`
              : c.maintenanceEntry
                ? `Maintenance (${c.maintenanceEntry.sourceType}) — ${c.maintenanceEntry.notes}`
                : "-",
        })),
      };
    }),
    logs: audit.logs.map((l) => ({
      id: l.id,
      action: l.action,
      description: l.description,
      createdAt: l.createdAt.toISOString(),
      actor: l.actor,
    })),
  };
}

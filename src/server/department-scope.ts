import "server-only";

import type { Department } from "@/generated/prisma/enums";
import { db } from "@/server/db";

/** 403 for a mutation on an item that belongs to a department the actor may not operate. */
export function departmentForbidden() {
  return Response.json(
    { error: "DEPARTMENT_FORBIDDEN", message: "Barang ini bukan bagian dari departemen Anda." },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

/** Ids among `itemIds` that exist but sit outside `departments` (an empty scope denies every item). */
export async function itemsOutsideDepartments(
  itemIds: readonly string[],
  departments: readonly Department[],
) {
  if (!itemIds.length) return [];
  const rows = await db.item.findMany({
    where: { id: { in: [...itemIds] }, department: { notIn: [...departments] } },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

/** True when a legacy borrowing has lines but none of them belongs to an item inside `departments`. */
export async function isBorrowingOutsideDepartments(
  borrowingId: string,
  departments: readonly Department[],
) {
  const [total, visible] = await Promise.all([
    db.borrowingLine.count({ where: { borrowingId } }),
    db.borrowingLine.count({
      where: { borrowingId, unit: { item: { department: { in: [...departments] } } } },
    }),
  ]);
  return total > 0 && visible === 0;
}

export async function isItemOutsideDepartments(itemId: string, departments: readonly Department[]) {
  return (await itemsOutsideDepartments([itemId], departments)).length > 0;
}

export async function borrowingLinesOutsideDepartments(
  lineIds: readonly string[],
  departments: readonly Department[],
) {
  if (!lineIds.length) return false;
  const count = await db.stockBorrowingLine.count({
    where: { id: { in: [...lineIds] }, item: { department: { notIn: [...departments] } } },
  });
  return count > 0;
}

export async function isMaintenanceEntryOutsideDepartments(
  entryId: string,
  departments: readonly Department[],
) {
  const count = await db.stockMaintenanceEntry.count({
    where: { id: entryId, item: { department: { notIn: [...departments] } } },
  });
  return count > 0;
}

const unitKeys = new Set(["unitId"]);
const lineKeys = new Set(["borrowingLineId"]);
// ids of ITEM_UNIT audit events (missing report, loss confirmation, maintenance handover)
const eventKeys = new Set(["missingReportId", "lossConfirmationId", "handoverId", "maintenanceHandoverId"]);

function collectIds(value: unknown, out: { units: Set<string>; lines: Set<string>; events: Set<string> }, depth = 0) {
  if (depth > 6 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const entry of value.slice(0, 500)) collectIds(entry, out, depth + 1);
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") {
      if (unitKeys.has(key)) out.units.add(entry);
      else if (lineKeys.has(key)) out.lines.add(entry);
      else if (eventKeys.has(key)) out.events.add(entry);
    } else collectIds(entry, out, depth + 1);
  }
}

/**
 * Legacy unit-based requests name physical units directly (unitId) or indirectly (borrowing line,
 * missing report, loss confirmation, maintenance handover). True when any of them belongs to an
 * item outside `departments`.
 */
export async function legacyUnitBodyOutsideDepartments(
  body: unknown,
  departments: readonly Department[],
) {
  const ids = { units: new Set<string>(), lines: new Set<string>(), events: new Set<string>() };
  collectIds(body, ids);
  if (!ids.units.size && !ids.lines.size && !ids.events.size) return false;
  const count = await db.itemUnit.count({
    where: {
      item: { department: { notIn: [...departments] } },
      OR: [
        { id: { in: [...ids.units] } },
        { borrowingLines: { some: { id: { in: [...ids.lines] } } } },
        { id: { in: (await entityIdsOf(ids.events)) } },
      ],
    },
  });
  return count > 0;
}

async function entityIdsOf(eventIds: Set<string>) {
  if (!eventIds.size) return [];
  const events = await db.auditEvent.findMany({
    where: { id: { in: [...eventIds] }, entityType: "ITEM_UNIT" },
    select: { entityId: true },
  });
  return events.map((event) => event.entityId);
}

export async function isUnitOutsideDepartments(unitId: string, departments: readonly Department[]) {
  return (
    (await db.itemUnit.count({
      where: { id: unitId, item: { department: { notIn: [...departments] } } },
    })) > 0
  );
}

export async function isDeactivationRequestOutsideDepartments(
  requestId: string,
  departments: readonly Department[],
) {
  return (
    (await db.itemDeactivationRequest.count({
      where: { id: requestId, item: { department: { notIn: [...departments] } } },
    })) > 0
  );
}

/** True when a borrowing loss report belongs to an item outside `departments` (unknown ids are not "outside"). */
export async function isLossReportOutsideDepartments(reportId: string, departments: readonly Department[]) {
  return (
    (await db.borrowingLossReport.count({
      where: { id: reportId, borrowingLine: { unit: { item: { department: { notIn: [...departments] } } } } },
    })) > 0
  );
}

const lossReportPath = /\/borrowing-loss-reports\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/iu;

/** The loss report id named by a /borrowing-loss-reports/<id>/... request URL, if any. */
export function lossReportIdFromRequest(request: Request) {
  return lossReportPath.exec(new URL(request.url).pathname)?.[1] ?? null;
}

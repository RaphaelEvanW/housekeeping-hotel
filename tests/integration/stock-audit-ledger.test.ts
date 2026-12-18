import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";

import { db } from "../../src/server/db";
import { StockAuditError, completeStockAudit, startStockAudit } from "../../src/server/stock-audit";

let userId: string;
let itemId: string;
let locationId: string;
let auditId: string;
let scopeItemId: string;

beforeEach(async () => {
  const suffix = randomUUID();
  userId = (await db.user.create({ data: { name: "Audit ledger test", email: `${suffix}@example.test` } })).id;
  itemId = (await db.item.create({
    data: { name: `Audit ${suffix}`, normalizedName: `audit ${suffix}`, department: "FB", createdById: userId, updatedById: userId },
  })).id;
  locationId = (await db.location.create({ data: { code: `AUD-${suffix}`, name: "Gudang audit" } })).id;
  auditId = (await db.stockAudit.create({
    data: {
      sessionCode: `AUD-T-${suffix.slice(0, 8)}`,
      department: "FB",
      auditDate: new Date("2026-12-17T00:00:00.000Z"),
      createdById: userId,
      scopeItems: { create: { itemId, reservedQty: 0 } },
    },
    include: { scopeItems: true },
  })).scopeItems[0]!.auditId;
  scopeItemId = (await db.stockAuditScopeItem.findFirstOrThrow({ where: { auditId } })).id;
});

afterEach(async () => {
  await db.$transaction([
    db.stockAuditLog.deleteMany({ where: { auditId } }),
    db.stockAudit.deleteMany({ where: { id: auditId } }),
    db.stockMaintenanceEntry.deleteMany({ where: { itemId } }),
    db.stockMovement.deleteMany({ where: { itemId } }),
    db.stockBalance.deleteMany({ where: { itemId } }),
    db.item.deleteMany({ where: { id: itemId } }),
    db.location.deleteMany({ where: { id: locationId } }),
    db.user.deleteMany({ where: { id: userId } }),
  ]);
});

afterAll(() => db.$disconnect());

const balance = (status: "READY" | "IN_CARE" | "PENDING_VERIFICATION" | "MISSING", quantity: number) =>
  db.stockBalance.create({ data: { itemId, locationId, status, quantity } });

it("snapshots maintenance as stock in care plus stock pending verification", async () => {
  await balance("READY", 5);
  await balance("IN_CARE", 2);
  await balance("PENDING_VERIFICATION", 1);

  await db.$transaction((tx) => startStockAudit(tx, auditId, userId));

  const scope = await db.stockAuditScopeItem.findUniqueOrThrow({ where: { id: scopeItemId } });
  expect(scope.snapshotWarehouseQty).toBe(5);
  expect(scope.snapshotMaintenanceQty).toBe(3);
  expect(scope.snapshotBorrowedQty).toBe(0);
});

it("snapshots only what the audit transaction sees and keeps the numbers consistent with a maintenance entry", async () => {
  await balance("READY", 4);
  await balance("IN_CARE", 2);
  await db.stockMaintenanceEntry.create({
    data: { itemId, locationId, quantity: 2, status: "IN_MAINTENANCE", notes: "x", createdById: userId },
  });

  await db.$transaction((tx) => startStockAudit(tx, auditId, userId));

  const scope = await db.stockAuditScopeItem.findUniqueOrThrow({ where: { id: scopeItemId }, include: { checks: true } });
  expect(scope.snapshotMaintenanceQty).toBe(2);
  expect(scope.checks).toHaveLength(1);
  expect(scope.checks[0]).toMatchObject({ checkType: "MAINTENANCE", expectedQty: 2 });
});

async function activateWithShortage(readyQuantity: number, difference: number) {
  await balance("READY", readyQuantity);
  await db.$transaction((tx) => startStockAudit(tx, auditId, userId));
  await db.stockAuditScopeItem.update({
    where: { id: scopeItemId },
    data: {
      warehouseStatus: "TERVERIFIKASI",
      warehouseQty: readyQuantity + difference,
      expectedWarehouseQty: readyQuantity,
      warehouseDifference: difference,
      warehouseReason: "Selisih uji",
    },
  });
}

it("rejects a negative correction larger than the ready stock and writes nothing", async () => {
  await activateWithShortage(1, -3);
  // stock moved out after the count (e.g. borrowed) so only 1 unit is still ready

  const outcome = await db.$transaction((tx) => completeStockAudit(tx, auditId, userId)).catch((error: unknown) => error);

  expect(outcome).toBeInstanceOf(StockAuditError);
  expect((outcome as StockAuditError).code).toBe("INSUFFICIENT_READY_STOCK");
  expect((await db.stockBalance.findFirstOrThrow({ where: { itemId, status: "READY" } })).quantity).toBe(1);
  expect(await db.stockMovement.count({ where: { itemId } })).toBe(0);
  expect((await db.stockAudit.findUniqueOrThrow({ where: { id: auditId } })).status).toBe("ACTIVE");
});

it("applies a negative correction that the ready stock can cover and records the same quantity in the ledger", async () => {
  await activateWithShortage(5, -2);

  await db.$transaction((tx) => completeStockAudit(tx, auditId, userId));

  expect((await db.stockBalance.findFirstOrThrow({ where: { itemId, status: "READY" } })).quantity).toBe(3);
  const movements = await db.stockMovement.findMany({ where: { itemId } });
  expect(movements).toHaveLength(1);
  expect(movements[0]).toMatchObject({ movementType: "STOCK_ADJUSTMENT", quantity: 2 });
  expect((await db.stockAudit.findUniqueOrThrow({ where: { id: auditId } })).status).toBe("COMPLETED");
});

it("adds ready stock for a positive correction and records it in the ledger", async () => {
  await activateWithShortage(2, 3);

  await db.$transaction((tx) => completeStockAudit(tx, auditId, userId));

  const ready = await db.stockBalance.findMany({ where: { itemId, status: "READY" } });
  expect(ready.reduce((sum, row) => sum + row.quantity, 0)).toBe(5);
  expect(await db.stockMovement.count({ where: { itemId, movementType: "STOCK_ADJUSTMENT" } })).toBe(1);
});

-- CreateEnum
CREATE TYPE "Department" AS ENUM ('HK', 'FB');

-- AlterEnum
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'FB_STAFF';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'FB_SUPERVISOR';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'AUDIT';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'FRONT_OFFICE';
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'DUTY_MANAGER';

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('OPENING', 'STOCK_IN', 'BORROW', 'RETURN', 'CONDITION_TRANSFER', 'MAINTENANCE_RELEASE', 'STOCK_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "StockMovementStatus" AS ENUM ('OPENING', 'AVAILABLE', 'BORROWED', 'MAINTENANCE', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "StockMaintenanceSource" AS ENUM ('AVAILABLE', 'RETURN');

-- CreateEnum
CREATE TYPE "StockMaintenanceStatus" AS ENUM ('DRAFT', 'IN_MAINTENANCE', 'PARTIALLY_RELEASED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "StockAuditStatus" AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELED');

-- CreateEnum
CREATE TYPE "WarehouseCheckStatus" AS ENUM ('BELUM_DIPERIKSA', 'TERVERIFIKASI', 'BELUM_DAPAT_DIVERIFIKASI');

-- CreateEnum
CREATE TYPE "AuditCheckType" AS ENUM ('BORROWED', 'MAINTENANCE');

-- AlterTable
ALTER TABLE "item" ADD COLUMN "department" "Department" NOT NULL DEFAULT 'HK';

-- CreateIndex
CREATE INDEX "item_isActive_department_name_idx" ON "item"("isActive", "department", "name");

-- CreateTable
CREATE TABLE "stock_movement" (
    "id" TEXT NOT NULL,
    "movementKey" TEXT,
    "itemId" TEXT NOT NULL,
    "movementType" "StockMovementType" NOT NULL,
    "fromStatus" "StockMovementStatus" NOT NULL,
    "toStatus" "StockMovementStatus" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "referenceId" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_movement_quantity_positive" CHECK ("quantity" > 0)
);

-- CreateTable
CREATE TABLE "stock_maintenance_entry" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "sourceType" "StockMaintenanceSource" NOT NULL DEFAULT 'AVAILABLE',
    "stockReturnLineId" TEXT,
    "quantity" INTEGER NOT NULL,
    "releasedQuantity" INTEGER NOT NULL DEFAULT 0,
    "status" "StockMaintenanceStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "stock_maintenance_entry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_maintenance_entry_quantity_positive" CHECK ("quantity" > 0),
    CONSTRAINT "stock_maintenance_entry_released_bounds" CHECK ("releasedQuantity" >= 0 AND "releasedQuantity" <= "quantity")
);

-- CreateTable
CREATE TABLE "stock_maintenance_release" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "notes" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_maintenance_release_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_maintenance_release_quantity_positive" CHECK ("quantity" > 0)
);

-- CreateTable
CREATE TABLE "stock_audit" (
    "id" TEXT NOT NULL,
    "sessionCode" TEXT NOT NULL,
    "department" "Department" NOT NULL,
    "auditDate" DATE NOT NULL,
    "status" "StockAuditStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "snapshotAt" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3),
    "startedById" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "completedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_audit_scope_item" (
    "id" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "isInScope" BOOLEAN NOT NULL DEFAULT true,
    "reservedQty" INTEGER NOT NULL DEFAULT 0,
    "snapshotWarehouseQty" INTEGER,
    "snapshotBorrowedQty" INTEGER,
    "snapshotMaintenanceQty" INTEGER,
    "borrowedInfoSnapshot" TEXT,
    "maintenanceInfoSnapshot" TEXT,
    "warehouseStatus" "WarehouseCheckStatus" NOT NULL DEFAULT 'BELUM_DIPERIKSA',
    "warehouseQty" INTEGER,
    "expectedWarehouseQty" INTEGER,
    "warehouseDifference" INTEGER,
    "warehouseReason" TEXT,
    "systemNote" TEXT,
    "countCutoffAt" TIMESTAMPTZ(3),
    "warehouseCountedById" TEXT,
    "warehouseCountedAt" TIMESTAMPTZ(3),
    "warehouseUpdatedById" TEXT,
    "warehouseUpdatedAt" TIMESTAMPTZ(3),

    CONSTRAINT "stock_audit_scope_item_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_audit_scope_item_reserved_nonnegative" CHECK ("reservedQty" >= 0)
);

-- CreateTable
CREATE TABLE "stock_audit_check_detail" (
    "id" TEXT NOT NULL,
    "scopeItemId" TEXT NOT NULL,
    "checkType" "AuditCheckType" NOT NULL,
    "stockBorrowingLineId" TEXT,
    "maintenanceEntryId" TEXT,
    "expectedQty" INTEGER NOT NULL,
    "verificationStatus" "WarehouseCheckStatus" NOT NULL DEFAULT 'BELUM_DIPERIKSA',
    "verifiedQty" INTEGER,
    "reason" TEXT,
    "needsFollowUp" BOOLEAN NOT NULL DEFAULT false,
    "countedById" TEXT,
    "countedAt" TIMESTAMPTZ(3),
    "updatedById" TEXT,
    "updatedAt" TIMESTAMPTZ(3),

    CONSTRAINT "stock_audit_check_detail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_audit_log" (
    "id" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_movement_movementKey_key" ON "stock_movement"("movementKey");
CREATE INDEX "stock_movement_itemId_createdAt_idx" ON "stock_movement"("itemId", "createdAt");
CREATE INDEX "stock_movement_movementType_createdAt_idx" ON "stock_movement"("movementType", "createdAt");

CREATE UNIQUE INDEX "stock_maintenance_entry_stockReturnLineId_key" ON "stock_maintenance_entry"("stockReturnLineId");
CREATE INDEX "stock_maintenance_entry_itemId_status_idx" ON "stock_maintenance_entry"("itemId", "status");
CREATE INDEX "stock_maintenance_entry_status_createdAt_idx" ON "stock_maintenance_entry"("status", "createdAt");

CREATE INDEX "stock_maintenance_release_entryId_createdAt_idx" ON "stock_maintenance_release"("entryId", "createdAt");

CREATE UNIQUE INDEX "stock_audit_sessionCode_key" ON "stock_audit"("sessionCode");
CREATE INDEX "stock_audit_status_createdAt_idx" ON "stock_audit"("status", "createdAt");
CREATE INDEX "stock_audit_department_status_idx" ON "stock_audit"("department", "status");

CREATE UNIQUE INDEX "stock_audit_scope_item_auditId_itemId_key" ON "stock_audit_scope_item"("auditId", "itemId");
CREATE INDEX "stock_audit_scope_item_itemId_isInScope_idx" ON "stock_audit_scope_item"("itemId", "isInScope");

CREATE INDEX "stock_audit_check_detail_scopeItemId_idx" ON "stock_audit_check_detail"("scopeItemId");

CREATE INDEX "stock_audit_log_auditId_createdAt_idx" ON "stock_audit_log"("auditId", "createdAt");

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_maintenance_entry" ADD CONSTRAINT "stock_maintenance_entry_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_maintenance_entry" ADD CONSTRAINT "stock_maintenance_entry_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_maintenance_entry" ADD CONSTRAINT "stock_maintenance_entry_stockReturnLineId_fkey" FOREIGN KEY ("stockReturnLineId") REFERENCES "stock_return_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_maintenance_entry" ADD CONSTRAINT "stock_maintenance_entry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_maintenance_release" ADD CONSTRAINT "stock_maintenance_release_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "stock_maintenance_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_maintenance_release" ADD CONSTRAINT "stock_maintenance_release_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_maintenance_release" ADD CONSTRAINT "stock_maintenance_release_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_audit" ADD CONSTRAINT "stock_audit_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_audit" ADD CONSTRAINT "stock_audit_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_audit" ADD CONSTRAINT "stock_audit_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_audit_scope_item" ADD CONSTRAINT "stock_audit_scope_item_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "stock_audit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_audit_scope_item" ADD CONSTRAINT "stock_audit_scope_item_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_audit_check_detail" ADD CONSTRAINT "stock_audit_check_detail_scopeItemId_fkey" FOREIGN KEY ("scopeItemId") REFERENCES "stock_audit_scope_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_audit_check_detail" ADD CONSTRAINT "stock_audit_check_detail_stockBorrowingLineId_fkey" FOREIGN KEY ("stockBorrowingLineId") REFERENCES "stock_borrowing_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_audit_check_detail" ADD CONSTRAINT "stock_audit_check_detail_maintenanceEntryId_fkey" FOREIGN KEY ("maintenanceEntryId") REFERENCES "stock_maintenance_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_audit_log" ADD CONSTRAINT "stock_audit_log_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "stock_audit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_audit_log" ADD CONSTRAINT "stock_audit_log_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

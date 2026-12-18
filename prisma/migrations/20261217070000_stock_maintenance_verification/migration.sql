-- Quantity maintenance: handled stock waits for Supervisor verification before it is READY again.
ALTER TYPE "StockMovementStatus" ADD VALUE IF NOT EXISTS 'PENDING_VERIFICATION';

ALTER TABLE "stock_maintenance_entry"
  ADD COLUMN "pendingQuantity" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "stock_maintenance_entry_quantities_valid"
    CHECK ("pendingQuantity" >= 0 AND "releasedQuantity" >= 0 AND "releasedQuantity" + "pendingQuantity" <= "quantity");

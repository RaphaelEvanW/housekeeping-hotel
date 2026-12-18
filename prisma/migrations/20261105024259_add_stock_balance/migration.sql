-- CreateEnum
CREATE TYPE "StockBalanceStatus" AS ENUM ('READY', 'IN_CARE', 'PENDING_VERIFICATION', 'MISSING', 'LOST', 'RETIRED');

-- CreateTable
CREATE TABLE "stock_balance" (
    "itemId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "status" "StockBalanceStatus" NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "stock_balance_pkey" PRIMARY KEY ("itemId","locationId","status")
);

-- CreateIndex
CREATE INDEX "stock_balance_locationId_idx" ON "stock_balance"("locationId");

-- AddForeignKey
ALTER TABLE "stock_balance" ADD CONSTRAINT "stock_balance_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balance" ADD CONSTRAINT "stock_balance_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "stock_batch" ADD COLUMN     "initialLocationId" TEXT;

-- CreateTable
CREATE TABLE "stock_batch_photo" (
    "id" TEXT NOT NULL,
    "stockBatchId" TEXT NOT NULL,
    "photoKey" TEXT NOT NULL,

    CONSTRAINT "stock_batch_photo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_batch_photo_photoKey_key" ON "stock_batch_photo"("photoKey");

-- CreateIndex
CREATE INDEX "stock_batch_photo_stockBatchId_idx" ON "stock_batch_photo"("stockBatchId");

-- CreateIndex
CREATE INDEX "stock_batch_initialLocationId_idx" ON "stock_batch"("initialLocationId");

-- AddForeignKey
ALTER TABLE "stock_batch" ADD CONSTRAINT "stock_batch_initialLocationId_fkey" FOREIGN KEY ("initialLocationId") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_batch_photo" ADD CONSTRAINT "stock_batch_photo_stockBatchId_fkey" FOREIGN KEY ("stockBatchId") REFERENCES "stock_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

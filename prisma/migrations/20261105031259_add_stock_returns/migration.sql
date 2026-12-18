-- CreateTable
CREATE TABLE "stock_return_line" (
    "id" TEXT NOT NULL,
    "returnBatchId" TEXT NOT NULL,
    "stockBorrowingLineId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "condition" "UnitCondition" NOT NULL,
    "needsCare" BOOLEAN NOT NULL,

    CONSTRAINT "stock_return_line_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "stock_return_line"
ADD CONSTRAINT "stock_return_line_quantity_positive"
CHECK ("quantity" > 0);

-- CreateTable
CREATE TABLE "stock_return_photo" (
    "id" TEXT NOT NULL,
    "returnBatchId" TEXT NOT NULL,
    "photoKey" TEXT NOT NULL,

    CONSTRAINT "stock_return_photo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_return_line_returnBatchId_idx" ON "stock_return_line"("returnBatchId");

-- CreateIndex
CREATE INDEX "stock_return_line_stockBorrowingLineId_idx" ON "stock_return_line"("stockBorrowingLineId");

-- CreateIndex
CREATE INDEX "stock_return_line_locationId_idx" ON "stock_return_line"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_return_photo_photoKey_key" ON "stock_return_photo"("photoKey");

-- CreateIndex
CREATE INDEX "stock_return_photo_returnBatchId_idx" ON "stock_return_photo"("returnBatchId");

-- AddForeignKey
ALTER TABLE "stock_return_line" ADD CONSTRAINT "stock_return_line_returnBatchId_fkey" FOREIGN KEY ("returnBatchId") REFERENCES "return_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_return_line" ADD CONSTRAINT "stock_return_line_stockBorrowingLineId_fkey" FOREIGN KEY ("stockBorrowingLineId") REFERENCES "stock_borrowing_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_return_line" ADD CONSTRAINT "stock_return_line_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_return_photo" ADD CONSTRAINT "stock_return_photo_returnBatchId_fkey" FOREIGN KEY ("returnBatchId") REFERENCES "return_batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

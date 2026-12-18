-- CreateTable
CREATE TABLE "stock_borrowing_photo" (
    "id" TEXT NOT NULL,
    "borrowingId" TEXT NOT NULL,
    "photoKey" TEXT NOT NULL,

    CONSTRAINT "stock_borrowing_photo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_issue_allocation" (
    "id" TEXT NOT NULL,
    "stockBorrowingLineId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "stock_issue_allocation_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "stock_issue_allocation"
ADD CONSTRAINT "stock_issue_allocation_quantity_positive"
CHECK ("quantity" > 0);

-- CreateIndex
CREATE UNIQUE INDEX "stock_borrowing_photo_photoKey_key" ON "stock_borrowing_photo"("photoKey");

-- CreateIndex
CREATE INDEX "stock_borrowing_photo_borrowingId_idx" ON "stock_borrowing_photo"("borrowingId");

-- CreateIndex
CREATE INDEX "stock_issue_allocation_locationId_idx" ON "stock_issue_allocation"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_issue_allocation_stockBorrowingLineId_locationId_key" ON "stock_issue_allocation"("stockBorrowingLineId", "locationId");

-- AddForeignKey
ALTER TABLE "stock_borrowing_photo" ADD CONSTRAINT "stock_borrowing_photo_borrowingId_fkey" FOREIGN KEY ("borrowingId") REFERENCES "borrowing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_issue_allocation" ADD CONSTRAINT "stock_issue_allocation_stockBorrowingLineId_fkey" FOREIGN KEY ("stockBorrowingLineId") REFERENCES "stock_borrowing_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_issue_allocation" ADD CONSTRAINT "stock_issue_allocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

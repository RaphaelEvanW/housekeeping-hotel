-- CreateTable
CREATE TABLE "stock_borrowing_line" (
    "id" TEXT NOT NULL,
    "borrowingId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "issuedQuantity" INTEGER NOT NULL,
    "outstandingQuantity" INTEGER NOT NULL,

    CONSTRAINT "stock_borrowing_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_borrowing_line_borrowingId_idx" ON "stock_borrowing_line"("borrowingId");

-- CreateIndex
CREATE INDEX "stock_borrowing_line_itemId_idx" ON "stock_borrowing_line"("itemId");

-- AddForeignKey
ALTER TABLE "stock_borrowing_line" ADD CONSTRAINT "stock_borrowing_line_borrowingId_fkey" FOREIGN KEY ("borrowingId") REFERENCES "borrowing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_borrowing_line" ADD CONSTRAINT "stock_borrowing_line_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_borrowing_line"
ADD CONSTRAINT "stock_borrowing_line_quantity_bounds"
CHECK (
  "issuedQuantity" > 0
  AND "outstandingQuantity" BETWEEN 0 AND "issuedQuantity"
);

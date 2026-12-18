ALTER TABLE "stock_balance"
ADD CONSTRAINT "stock_balance_quantity_nonnegative"
CHECK ("quantity" >= 0);

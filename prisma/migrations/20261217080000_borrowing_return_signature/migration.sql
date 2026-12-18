-- Guest signature captured at borrowing and return time (nullable: earlier test data has none).
ALTER TABLE "borrowing" ADD COLUMN "signatureKey" TEXT, ADD COLUMN "signerName" TEXT;
ALTER TABLE "return_batch" ADD COLUMN "signatureKey" TEXT, ADD COLUMN "signerName" TEXT;
CREATE UNIQUE INDEX "borrowing_signatureKey_key" ON "borrowing"("signatureKey");
CREATE UNIQUE INDEX "return_batch_signatureKey_key" ON "return_batch"("signatureKey");

-- Guest registration now only requires a room number (owner decision, Dec 2026).
-- Existing columns and data are kept; only the NOT NULL constraints are relaxed.
ALTER TABLE "guest_visit" ALTER COLUMN "primaryGuestName" DROP NOT NULL;
ALTER TABLE "guest_visit" ALTER COLUMN "normalizedPrimaryGuestName" DROP NOT NULL;
ALTER TABLE "guest_visit" ALTER COLUMN "checkInDate" DROP NOT NULL;
ALTER TABLE "guest_visit" ALTER COLUMN "plannedCheckoutDate" DROP NOT NULL;

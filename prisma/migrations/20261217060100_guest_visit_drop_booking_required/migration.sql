-- Room-only registrations carry a registration hash but no booking number.
ALTER TABLE "guest_visit" DROP CONSTRAINT "guest_visit_registration_booking_required";

import { z } from "zod";

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .transform((value) => value.replace(/\s+/gu, " "));

const bookingNumber = text(100).refine(
  (value) => !/^(?:nomor booking )?tidak tersedia$/iu.test(value),
  "Masukkan nomor booking yang tercatat.",
);

export const guestVisitIdSchema = z.string().uuid();
export const checkoutGuestVisitInputSchema = z
  .object({ acknowledgeOutstanding: z.boolean().default(false) })
  .strict();
export const updateGuestVisitInputSchema = z
  .object({
    expectedUpdatedAt: z.iso.datetime(),
    primaryGuestName: text(200).optional(),
    roomNumber: text(30).optional(),
    bookingNumber: bookingNumber.optional(),
    reason: z.string().trim().min(1).max(2000),
    // Existing FE sends false; acknowledgement can no longer bypass a conflict.
    acknowledgeDuplicate: z.literal(false).default(false),
  })
  .strict()
  .refine(
    (input) =>
      input.primaryGuestName !== undefined ||
      input.roomNumber !== undefined ||
      input.bookingNumber !== undefined,
    {
      path: ["primaryGuestName"],
      message: "Isi data kunjungan yang ingin diubah.",
    },
  );

// Owner decision (Dec 2026): a new visit is registered with the room number only.
export const registerGuestVisitInputSchema = z
  .object({
    requestId: guestVisitIdSchema,
    roomNumber: text(30),
  })
  .strict();

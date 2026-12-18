import { z } from "zod";

export const issueStockBorrowingInputSchema = z.object({
  requestId: z.string().uuid(),
  // Either an existing visit or a room number; a room number resolves to (or opens) its STAYING visit.
  guestVisitId: z.string().uuid().optional(),
  roomNumber: z
    .string()
    .trim()
    .min(1)
    .max(30)
    .transform((value) => value.replace(/\s+/gu, " "))
    .optional(),
  signerName: z.string().trim().min(1).max(100).optional(),
  lines: z.array(z.object({
    itemId: z.string().uuid(),
    quantity: z.number().int().min(1).max(100),
  }).strict()).min(1).max(100),
}).strict().superRefine((input, context) => {
  if ((input.guestVisitId === undefined) === (input.roomNumber === undefined)) {
    context.addIssue({
      code: "custom",
      path: ["roomNumber"],
      message: "Isi nomor kamar.",
    });
  }
  if (new Set(input.lines.map((line) => line.itemId)).size !== input.lines.length) {
    context.addIssue({
      code: "custom",
      path: ["lines"],
      message: "Gabungkan jumlah untuk barang yang sama dalam satu baris.",
    });
  }
});

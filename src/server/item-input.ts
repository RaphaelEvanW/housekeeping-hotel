import { z } from "zod";

export const itemNameSchema = z
  .string()
  .trim()
  .min(1, "Nama jenis barang wajib diisi.")
  .max(100, "Nama jenis barang maksimal 100 karakter.")
  .transform((name) => name.replace(/\s+/gu, " "));

export const createItemInputSchema = z.object({
  name: itemNameSchema,
  description: z.string().trim().max(2000, "Deskripsi maksimal 2000 karakter.").optional(),
  /** Only meaningful for accounts that operate both departments; checked against their roles on the server. */
  department: z.enum(["HK", "FB"]).optional(),
});

export const updateItemInputSchema = z
  .object({
    name: itemNameSchema,
    description: z
      .string()
      .trim()
      .max(2000, "Deskripsi maksimal 2000 karakter.")
      .optional(),
  })
  .strict();

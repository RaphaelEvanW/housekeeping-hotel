import "server-only";

import sharp from "sharp";

import { InvalidUnitPhotoError, removeUnitPhoto, storeUnitPhoto } from "@/server/unit-photo";

export const MAX_SIGNATURE_BYTES = 300 * 1024;
const MIN_INK_PIXELS = 60;

/** Validates a drawn signature (PNG), flattens it on white and re-encodes it as a small WebP. */
export async function prepareSignature(file: File): Promise<Buffer> {
  if (file.size === 0 || file.size > MAX_SIGNATURE_BYTES) {
    throw new InvalidUnitPhotoError("Tanda tangan tidak valid atau terlalu besar.");
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!isPng) throw new InvalidUnitPhotoError("Tanda tangan harus berupa gambar PNG.");

  try {
    const flat = sharp(bytes, { limitInputPixels: 4_000_000 })
      .flatten({ background: "#ffffff" })
      .resize({ width: 800, height: 400, fit: "inside", withoutEnlargement: true })
      .greyscale();
    const { data } = await flat.clone().raw().toBuffer({ resolveWithObject: true });
    let ink = 0;
    for (const value of data) if (value < 160) ink += 1;
    if (ink < MIN_INK_PIXELS) throw new InvalidUnitPhotoError("Tanda tangan masih kosong.");

    return await flat.webp({ quality: 90 }).toBuffer();
  } catch (error) {
    if (error instanceof InvalidUnitPhotoError) throw error;
    throw new InvalidUnitPhotoError("Tanda tangan tidak dapat dibaca.");
  }
}

export async function storeSignature(file: File) {
  return storeUnitPhoto(await prepareSignature(file));
}

export { removeUnitPhoto as removeSignature };

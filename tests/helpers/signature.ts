import sharp from "sharp";

/** A drawn-looking signature PNG (black strokes on transparent background). */
export async function signaturePng() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120"><path d="M10 100 C60 10 90 110 150 40 S250 90 290 20" stroke="#000" stroke-width="6" fill="none"/></svg>`;
  const bytes = await sharp(Buffer.from(svg)).png().toBuffer();
  return new File([new Uint8Array(bytes)], "signature.png", { type: "image/png" });
}

/** A PNG with no ink at all. */
export async function blankSignaturePng() {
  const bytes = await sharp({ create: { width: 300, height: 120, channels: 4, background: "#ffffff" } }).png().toBuffer();
  return new File([new Uint8Array(bytes)], "signature.png", { type: "image/png" });
}

import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  auditPhotoFiles,
  type PhotoReference,
} from "../../src/server/photo-storage-audit";

let root: string;
let itemRoot: string;
let unitRoot: string;

function reference(
  key: string,
  scope: PhotoReference["scope"] = "item",
): PhotoReference {
  return {
    scope,
    key,
    source: scope === "item" ? "ITEM_PHOTO" : "UNIT_PHOTO",
    id: randomUUID(),
  };
}

function encodedImage(format: "webp" | "png" = "webp") {
  return sharp({
    create: {
      width: 16,
      height: 12,
      channels: 3,
      background: "#49372b",
    },
  }).toFormat(format).toBuffer();
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "housekeeping-photo-audit-"));
  itemRoot = join(root, "items");
  unitRoot = join(root, "units");
  await mkdir(itemRoot);
  await mkdir(unitRoot);

  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("ITEM_PHOTO_DIR", itemRoot);
  vi.stubEnv("UNIT_PHOTO_DIR", unitRoot);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

it("accepts an empty reference set without creating files", async () => {
  expect(await auditPhotoFiles([])).toEqual({
    referenceCount: 0,
    fileCount: 0,
    validFileCount: 0,
    issues: [],
  });
});

it("deduplicates shared catalog and replacement files while retaining references", async () => {
  const itemKey = `${randomUUID()}.webp`;
  const unitKey = `${randomUUID()}.webp`;
  await writeFile(join(itemRoot, itemKey), "catalog bytes");
  await writeFile(join(unitRoot, unitKey), "replacement bytes");

  const references: PhotoReference[] = [
    { ...reference(itemKey), source: "ITEM_COVER" },
    reference(itemKey),
    reference(unitKey, "unit"),
    { ...reference(unitKey, "unit"), source: "SETTLEMENT_PHOTO" },
  ];

  expect(await auditPhotoFiles(references)).toEqual({
    referenceCount: 4,
    fileCount: 2,
    validFileCount: 2,
    issues: [],
  });
});

it("checks the same key separately in item and unit storage", async () => {
  const key = `${randomUUID()}.webp`;
  await writeFile(join(itemRoot, key), "catalog bytes");

  const item = reference(key);
  const unit = reference(key, "unit");
  expect(await auditPhotoFiles([item, unit])).toEqual({
    referenceCount: 2,
    fileCount: 2,
    validFileCount: 1,
    issues: [{
      scope: "unit",
      key,
      problem: "MISSING",
      references: [{ source: unit.source, id: unit.id }],
    }],
  });
});

it("reports missing, empty and non-file paths without changing valid files", async () => {
  const validKey = `${randomUUID()}.webp`;
  const emptyKey = `${randomUUID()}.webp`;
  const directoryKey = `${randomUUID()}.webp`;
  const missingKey = `${randomUUID()}.webp`;

  await writeFile(join(itemRoot, validKey), "unchanged bytes");
  await writeFile(join(itemRoot, emptyKey), "");
  await mkdir(join(itemRoot, directoryKey));

  const result = await auditPhotoFiles([
    reference(validKey),
    reference(emptyKey),
    reference(directoryKey),
    reference(missingKey),
  ]);

  expect(result).toMatchObject({
    referenceCount: 4,
    fileCount: 4,
    validFileCount: 1,
  });
  expect(result.issues).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: emptyKey, problem: "EMPTY" }),
    expect.objectContaining({ key: directoryKey, problem: "NOT_FILE" }),
    expect.objectContaining({ key: missingKey, problem: "MISSING" }),
  ]));
  expect(result.issues).toHaveLength(3);
  expect(await readFile(join(itemRoot, validKey), "utf8"))
    .toBe("unchanged bytes");
});

it("rejects traversal keys even when the outside file exists", async () => {
  await writeFile(join(root, "outside.webp"), "private bytes");

  const result = await auditPhotoFiles([
    reference("../outside.webp"),
  ]);
  expect(result.issues).toMatchObject([{
    key: "../outside.webp",
    problem: "INVALID_KEY",
  }]);
  expect(await readFile(join(root, "outside.webp"), "utf8"))
    .toBe("private bytes");
});

it("retains every affected reference for a missing shared file", async () => {
  const key = `${randomUUID()}.webp`;
  const unit = reference(key, "unit");
  const settlement: PhotoReference = {
    ...reference(key, "unit"),
    source: "SETTLEMENT_PHOTO",
  };

  const result = await auditPhotoFiles([unit, settlement]);
  expect(result).toEqual({
    referenceCount: 2,
    fileCount: 1,
    validFileCount: 0,
    issues: [{
      scope: "unit",
      key,
      problem: "MISSING",
      references: [
        { source: unit.source, id: unit.id },
        { source: settlement.source, id: settlement.id },
      ],
    }],
  });
});

it("keeps basic audit compatible while deep audit rejects non-image bytes", async () => {
  const key = `${randomUUID()}.webp`;
  const bytes = Buffer.from("non-empty but not an image");
  await writeFile(join(itemRoot, key), bytes);
  const references = [reference(key)];

  expect(await auditPhotoFiles(references)).toMatchObject({
    validFileCount: 1,
    issues: [],
  });

  expect(await auditPhotoFiles(references, {
    decodeImages: true,
  })).toMatchObject({
    referenceCount: 1,
    fileCount: 1,
    validFileCount: 0,
    issues: [{
      scope: "item",
      key,
      problem: "INVALID_IMAGE",
    }],
  });

  expect(await readFile(join(itemRoot, key))).toEqual(bytes);
});

it.each(["item", "unit"] as const)(
  "fully decodes a valid static WebP in %s storage",
  async scope => {
    const key = `${randomUUID()}.webp`;
    const bytes = await encodedImage();
    const directory = scope === "item" ? itemRoot : unitRoot;
    await writeFile(join(directory, key), bytes);

    expect(await auditPhotoFiles([reference(key, scope)], {
      decodeImages: true,
    })).toEqual({
      referenceCount: 1,
      fileCount: 1,
      validFileCount: 1,
      issues: [],
    });
    expect(await readFile(join(directory, key))).toEqual(bytes);
  },
);

it("rejects a PNG stored under a WebP key in deep mode", async () => {
  const key = `${randomUUID()}.webp`;
  await writeFile(join(itemRoot, key), await encodedImage("png"));

  const result = await auditPhotoFiles([reference(key)], {
    decodeImages: true,
  });
  expect(result.issues).toMatchObject([{
    key,
    problem: "INVALID_IMAGE",
  }]);
});

it("reports a truncated WebP without changing the stored bytes", async () => {
  const key = `${randomUUID()}.webp`;
  const bytes = (await encodedImage()).subarray(0, 12);
  await writeFile(join(unitRoot, key), bytes);

  const result = await auditPhotoFiles([reference(key, "unit")], {
    decodeImages: true,
  });
  expect(result).toMatchObject({
    validFileCount: 0,
    issues: [{
      scope: "unit",
      key,
      problem: "INVALID_IMAGE",
    }],
  });
  expect(await readFile(join(unitRoot, key))).toEqual(bytes);
});

it("retains both references when shared replacement evidence is corrupt", async () => {
  const key = `${randomUUID()}.webp`;
  await writeFile(join(unitRoot, key), "corrupt image");
  const unit = reference(key, "unit");
  const settlement: PhotoReference = {
    ...reference(key, "unit"),
    source: "SETTLEMENT_PHOTO",
  };

  expect(await auditPhotoFiles([unit, settlement], {
    decodeImages: true,
  })).toEqual({
    referenceCount: 2,
    fileCount: 1,
    validFileCount: 0,
    issues: [{
      scope: "unit",
      key,
      problem: "INVALID_IMAGE",
      references: [
        { source: unit.source, id: unit.id },
        { source: settlement.source, id: settlement.id },
      ],
    }],
  });
});

it("preserves missing-file reporting in deep mode", async () => {
  const missing = reference(`${randomUUID()}.webp`);

  const result = await auditPhotoFiles([missing], {
    decodeImages: true,
  });
  expect(result.issues).toMatchObject([{
    key: missing.key,
    problem: "MISSING",
  }]);
});

it("lists unreferenced files separately from invalid referenced files", async () => {
  const referencedKey = `${randomUUID()}.webp`;
  const unreferencedKey = `${randomUUID()}.webp`;
  await writeFile(join(itemRoot, referencedKey), "referenced bytes");
  await writeFile(join(itemRoot, unreferencedKey), "unreferenced bytes");

  const result = await auditPhotoFiles([reference(referencedKey)], {
    includeUnreferenced: true,
  });

  expect(result).toEqual({
    referenceCount: 1,
    fileCount: 1,
    validFileCount: 1,
    issues: [],
    unreferencedCount: 1,
    unreferencedFiles: [{ scope: "item", key: unreferencedKey }],
  });
  expect(await readFile(join(itemRoot, unreferencedKey), "utf8"))
    .toBe("unreferenced bytes");
});

it("does not treat an item reference as a reference to the same key in unit storage", async () => {
  const key = `${randomUUID()}.webp`;
  await writeFile(join(itemRoot, key), "catalog bytes");
  await writeFile(join(unitRoot, key), "unit bytes");

  const result = await auditPhotoFiles([reference(key)], {
    includeUnreferenced: true,
  });

  expect(result.unreferencedFiles).toEqual([{ scope: "unit", key }]);
});

it("retains shared replacement evidence when either reference still exists", async () => {
  const key = `${randomUUID()}.webp`;
  await writeFile(join(unitRoot, key), "shared evidence");
  const settlement: PhotoReference = {
    ...reference(key, "unit"),
    source: "SETTLEMENT_PHOTO",
  };

  const result = await auditPhotoFiles([settlement], {
    includeUnreferenced: true,
  });

  expect(result.unreferencedCount).toBe(0);
  expect(result.unreferencedFiles).toEqual([]);
});

it("does not recurse into directories or report unrelated filenames", async () => {
  const nestedDirectory = `${randomUUID()}.webp`;
  await mkdir(join(itemRoot, nestedDirectory));
  await writeFile(
    join(itemRoot, nestedDirectory, `${randomUUID()}.webp`),
    "nested bytes",
  );
  await writeFile(join(itemRoot, "notes.txt"), "unrelated file");

  const result = await auditPhotoFiles([], {
    includeUnreferenced: true,
  });

  expect(result.unreferencedCount).toBe(0);
  expect(result.unreferencedFiles).toEqual([]);
});

it("accepts absent storage directories when no photos are referenced", async () => {
  await rm(itemRoot, { recursive: true });
  await rm(unitRoot, { recursive: true });

  const result = await auditPhotoFiles([], {
    includeUnreferenced: true,
  });

  expect(result).toEqual({
    referenceCount: 0,
    fileCount: 0,
    validFileCount: 0,
    issues: [],
    unreferencedCount: 0,
    unreferencedFiles: [],
  });
});

it("does not add an inventory report unless explicitly requested", async () => {
  await writeFile(join(itemRoot, `${randomUUID()}.webp`), "unused bytes");

  expect(await auditPhotoFiles([])).toEqual({
    referenceCount: 0,
    fileCount: 0,
    validFileCount: 0,
    issues: [],
  });
});

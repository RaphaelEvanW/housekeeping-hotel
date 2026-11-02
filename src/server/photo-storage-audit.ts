import "server-only";

import { lstat, open, readdir, readFile } from "node:fs/promises";
import sharp from "sharp";
import { InvalidItemPhotoError, photoPath } from "./item-photo";

export type PhotoReference = {
  scope: "item" | "unit";
  key: string;
  source: "ITEM_COVER" | "ITEM_PHOTO" | "UNIT_PHOTO" | "SETTLEMENT_PHOTO";
  id: string;
};

type Problem =
  | "INVALID_KEY"
  | "MISSING"
  | "NOT_FILE"
  | "EMPTY"
  | "UNREADABLE"
  | "INVALID_IMAGE";

async function checkFile(
  scope: PhotoReference["scope"],
  key: string,
  decodeImages: boolean,
): Promise<Problem | null> {
  try {
    const { file } = photoPath(key, scope);
    const metadata = await lstat(file);
    if (!metadata.isFile()) return "NOT_FILE";
    if (metadata.size === 0) return "EMPTY";

    const handle = await open(file, "r");
    try {
      const result = await handle.read(Buffer.alloc(1), 0, 1, 0);
      if (result.bytesRead !== 1) return "EMPTY";

      if (decodeImages) {
        try {
          const image = sharp(await readFile(file), {
            limitInputPixels: 20_000_000,
            failOn: "warning",
          });
          const imageMetadata = await image.metadata();
          if (imageMetadata.format !== "webp" || (imageMetadata.pages ?? 1) !== 1) {
            return "INVALID_IMAGE";
          }
          await image.stats();
        } catch {
          return "INVALID_IMAGE";
        }
      }

      return null;
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error instanceof InvalidItemPhotoError) return "INVALID_KEY";
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return "MISSING";
    }
    return "UNREADABLE";
  }
}

async function findUnreferencedFiles(referenced: ReadonlySet<string>) {
  const candidates: { scope: PhotoReference["scope"]; key: string }[] = [];
  const probeKey = "00000000-0000-0000-0000-000000000000.webp";

  for (const scope of ["item", "unit"] as const) {
    const { root } = photoPath(probeKey, scope);
    const entries = await readdir(root, { withFileTypes: true }).catch(
      (error: unknown) => {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") {
          return [];
        }
        throw error;
      },
    );

    for (const entry of entries) {
      if (!entry.isFile()) continue;

      try {
        photoPath(entry.name, scope);
      } catch (error) {
        if (error instanceof InvalidItemPhotoError) continue;
        throw error;
      }

      if (!referenced.has(`${scope}:${entry.name}`)) {
        candidates.push({ scope, key: entry.name });
      }
    }
  }

  return candidates.sort((left, right) =>
    left.scope.localeCompare(right.scope) || left.key.localeCompare(right.key),
  );
}

export async function auditPhotoFiles(
  references: readonly PhotoReference[],
  options: {
    decodeImages?: boolean;
    includeUnreferenced?: boolean;
  } = {},
) {
  const files = new Map<string, {
    scope: PhotoReference["scope"];
    key: string;
    references: { source: PhotoReference["source"]; id: string }[];
  }>();

  for (const reference of references) {
    const identity = `${reference.scope}:${reference.key}`;
    let entry = files.get(identity);
    if (!entry) {
      entry = {
        scope: reference.scope,
        key: reference.key,
        references: [],
      };
      files.set(identity, entry);
    }
    entry.references.push({ source: reference.source, id: reference.id });
  }

  const issues: {
    scope: PhotoReference["scope"];
    key: string;
    problem: Problem;
    references: { source: PhotoReference["source"]; id: string }[];
  }[] = [];

  for (const file of files.values()) {
    const problem = await checkFile(
      file.scope,
      file.key,
      options.decodeImages === true,
    );
    if (problem) issues.push({ ...file, problem });
  }

  const unreferencedFiles = options.includeUnreferenced
    ? await findUnreferencedFiles(new Set(files.keys()))
    : undefined;

  return {
    referenceCount: references.length,
    fileCount: files.size,
    validFileCount: files.size - issues.length,
    issues,
    ...(unreferencedFiles !== undefined ? {
      unreferencedCount: unreferencedFiles.length,
      unreferencedFiles,
    } : {}),
  };
}

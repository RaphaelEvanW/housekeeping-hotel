import { loadEnvConfig } from "@next/env";
import type { PhotoReference } from "../src/server/photo-storage-audit";

async function main() {
  const args = process.argv.slice(2);
  const allowedArguments = new Set(["--decode", "--unreferenced"]);
  if (
    args.some(argument => !allowedArguments.has(argument)) ||
    new Set(args).size !== args.length
  ) {
    console.error(
      "Penggunaan: npm.cmd run photos:audit -- [--decode] [--unreferenced]",
    );
    process.exitCode = 2;
    return;
  }
  const decodeImages = args.includes("--decode");
  const includeUnreferenced = args.includes("--unreferenced");

  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

  const [{ db }, { Prisma }, { auditPhotoFiles }] = await Promise.all([
    import("../src/server/db"),
    import("../src/generated/prisma/client"),
    import("../src/server/photo-storage-audit"),
  ]);

  try {
    const references = await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;

      const [covers, catalog, units, settlements] = await Promise.all([
        tx.item.findMany({
          where: { photoKey: { not: null } },
          select: { id: true, photoKey: true },
        }),
        tx.itemPhoto.findMany({
          select: { id: true, photoKey: true },
        }),
        tx.itemUnitPhoto.findMany({
          select: { id: true, photoKey: true },
        }),
        tx.borrowingLossSettlementPhoto.findMany({
          select: { id: true, photoKey: true },
        }),
      ]);

      const result: PhotoReference[] = [
        ...covers.map(row => ({
          scope: "item" as const,
          source: "ITEM_COVER" as const,
          id: row.id,
          key: row.photoKey!,
        })),
        ...catalog.map(row => ({
          scope: "item" as const,
          source: "ITEM_PHOTO" as const,
          id: row.id,
          key: row.photoKey,
        })),
        ...units.map(row => ({
          scope: "unit" as const,
          source: "UNIT_PHOTO" as const,
          id: row.id,
          key: row.photoKey,
        })),
        ...settlements.map(row => ({
          scope: "unit" as const,
          source: "SETTLEMENT_PHOTO" as const,
          id: row.id,
          key: row.photoKey,
        })),
      ];
      return result;
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 15_000,
    });

    const result = await auditPhotoFiles(references, {
      decodeImages,
      includeUnreferenced,
    });
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      mode: decodeImages ? "DECODE" : "FILES",
      ...result,
    }, null, 2));
    process.exitCode = result.issues.length === 0 ? 0 : 1;
  } finally {
    await db.$disconnect();
  }
}

main().catch(() => {
  console.error(
    "Pemeriksaan foto gagal. Periksa koneksi database, schema, dan konfigurasi penyimpanan.",
  );
  process.exitCode = 2;
});

import { loadEnvConfig } from "@next/env";

import {
  buildLegacyStockPlan,
  checkPlanConsistency,
  type LegacyOutstandingLine,
  type LegacyUnit,
} from "./legacy-stock-backfill-plan";

/**
 * Copies local legacy unit data into the quantity stock model.
 * Local PostgreSQL only; nothing is imported from AppSheet and no legacy table
 * is changed or deleted.
 *
 *   npm.cmd run db:backfill-legacy-stock                (dry run, default)
 *   npm.cmd run db:backfill-legacy-stock -- --execute   (writes)
 *
 * A dry run performs every write inside the transaction (so constraints are
 * really exercised) and then rolls it back.
 */

const MARKER_PREFIX = "BACKFILL-";
class DryRunRollback extends Error {}

function assertLocalDevDatabase() {
  if (process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test") {
    throw new Error("Script ini hanya untuk development.");
  }
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/housekeeping_dev"
  ) {
    throw new Error("Script ini hanya boleh berjalan pada DB lokal housekeeping_dev.");
  }
}

async function main() {
  loadEnvConfig(process.cwd(), true);
  assertLocalDevDatabase();
  const execute = process.argv.includes("--execute");
  const { db } = await import("../src/server/db");

  try {
    await db.$transaction(
      async (tx) => {
        // Idempotency guard: refuse if either target already holds data.
        const [balances, lines, marker] = await Promise.all([
          tx.stockBalance.count(),
          tx.stockBorrowingLine.count(),
          tx.stockMovement.count({ where: { movementKey: { startsWith: MARKER_PREFIX } } }),
        ]);
        if (marker > 0 || balances > 0 || lines > 0) {
          throw new Error(
            `Ditolak: stock_balance=${balances}, stock_borrowing_line=${lines}, ` +
              `penanda backfill=${marker}. Backfill hanya untuk target yang masih kosong.`,
          );
        }

        const locations = await tx.location.findMany({
          where: { code: { in: ["HK_MAIN_STORAGE", "FB_MAIN_STORAGE"] } },
          select: { id: true, code: true },
        });
        const main = {
          HK: locations.find((l) => l.code === "HK_MAIN_STORAGE")?.id,
          FB: locations.find((l) => l.code === "FB_MAIN_STORAGE")?.id,
        };
        if (!main.HK || !main.FB) throw new Error("Lokasi HK_MAIN_STORAGE/FB_MAIN_STORAGE belum ada. Jalankan db:seed.");

        const units = await tx.$queryRaw<LegacyUnit[]>`
          SELECT u.id, u."itemId", i.department::text AS department, u."locationId",
            l.code AS "locationCode", u.lifecycle::text AS lifecycle, u.custody::text AS custody,
            u.condition::text AS condition, u.readiness::text AS readiness,
            u."lossState"::text AS "lossState", u."createdById",
            EXISTS (
              SELECT 1 FROM borrowing_line bl WHERE bl."unitId" = u.id AND bl.status = 'OUTSTANDING'
            ) AS outstanding
          FROM item_unit u
          JOIN item i ON i.id = u."itemId"
          LEFT JOIN location l ON l.id = u."locationId"
        `;
        const outstandingLines = (
          await tx.$queryRaw<{ borrowingId: string; itemId: string; quantity: bigint }[]>`
            SELECT bl."borrowingId", u."itemId", COUNT(*) AS quantity
            FROM borrowing_line bl JOIN item_unit u ON u.id = bl."unitId"
            WHERE bl.status = 'OUTSTANDING'
            GROUP BY bl."borrowingId", u."itemId"
            ORDER BY bl."borrowingId", u."itemId"
          `
        ).map((row): LegacyOutstandingLine => ({ ...row, quantity: Number(row.quantity) }));
        const [{ n: outstandingCount }] = await tx.$queryRaw<{ n: bigint }[]>`
          SELECT COUNT(*) AS n FROM borrowing_line WHERE status = 'OUTSTANDING'
        `;
        const [{ activeHandovers }] = await tx.$queryRaw<{ activeHandovers: bigint }[]>`
          SELECT COUNT(*) AS "activeHandovers" FROM item_unit
          WHERE custody IN ('ENGINEERING', 'EXTERNAL_VENDOR')
        `;

        const plan = buildLegacyStockPlan(units, outstandingLines, { HK: main.HK, FB: main.FB });
        const report = checkPlanConsistency(plan, {
          unitCount: units.length,
          outstandingLines: Number(outstandingCount),
        });

        printBreakdown(units);
        console.log(`\nUnit di Engineering/vendor (maintenance aktif): ${activeHandovers}`);
        printPlan(plan);
        if (!report.ok) {
          for (const message of report.messages) console.error("✗", message);
          for (const anomaly of plan.anomalies) console.error("  anomali", anomaly.unitId, anomaly.reason);
          throw new Error("Konsistensi rencana gagal. Tidak ada yang ditulis.");
        }

        await tx.stockBalance.createMany({
          data: plan.balances.map(({ itemId, locationId, status, quantity }) => ({ itemId, locationId, status, quantity })),
        });
        await tx.stockBorrowingLine.createMany({
          data: plan.borrowingLines.map((line) => ({
            borrowingId: line.borrowingId,
            itemId: line.itemId,
            issuedQuantity: line.quantity,
            outstandingQuantity: line.quantity,
          })),
        });

        const movements: {
          movementKey: string;
          itemId: string;
          movementType: "OPENING";
          fromStatus: "OPENING";
          toStatus: "AVAILABLE" | "BORROWED" | "MAINTENANCE";
          quantity: number;
          referenceId: string | null;
          notes: string;
          createdById: string;
        }[] = [];
        const note = "Pindahan dari data unit lama (backfill lokal)";

        for (const entry of plan.careEntries) {
          const created = await tx.stockMaintenanceEntry.create({
            data: {
              itemId: entry.itemId,
              locationId: entry.locationId,
              sourceType: "AVAILABLE",
              quantity: entry.quantity,
              releasedQuantity: 0,
              status: "IN_MAINTENANCE",
              notes: note,
              createdById: entry.createdById,
            },
            select: { id: true },
          });
          movements.push({
            movementKey: `${MARKER_PREFIX}CARE-${created.id}`,
            itemId: entry.itemId,
            movementType: "OPENING",
            fromStatus: "OPENING",
            toStatus: "MAINTENANCE",
            quantity: entry.quantity,
            referenceId: created.id,
            notes: note,
            createdById: entry.createdById,
          });
        }
        for (const balance of plan.balances.filter((b) => b.status === "READY")) {
          movements.push({
            movementKey: `${MARKER_PREFIX}READY-${balance.itemId}-${balance.locationId}`,
            itemId: balance.itemId,
            movementType: "OPENING",
            fromStatus: "OPENING",
            toStatus: "AVAILABLE",
            quantity: balance.quantity,
            referenceId: null,
            notes: note,
            createdById: balance.createdById,
          });
        }
        const creatorByItem = new Map(units.map((u) => [u.itemId, u.createdById]));
        for (const line of plan.borrowingLines) {
          movements.push({
            movementKey: `${MARKER_PREFIX}BORROW-${line.borrowingId}-${line.itemId}`,
            itemId: line.itemId,
            movementType: "OPENING",
            fromStatus: "OPENING",
            toStatus: "BORROWED",
            quantity: line.quantity,
            referenceId: line.borrowingId,
            notes: note,
            createdById: creatorByItem.get(line.itemId)!,
          });
        }
        await tx.stockMovement.createMany({ data: movements });

        // Post-write verification from the database itself.
        const [{ balanceSum }] = await tx.$queryRaw<{ balanceSum: bigint }[]>`
          SELECT COALESCE(SUM(quantity), 0) AS "balanceSum" FROM stock_balance`;
        const [{ borrowedSum }] = await tx.$queryRaw<{ borrowedSum: bigint }[]>`
          SELECT COALESCE(SUM("outstandingQuantity"), 0) AS "borrowedSum" FROM stock_borrowing_line`;
        const totalOk = Number(balanceSum) + Number(borrowedSum) === units.length;
        const borrowedOk = Number(borrowedSum) === Number(outstandingCount);
        console.log(
          `\nVerifikasi DB: SUM(stock_balance)=${balanceSum} + SUM(stock_borrowing_line)=${borrowedSum} ` +
            `${totalOk ? "=" : "≠"} item_unit ${units.length}; pinjaman ${borrowedSum} ${borrowedOk ? "=" : "≠"} OUTSTANDING ${outstandingCount}`,
        );
        console.log(`Ledger OPENING: ${movements.length} baris; maintenance entry: ${plan.careEntries.length}`);
        if (!totalOk || !borrowedOk) throw new Error("Verifikasi pasca-tulis gagal. Transaksi dibatalkan.");

        if (!execute) throw new DryRunRollback();
      },
      { isolationLevel: "Serializable", timeout: 60_000 },
    );
    console.log("\nSELESAI: data ditulis ke housekeeping_dev.");
  } catch (error) {
    if (error instanceof DryRunRollback) {
      console.log("\nDRY RUN selesai: semua tulisan dibatalkan (rollback). Jalankan dengan --execute untuk menulis.");
    } else {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  } finally {
    await (await import("../src/server/db")).db.$disconnect();
  }
}

function printBreakdown(units: readonly LegacyUnit[]) {
  const groups = new Map<string, number>();
  for (const u of units) {
    const key = [u.lifecycle, u.custody, u.condition, u.readiness, u.lossState, u.outstanding ? "OUTSTANDING" : "-", u.locationCode ?? "(tanpa lokasi)"].join(" | ");
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  console.log(`item_unit: ${units.length}\nlifecycle | custody | condition | readiness | lossState | pinjaman | lokasi → jumlah`);
  for (const [key, count] of [...groups].sort((a, b) => b[1] - a[1])) console.log(`  ${key} → ${count}`);
}

function printPlan(plan: ReturnType<typeof buildLegacyStockPlan>) {
  const byStatus = new Map<string, number>();
  for (const b of plan.balances) byStatus.set(b.status, (byStatus.get(b.status) ?? 0) + b.quantity);
  console.log("\nRencana stock_balance per status:");
  for (const [status, qty] of byStatus) console.log(`  ${status}: ${qty}`);
  console.log(`  (${plan.balances.length} baris; fallback lokasi: ${plan.locationFallbacks})`);
  console.log(`Rencana stock_borrowing_line: ${plan.borrowingLines.length} baris, total ${plan.borrowedQuantity}`);
  console.log(`Rencana StockMaintenanceEntry (IN_CARE): ${plan.careEntries.length} entri`);
  console.log(`Anomali: ${plan.anomalies.length}`);
}

void main();

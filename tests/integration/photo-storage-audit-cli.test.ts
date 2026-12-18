import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";

import { db } from "../../src/server/db";
import { readDatabaseEnv } from "../../src/server/env";
import {
  readUnitPhoto,
  removeUnitPhoto,
  storeUnitPhoto,
} from "../../src/server/unit-photo";

function runAudit(
  args: string[] = [],
  extraEnv: Record<string, string> = {},
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      "--conditions=react-server",
      "--import",
      "tsx",
      "scripts/audit-photo-storage.ts",
      ...args,
    ], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "test",
        ...extraEnv,
      },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 20_000,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    child.stdout!.setEncoding("utf8");
    child.stderr!.setEncoding("utf8");
    child.stdout!.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr!.on("data", (chunk: string) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", code => resolve({ code, stdout, stderr }));
  });
}

async function createFixture() {
  return db.$transaction(async tx => {
    const actor = await tx.user.create({
      data: {
        name: "Photo audit CLI fixture",
        email: `${randomUUID()}@example.test`,
      },
    });
    const itemKey = `${randomUUID()}.webp`;
    const unitKey = `${randomUUID()}.webp`;
    const name = `Photo audit CLI ${randomUUID()}`;

    const item = await tx.item.create({
      data: {
        name,
        normalizedName: name.toLowerCase(),
        photoKey: itemKey,
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
    const catalogPhoto = await tx.itemPhoto.create({
      data: { itemId: item.id, photoKey: itemKey, position: 0 },
    });

    const original = await tx.itemUnit.create({
      data: {
        itemId: item.id,
        custody: "GUEST",
        lossState: "LOST",
        readiness: "ON_HOLD",
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
    const replacement = await tx.itemUnit.create({
      data: {
        itemId: item.id,
        createdById: actor.id,
        updatedById: actor.id,
      },
    });

    const guestName = `Private guest ${randomUUID()}`;
    const visit = await tx.guestVisit.create({
      data: {
        primaryGuestName: guestName,
        normalizedPrimaryGuestName: guestName.toLowerCase(),
        roomNumber: `AUDIT-${randomUUID()}`,
        checkInDate: new Date("2026-10-01"),
        plannedCheckoutDate: new Date("2026-10-03"),
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
    const borrowing = await tx.borrowing.create({
      data: {
        guestVisitId: visit.id,
        requestHash: "a".repeat(64),
        primaryGuestNameSnapshot: guestName,
        roomNumberSnapshot: visit.roomNumber,
        issuedById: actor.id,
      },
    });
    const line = await tx.borrowingLine.create({
      data: {
        borrowingId: borrowing.id,
        unitId: original.id,
        conditionAtIssue: "GOOD",
        status: "SETTLED",
        resolutionMethod: "REPLACEMENT",
        resolvedAt: new Date(),
      },
    });
    const report = await tx.borrowingLossReport.create({
      data: {
        id: randomUUID(),
        borrowingLineId: line.id,
        status: "APPROVED",
        notes: "Fixture kehilangan untuk audit foto.",
        requestHash: "b".repeat(64),
        reportedById: actor.id,
        closedById: actor.id,
        closedAt: new Date(),
        closureNotes: "Kehilangan dikonfirmasi.",
      },
    });
    const settlement = await tx.borrowingLossSettlement.create({
      data: {
        id: randomUUID(),
        lossReportId: report.id,
        method: "REPLACEMENT",
        status: "APPROVED",
        replacementItemId: item.id,
        replacementUnitId: replacement.id,
        replacementCondition: "GOOD",
        receivedAt: new Date(),
        notes: "Fixture replacement untuk audit foto.",
        requestHash: "c".repeat(64),
        proposedById: actor.id,
        decidedById: actor.id,
        decidedAt: new Date(),
        decisionNotes: "Replacement diterima.",
      },
    });
    const settlementPhoto = await tx.borrowingLossSettlementPhoto.create({
      data: { settlementId: settlement.id, photoKey: unitKey },
    });
    const event = await tx.auditEvent.create({
      data: {
        actorId: actor.id,
        action: "STOCK_UNIT_CREATED",
        entityType: "ITEM_UNIT",
        entityId: replacement.id,
      },
    });
    const unitPhoto = await tx.itemUnitPhoto.create({
      data: {
        unitId: replacement.id,
        auditEventId: event.id,
        photoKey: unitKey,
      },
    });

    return {
      actorId: actor.id,
      itemId: item.id,
      lineId: line.id,
      catalogPhotoId: catalogPhoto.id,
      unitPhotoId: unitPhoto.id,
      settlementPhotoId: settlementPhoto.id,
      itemKey,
      unitKey,
      guestName,
      roomNumber: visit.roomNumber,
    };
  }, { timeout: 15_000 });
}

let fixture: Awaited<ReturnType<typeof createFixture>> | undefined;

beforeAll(async () => {
  readDatabaseEnv({ ...process.env, NODE_ENV: "test" });
  fixture = await createFixture();
});

afterAll(async () => {
  try {
    if (!fixture) return;
    const actorId = fixture.actorId;
    await db.$transaction([
      db.itemUnitPhoto.deleteMany({
        where: { unit: { createdById: actorId } },
      }),
      db.borrowingLossSettlementPhoto.deleteMany({
        where: { settlement: { proposedById: actorId } },
      }),
      db.borrowingLossSettlement.deleteMany({
        where: { proposedById: actorId },
      }),
      db.borrowingLossReport.deleteMany({
        where: { reportedById: actorId },
      }),
      db.borrowingLine.deleteMany({
        where: { borrowing: { issuedById: actorId } },
      }),
      db.borrowing.deleteMany({ where: { issuedById: actorId } }),
      db.guestVisit.deleteMany({ where: { createdById: actorId } }),
      db.auditEvent.deleteMany({ where: { actorId } }),
      db.itemUnit.deleteMany({ where: { createdById: actorId } }),
      db.itemPhoto.deleteMany({
        where: { item: { createdById: actorId } },
      }),
      db.item.deleteMany({ where: { createdById: actorId } }),
      db.user.delete({ where: { id: actorId } }),
    ]);
  } finally {
    await db.$disconnect();
  }
});

it.each([
  { args: [], mode: "FILES" },
  { args: ["--decode"], mode: "DECODE" },
])("collects all four reference sources through the $mode CLI", async ({ args, mode }) => {
  const data = fixture!;
  const beforeItem = await db.item.findUniqueOrThrow({
    where: { id: data.itemId },
  });
  const beforeLine = await db.borrowingLine.findUniqueOrThrow({
    where: { id: data.lineId },
  });

  // Missing files are intentional; other suites may add unrelated references.
  const result = await runAudit(args);
  expect(result.code).toBe(1);
  const report = JSON.parse(result.stdout);
  expect(report.mode).toBe(mode);
  expect(report.issues).toEqual(expect.arrayContaining([
    {
      scope: "item",
      key: data.itemKey,
      problem: "MISSING",
      references: expect.arrayContaining([
        { source: "ITEM_COVER", id: data.itemId },
        { source: "ITEM_PHOTO", id: data.catalogPhotoId },
      ]),
    },
    {
      scope: "unit",
      key: data.unitKey,
      problem: "MISSING",
      references: expect.arrayContaining([
        { source: "UNIT_PHOTO", id: data.unitPhotoId },
        { source: "SETTLEMENT_PHOTO", id: data.settlementPhotoId },
      ]),
    },
  ]));

  expect(result.stdout).not.toContain(data.guestName);
  expect(result.stdout).not.toContain(data.roomNumber);
  expect(result.stdout).not.toContain("/api/");
  expect(await db.item.findUniqueOrThrow({
    where: { id: data.itemId },
  })).toEqual(beforeItem);
  expect(await db.borrowingLine.findUniqueOrThrow({
    where: { id: data.lineId },
  })).toEqual(beforeLine);
}, 30_000);

it.each([
  ["--unknown"],
  ["--decode", "--decode"],
  ["--decode", "--unknown"],
])("rejects invalid CLI arguments %j before database initialization", async (...args) => {
  const result = await runAudit(args, {
    DATABASE_URL: "invalid",
    TEST_DATABASE_URL: "invalid",
  });

  expect(result.code).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Penggunaan:");
}, 30_000);

it("fails with exit 2 when the test database configuration is invalid", async () => {
  const result = await runAudit([], { TEST_DATABASE_URL: "invalid" });

  expect(result.code).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Pemeriksaan foto gagal.");
  expect(result.stderr).not.toContain(process.env.DATABASE_URL!);
}, 30_000);

it("combines decoding and unreferenced inventory without deleting files", async () => {
  const bytes = await sharp({
    create: {
      width: 16,
      height: 12,
      channels: 3,
      background: "#49372b",
    },
  }).webp().toBuffer();
  const key = await storeUnitPhoto(bytes);

  try {
    const result = await runAudit(["--decode", "--unreferenced"]);
    // The existing fixture intentionally contains referenced files that are missing.
    expect(result.code).toBe(1);
    const report = JSON.parse(result.stdout);

    expect(report.mode).toBe("DECODE");
    expect(report.unreferencedFiles).toEqual(expect.arrayContaining([
      { scope: "unit", key },
    ]));
    expect(report.unreferencedCount).toBe(report.unreferencedFiles.length);
    expect(await readUnitPhoto(key)).toEqual(bytes);
  } finally {
    await removeUnitPhoto(key);
  }
}, 30_000);

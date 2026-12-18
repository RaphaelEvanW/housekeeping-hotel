import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, expect, it, vi } from "vitest";
import { blankSignaturePng, signaturePng } from "../helpers/signature";

import { POST } from "../../src/app/api/stock-receipts/route";
import { POST as postStockBorrowing } from "../../src/app/api/stock-borrowings/route";
import type { Prisma } from "../../src/generated/prisma/client";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { getItemStockSummaries } from "../../src/server/item-stock-summary";
import {
  issueStockBorrowing,
  StockBorrowingError,
} from "../../src/server/issue-stock-borrowing";
import { receiveStock, StockReceiptError } from "../../src/server/receive-stock";
import { readUnitPhoto, removeUnitPhoto } from "../../src/server/unit-photo";
import { withRollback } from "../helpers/transaction";

vi.mock("../../src/server/get-active-user", () => ({
  getActiveUser: vi.fn(),
}));

const mockUser = vi.mocked(getActiveUser);
const origin = "http://localhost:3000";

afterAll(() => db.$disconnect());

async function fixture(tx: Prisma.TransactionClient) {
  const suffix = randomUUID();
  const actor = await tx.user.create({
    data: { name: "Stock receipt test", email: `${suffix}@example.test` },
  });
  const item = await tx.item.create({
    data: {
      name: `Setrika ${suffix}`,
      normalizedName: `setrika ${suffix}`,
      createdById: actor.id,
      updatedById: actor.id,
    },
  });
  const location = await tx.location.create({
    data: { code: `TEST-${suffix}`, name: "Gudang tes" },
  });
  return { actor, item, location };
}

async function createIssueFixture() {
  return db.$transaction(async (tx) => {
    const f = await fixture(tx);
    const visit = await tx.guestVisit.create({
      data: {
        primaryGuestName: "Stock Borrower",
        normalizedPrimaryGuestName: "stock borrower",
        roomNumber: "0101",
        checkInDate: new Date("2026-11-05T00:00:00.000Z"),
        plannedCheckoutDate: new Date("2026-11-06T00:00:00.000Z"),
        createdById: f.actor.id,
        updatedById: f.actor.id,
      },
    });
    await tx.stockBalance.create({
      data: {
        itemId: f.item.id,
        locationId: f.location.id,
        status: "READY",
        quantity: 5,
      },
    });
    return { ...f, visit };
  });
}

type IssueFixture = Awaited<ReturnType<typeof createIssueFixture>>;

async function cleanUpIssueFixture(f: IssueFixture) {
  await db.$transaction(async (tx) => {
    const scope = { borrowing: { guestVisitId: f.visit.id } };
    await tx.stockIssueAllocation.deleteMany({
      where: { stockBorrowingLine: scope },
    });
    await tx.stockBorrowingPhoto.deleteMany({ where: scope });
    await tx.stockBorrowingLine.deleteMany({ where: scope });
    await tx.borrowing.deleteMany({ where: { guestVisitId: f.visit.id } });
    await tx.stockMovement.deleteMany({ where: { itemId: f.item.id } });
    await tx.stockBalance.deleteMany({ where: { itemId: f.item.id } });
    await tx.guestVisit.delete({ where: { id: f.visit.id } });
    await tx.location.delete({ where: { id: f.location.id } });
    await tx.item.delete({ where: { id: f.item.id } });
    await tx.user.delete({ where: { id: f.actor.id } });
  });
}

it("adds quantity once on replay and keeps receipt photos without creating physical units", async () => {
  await withRollback(async (tx) => {
    const f = await fixture(tx);
    const input = {
      requestId: randomUUID(),
      itemId: f.item.id,
      initialLocationId: f.location.id,
      quantity: 10,
    };
    const photos = [{ key: `test-${randomUUID()}.webp`, sha256: "a".repeat(64) }];

    expect(await receiveStock(tx, input, f.actor.id, photos)).toEqual({
      id: input.requestId,
      replayed: false,
    });
    expect(await receiveStock(tx, input, f.actor.id, photos)).toEqual({
      id: input.requestId,
      replayed: true,
    });

    expect(await tx.stockBalance.findMany({
      where: { itemId: f.item.id },
      select: { status: true, quantity: true, locationId: true },
    })).toEqual([{
      status: "READY",
      quantity: 10,
      locationId: f.location.id,
    }]);

    expect(await tx.itemUnit.count({
      where: { itemId: f.item.id },
    })).toBe(0);

    expect(await tx.stockBatchPhoto.findMany({
      where: { stockBatchId: input.requestId },
      select: { photoKey: true },
    })).toEqual([{ photoKey: photos[0].key }]);
  });
});

it("rejects receipt without initial photos before changing stock", async () => {
  await withRollback(async (tx) => {
    const f = await fixture(tx);
    const input = {
      requestId: randomUUID(),
      itemId: f.item.id,
      initialLocationId: f.location.id,
      quantity: 10,
    };

    await expect(
      receiveStock(tx, input, f.actor.id, []),
    ).rejects.toThrow(new StockReceiptError("PHOTOS_REQUIRED"));

    expect(await tx.stockBalance.count({
      where: { itemId: f.item.id },
    })).toBe(0);
    expect(await tx.stockBatch.findUnique({
      where: { id: input.requestId },
    })).toBeNull();
  });
});

it("enforces receipt permissions and required photos, then adds stock once on replay", async () => {
  const f = await db.$transaction((tx) => fixture(tx));
  const input = {
    requestId: randomUUID(),
    itemId: f.item.id,
    initialLocationId: f.location.id,
    quantity: 10,
  };
  const user = {
    id: f.actor.id,
    name: f.actor.name,
    isActive: true as const,
  };

  const post = (photos: File[] = []) => {
    const form = new FormData();
    form.set("data", JSON.stringify(input));
    photos.forEach((photo) => form.append("photo-0", photo));

    return POST(new Request(`${origin}/api/stock-receipts`, {
      method: "POST",
      headers: { origin },
      body: form,
    }));
  };

  try {
    mockUser.mockResolvedValue(null);
    expect((await post()).status).toBe(401);

    mockUser.mockResolvedValue({ ...user, roles: ["MANAGEMENT"] });
    expect((await post()).status).toBe(403);

    mockUser.mockResolvedValue({ ...user, roles: ["HK_STAFF"] });
    const missing = await post();
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: "PHOTOS_REQUIRED" });

    const invalid = await post([
      new File(["invalid"], "broken.png", { type: "image/png" }),
    ]);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: "INVALID_PHOTO" });
    expect(await db.stockBalance.count({
      where: { itemId: f.item.id },
    })).toBe(0);

    const bytes = await sharp({
      create: { width: 12, height: 12, channels: 3, background: "#b45309" },
    }).png().toBuffer();
    const photo = new File([new Uint8Array(bytes)], "receipt.png", {
      type: "image/png",
    });

    expect((await post([photo])).status).toBe(201);
    const replay = await post([photo]);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({
      id: input.requestId,
      replayed: true,
    });

    expect(await db.stockBalance.findMany({
      where: { itemId: f.item.id },
      select: { status: true, quantity: true },
    })).toEqual([{ status: "READY", quantity: 10 }]);

    expect(await db.itemUnit.count({
      where: { itemId: f.item.id },
    })).toBe(0);

    const photos = await db.stockBatchPhoto.findMany({
      where: { stockBatchId: input.requestId },
      select: { photoKey: true },
    });
    expect(photos).toHaveLength(1);
    const metadata = await sharp(
      await readUnitPhoto(photos[0].photoKey),
    ).metadata();
    expect(metadata.format).toBe("webp");
  } finally {
    const photos = await db.stockBatchPhoto.findMany({
      where: { stockBatchId: input.requestId },
      select: { photoKey: true },
    });
    await Promise.all(photos.map(({ photoKey }) => removeUnitPhoto(photoKey)));

    await db.$transaction(async (tx) => {
      await tx.stockBatchPhoto.deleteMany({
        where: { stockBatchId: input.requestId },
      });
      await tx.stockBatch.deleteMany({ where: { id: input.requestId } });
      await tx.stockMovement.deleteMany({ where: { itemId: f.item.id } });
      await tx.stockBalance.deleteMany({ where: { itemId: f.item.id } });
      await tx.location.delete({ where: { id: f.location.id } });
      await tx.item.delete({ where: { id: f.item.id } });
      await tx.user.delete({ where: { id: f.actor.id } });
    });
  }
});

it("issues stock once on replay and preserves its source and guest snapshot", async () => {
  const f = await createIssueFixture();
  const input = {
    requestId: randomUUID(),
    guestVisitId: f.visit.id,
    lines: [{ itemId: f.item.id, quantity: 4 }],
  };
  const photos = [{ key: `${randomUUID()}.webp`, sha256: "a".repeat(64) }];
  const issue = () => db.$transaction((tx) =>
    issueStockBorrowing(tx, input, f.actor.id, photos),
  );

  try {
    expect(await issue()).toEqual({ id: input.requestId, replayed: false });
    expect(await issue()).toEqual({ id: input.requestId, replayed: true });

    const saved = await db.borrowing.findUniqueOrThrow({
      where: { id: input.requestId },
      include: { stockLines: { include: { allocations: true } }, stockPhotos: true },
    });
    expect(saved.primaryGuestNameSnapshot).toBe("Stock Borrower");
    expect(saved.roomNumberSnapshot).toBe("0101");
    expect(saved.stockLines).toHaveLength(1);
    expect(saved.stockLines[0]).toMatchObject({
      issuedQuantity: 4,
      outstandingQuantity: 4,
      allocations: [{ locationId: f.location.id, quantity: 4 }],
    });
    expect(saved.stockPhotos).toHaveLength(1);
    expect(await db.stockBalance.findMany({
      where: { itemId: f.item.id },
      select: { quantity: true },
    })).toEqual([{ quantity: 1 }]);
  } finally {
    await cleanUpIssueFixture(f);
  }
});

it("allows only one concurrent issue of 4 when ready stock is 5", async () => {
  const f = await createIssueFixture();

  const issue = () => db.$transaction((tx) =>
    issueStockBorrowing(tx, {
      requestId: randomUUID(),
      guestVisitId: f.visit.id,
      lines: [{ itemId: f.item.id, quantity: 4 }],
    }, f.actor.id, [{
      key: `${randomUUID()}.webp`,
      sha256: "b".repeat(64),
    }]),
  );

  try {
    const results = await Promise.allSettled([issue(), issue()]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);

    const rejected = results.filter((result) => result.status === "rejected");
    expect(rejected).toHaveLength(1);
    for (const result of rejected) {
      expect(result.reason).toBeInstanceOf(StockBorrowingError);
      expect(result.reason).toMatchObject({ code: "STOCK_UNAVAILABLE" });
    }

    expect(await db.stockBalance.findMany({
      where: { itemId: f.item.id },
      select: { quantity: true },
    })).toEqual([{ quantity: 1 }]);
    expect(await db.stockBorrowingLine.count({
      where: { borrowing: { guestVisitId: f.visit.id } },
    })).toBe(1);
  } finally {
    await cleanUpIssueFixture(f);
  }
});

it("enforces borrowing access and photos, then issues stock once on replay", async () => {
  const f = await createIssueFixture();
  const input = {
    requestId: randomUUID(),
    guestVisitId: f.visit.id,
    lines: [{ itemId: f.item.id, quantity: 4 }],
  };
  const user = {
    id: f.actor.id,
    name: f.actor.name,
    isActive: true as const,
  };

  const post = async (photos: File[] = [], signature?: File | null) => {
    const form = new FormData();
    form.set("data", JSON.stringify(input));
    const drawn = signature === undefined ? await signaturePng() : signature;
    if (drawn) form.set("signature", drawn);
    photos.forEach((photo) => form.append("photo-0", photo));

    return postStockBorrowing(new Request(`${origin}/api/stock-borrowings`, {
      method: "POST",
      headers: { origin },
      body: form,
    }));
  };

  try {
    mockUser.mockResolvedValue(null);
    expect((await post()).status).toBe(401);

    mockUser.mockResolvedValue({ ...user, roles: ["MANAGEMENT"] });
    expect((await post()).status).toBe(403);

    mockUser.mockResolvedValue({ ...user, roles: ["HK_STAFF"] });
    const missing = await post();
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: "PHOTOS_REQUIRED" });

    const unsigned = await post([], null);
    expect(unsigned.status).toBe(400);
    expect(await unsigned.json()).toMatchObject({ error: "SIGNATURE_REQUIRED" });
    const blank = await post([], await blankSignaturePng());
    expect(blank.status).toBe(400);
    expect(await blank.json()).toMatchObject({ error: "INVALID_PHOTO" });

    const invalid = await post([
      new File(["invalid"], "broken.png", { type: "image/png" }),
    ]);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: "INVALID_PHOTO" });

    expect(await db.stockBalance.findMany({
      where: { itemId: f.item.id },
      select: { quantity: true },
    })).toEqual([{ quantity: 5 }]);

    const bytes = await sharp({
      create: { width: 12, height: 12, channels: 3, background: "#b45309" },
    }).png().toBuffer();
    const photo = new File([new Uint8Array(bytes)], "borrowing.png", {
      type: "image/png",
    });

    expect((await post([photo])).status).toBe(201);
    const replay = await post([photo]);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({
      id: input.requestId,
      replayed: true,
    });

    expect(await db.stockBalance.findMany({
      where: { itemId: f.item.id },
      select: { quantity: true },
    })).toEqual([{ quantity: 1 }]);

    expect(await db.stockBorrowingLine.findMany({
      where: { borrowingId: input.requestId },
      select: { issuedQuantity: true, outstandingQuantity: true },
    })).toEqual([{ issuedQuantity: 4, outstandingQuantity: 4 }]);

    const photos = await db.stockBorrowingPhoto.findMany({
      where: { borrowingId: input.requestId },
      select: { photoKey: true },
    });
    expect(photos).toHaveLength(1);
    const metadata = await sharp(
      await readUnitPhoto(photos[0].photoKey),
    ).metadata();
    expect(metadata.format).toBe("webp");

    const stored = await db.borrowing.findUniqueOrThrow({
      where: { id: input.requestId },
      select: { signatureKey: true },
    });
    expect(stored.signatureKey).toMatch(/\.webp$/);
    await removeUnitPhoto(stored.signatureKey!);
  } finally {
    const photos = await db.stockBorrowingPhoto.findMany({
      where: { borrowingId: input.requestId },
      select: { photoKey: true },
    });
    await Promise.all(photos.map(({ photoKey }) => removeUnitPhoto(photoKey)));
    await cleanUpIssueFixture(f);
  }
});

it("rejects issuing stock after checkout without changing ready stock", async () => {
  const f = await createIssueFixture();
  const requestId = randomUUID();

  try {
    await db.guestVisit.update({
      where: { id: f.visit.id },
      data: { status: "CHECKED_OUT", checkedOutAt: new Date() },
    });

    await expect(db.$transaction((tx) =>
      issueStockBorrowing(tx, {
        requestId,
        guestVisitId: f.visit.id,
        lines: [{ itemId: f.item.id, quantity: 4 }],
      }, f.actor.id, [{
        key: `${randomUUID()}.webp`,
        sha256: "c".repeat(64),
      }]),
    )).rejects.toMatchObject({ code: "VISIT_UNAVAILABLE" });

    expect(await db.borrowing.findUnique({
      where: { id: requestId },
    })).toBeNull();

    expect(await db.stockBalance.findMany({
      where: { itemId: f.item.id },
      select: { quantity: true },
    })).toEqual([{ quantity: 5 }]);
  } finally {
    await cleanUpIssueFixture(f);
  }
});

it("summarizes ready, borrowed and care quantities separately", async () => {
  const f = await createIssueFixture();

  try {
    await db.stockBalance.createMany({
      data: [
        {
          itemId: f.item.id,
          locationId: f.location.id,
          status: "IN_CARE",
          quantity: 2,
        },
        {
          itemId: f.item.id,
          locationId: f.location.id,
          status: "PENDING_VERIFICATION",
          quantity: 1,
        },
      ],
    });

    await db.$transaction((tx) => issueStockBorrowing(tx, {
      requestId: randomUUID(),
      guestVisitId: f.visit.id,
      lines: [{ itemId: f.item.id, quantity: 4 }],
    }, f.actor.id, [{
      key: `${randomUUID()}.webp`,
      sha256: "d".repeat(64),
    }]));

    const summaries = await getItemStockSummaries([f.item.id]);
    expect(summaries.get(f.item.id)).toMatchObject({
      ready: 1,
      borrowed: 4,
      inCare: 2,
      pendingVerification: 1,
      missing: 0,
      lost: 0,
      retired: 0,
    });

    await db.item.update({
      where: { id: f.item.id },
      data: { isActive: false },
    });
    const inactive = await getItemStockSummaries([f.item.id]);
    expect(inactive.get(f.item.id)).toMatchObject({
      ready: 0,
      borrowed: 4,
      inCare: 2,
    });
  } finally {
    await cleanUpIssueFixture(f);
  }
});

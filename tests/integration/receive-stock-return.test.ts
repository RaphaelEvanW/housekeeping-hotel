import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, expect, it, vi } from "vitest";
import { signaturePng } from "../helpers/signature";

import { GET as getOutstandingStock } from "../../src/app/api/guest-visits/[visitId]/outstanding-stock/route";
import { GET as getStockReturn } from "../../src/app/api/stock-returns/[returnBatchId]/route";
import { GET as getReturnPhoto } from "../../src/app/api/stock-returns/[returnBatchId]/photos/[photoId]/route";
import { POST } from "../../src/app/api/stock-returns/route";
import {
  checkoutGuestVisit,
  GuestVisitCheckoutError,
} from "../../src/server/checkout-guest-visit";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import {
  receiveStockReturn,
  StockReturnError,
} from "../../src/server/receive-stock-return";
import type { ReceiveStockReturnInput } from "../../src/server/receive-stock-return-input";
import { removeUnitPhoto } from "../../src/server/unit-photo";

vi.mock("../../src/server/get-active-user", () => ({
  getActiveUser: vi.fn(),
}));

const mockUser = vi.mocked(getActiveUser);
const origin = "http://localhost:3000";

afterAll(() => db.$disconnect());

async function createFixture(issuedQuantities: number[]) {
  return db.$transaction(async (tx) => {
    const suffix = randomUUID();
    const actor = await tx.user.create({
      data: {
        name: "Stock return test",
        email: `${suffix}@example.test`,
      },
    });

    const visit = await tx.guestVisit.create({
      data: {
        primaryGuestName: "Test Guest",
        normalizedPrimaryGuestName: "test guest",
        roomNumber: "0101",
        bookingNumber: `TEST-${suffix}`,
        checkInDate: new Date("2026-11-05T00:00:00.000Z"),
        plannedCheckoutDate: new Date("2026-11-06T00:00:00.000Z"),
        createdById: actor.id,
        updatedById: actor.id,
      },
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

    const borrowing = await tx.borrowing.create({
      data: {
        guestVisitId: visit.id,
        requestHash: "a".repeat(64),
        primaryGuestNameSnapshot: visit.primaryGuestName ?? "Tamu",
        roomNumberSnapshot: visit.roomNumber,
        issuedById: actor.id,
      },
    });

    // Service memproses baris berdasarkan urutan ID.
    const lineIds = issuedQuantities.map(() => randomUUID()).sort();
    for (const [index, id] of lineIds.entries()) {
      const quantity = issuedQuantities[index];
      await tx.stockBorrowingLine.create({
        data: {
          id,
          borrowingId: borrowing.id,
          itemId: item.id,
          issuedQuantity: quantity,
          outstandingQuantity: quantity,
        },
      });
    }

    return { actor, visit, item, location, borrowing, lineIds };
  });
}

type Fixture = Awaited<ReturnType<typeof createFixture>>;

async function cleanUp(fixture: Fixture, requestId: string) {
  const photos = await db.stockReturnPhoto.findMany({
    where: { returnBatchId: requestId },
    select: { photoKey: true },
  });
  await Promise.all(photos.map(({ photoKey }) => removeUnitPhoto(photoKey)));

  await db.$transaction(async (tx) => {
    await tx.stockReturnPhoto.deleteMany({ where: { returnBatchId: requestId } });
    await tx.stockMaintenanceEntry.deleteMany({ where: { stockReturnLine: { returnBatchId: requestId } } });
    await tx.stockReturnLine.deleteMany({ where: { returnBatchId: requestId } });
    await tx.returnBatch.deleteMany({ where: { id: requestId } });
    await tx.stockMovement.deleteMany({ where: { itemId: fixture.item.id } });
    await tx.stockBalance.deleteMany({ where: { itemId: fixture.item.id } });
    await tx.stockBorrowingLine.deleteMany({
      where: { borrowingId: fixture.borrowing.id },
    });
    await tx.borrowing.delete({ where: { id: fixture.borrowing.id } });
    await tx.location.delete({ where: { id: fixture.location.id } });
    await tx.item.delete({ where: { id: fixture.item.id } });
    await tx.guestVisit.delete({ where: { id: fixture.visit.id } });
    await tx.user.delete({ where: { id: fixture.actor.id } });
  });
}

function receive(fixture: Fixture, input: ReceiveStockReturnInput) {
  return db.$transaction((tx) =>
    receiveStockReturn(tx, input, fixture.actor.id, []),
  );
}

async function post(input: ReceiveStockReturnInput, photos: File[] = []) {
  const form = new FormData();
  form.set("data", JSON.stringify(input));
  form.set("signature", await signaturePng());
  photos.forEach((photo) => form.append("photo-0", photo));

  return POST(new Request(`${origin}/api/stock-returns`, {
    method: "POST",
    headers: { origin },
    body: form,
  }));
}

function damagedReturn(fixture: Fixture): ReceiveStockReturnInput {
  return {
    requestId: randomUUID(),
    guestVisitId: fixture.visit.id,
    defaultLocationId: fixture.location.id,
    lines: [{
      borrowingLineId: fixture.lineIds[0],
      quantity: 2,
      condition: "DAMAGED",
      needsCare: true,
    }],
  };
}

async function expectUnchanged(fixture: Fixture, borrowingLineId: string) {
  const line = await db.stockBorrowingLine.findUniqueOrThrow({
    where: { id: borrowingLineId },
  });
  expect(line.outstandingQuantity).toBe(5);
  expect(await db.stockBalance.count({
    where: { itemId: fixture.item.id, status: "IN_CARE" },
  })).toBe(0);
}

it("blocks unauthenticated and Management users from receiving stock", async () => {
  const fixture = await createFixture([5]);
  const [borrowingLineId] = fixture.lineIds;
  const request = damagedReturn(fixture);

  try {
    mockUser.mockResolvedValue(null);
    expect((await post(request)).status).toBe(401);

    mockUser.mockResolvedValue({
      id: fixture.actor.id,
      name: fixture.actor.name,
      isActive: true,
      roles: ["MANAGEMENT"],
    });
    expect((await post(request)).status).toBe(403);
    await expectUnchanged(fixture, borrowingLineId);
  } finally {
    await cleanUp(fixture, request.requestId);
  }
});

it("requires a photo for damaged stock and preserves outstanding quantity", async () => {
  const fixture = await createFixture([5]);
  const [borrowingLineId] = fixture.lineIds;
  const request = damagedReturn(fixture);
  mockUser.mockResolvedValue({
    id: fixture.actor.id,
    name: fixture.actor.name,
    isActive: true,
    roles: ["HK_STAFF"],
  });

  try {
    const response = await post(request);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "PHOTOS_REQUIRED" });
    await expectUnchanged(fixture, borrowingLineId);
  } finally {
    await cleanUp(fixture, request.requestId);
  }
});

it("stores damaged returns once when a valid photo request is replayed", async () => {
  const fixture = await createFixture([5]);
  const [borrowingLineId] = fixture.lineIds;
  const request = damagedReturn(fixture);
  mockUser.mockResolvedValue({
    id: fixture.actor.id,
    name: fixture.actor.name,
    isActive: true,
    roles: ["HK_STAFF"],
  });
  const bytes = await sharp({
    create: { width: 12, height: 12, channels: 3, background: "#b45309" },
  }).png().toBuffer();
  const photo = new File([new Uint8Array(bytes)], "return.png", {
    type: "image/png",
  });

  try {
    expect((await post(request, [photo])).status).toBe(201);
    expect((await post(request, [photo])).status).toBe(200);

    const line = await db.stockBorrowingLine.findUniqueOrThrow({
      where: { id: borrowingLineId },
    });
    expect(line.outstandingQuantity).toBe(3);
    expect(await db.stockBalance.findUnique({
      where: {
        itemId_locationId_status: {
          itemId: fixture.item.id,
          locationId: fixture.location.id,
          status: "IN_CARE",
        },
      },
      select: { quantity: true },
    })).toEqual({ quantity: 2 });
    expect(await db.stockReturnPhoto.count({
      where: { returnBatchId: request.requestId },
    })).toBe(1);
  } finally {
    await cleanUp(fixture, request.requestId);
  }
});

it("rejects an undecodable return photo without changing stock", async () => {
  const fixture = await createFixture([5]);
  const [borrowingLineId] = fixture.lineIds;
  const request = damagedReturn(fixture);
  mockUser.mockResolvedValue({
    id: fixture.actor.id,
    name: fixture.actor.name,
    isActive: true,
    roles: ["HK_STAFF"],
  });
  const photo = new File(["not an image"], "broken.png", {
    type: "image/png",
  });

  try {
    const response = await post(request, [photo]);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "INVALID_PHOTO" });
    await expectUnchanged(fixture, borrowingLineId);
  } finally {
    await cleanUp(fixture, request.requestId);
  }
});

it("serves a private return photo only with read access and the matching batch", async () => {
  const fixture = await createFixture([5]);
  const input = damagedReturn(fixture);
  const user = {
    id: fixture.actor.id,
    name: fixture.actor.name,
    isActive: true as const,
  };

  const bytes = await sharp({
    create: { width: 12, height: 12, channels: 3, background: "#b45309" },
  }).png().toBuffer();
  const upload = new File([new Uint8Array(bytes)], "return.png", {
    type: "image/png",
  });

  try {
    mockUser.mockResolvedValue({ ...user, roles: ["HK_STAFF"] });
    expect((await post(input, [upload])).status).toBe(201);

    const photo = await db.stockReturnPhoto.findFirstOrThrow({
      where: { returnBatchId: input.requestId },
      select: { id: true },
    });

    const read = (returnBatchId: string) =>
      getReturnPhoto(
        new Request(
          `${origin}/api/stock-returns/${returnBatchId}/photos/${photo.id}`,
        ),
        { params: Promise.resolve({ returnBatchId, photoId: photo.id }) },
      );

    mockUser.mockResolvedValue(null);
    expect((await read(input.requestId)).status).toBe(401);

    mockUser.mockResolvedValue({ ...user, roles: ["SYSTEM_ADMIN"] });
    expect((await read(input.requestId)).status).toBe(403);

    mockUser.mockResolvedValue({ ...user, roles: ["MANAGEMENT"] });
    expect((await read(randomUUID())).status).toBe(404);
    expect((await read("invalid-id")).status).toBe(404);

    const response = await read(input.requestId);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    const metadata = await sharp(
      Buffer.from(await response.arrayBuffer()),
    ).metadata();
    expect(metadata).toMatchObject({ format: "webp", width: 12, height: 12 });
  } finally {
    await cleanUp(fixture, input.requestId);
  }
});

it("returns stock quantities and private photo URLs to authorized readers", async () => {
  const fixture = await createFixture([5]);
  const input = damagedReturn(fixture);
  const user = {
    id: fixture.actor.id,
    name: fixture.actor.name,
    isActive: true as const,
  };

  const bytes = await sharp({
    create: { width: 12, height: 12, channels: 3, background: "#b45309" },
  }).png().toBuffer();
  const upload = new File([new Uint8Array(bytes)], "return.png", {
    type: "image/png",
  });

  const read = (returnBatchId: string) =>
    getStockReturn(
      new Request(`${origin}/api/stock-returns/${returnBatchId}`),
      { params: Promise.resolve({ returnBatchId }) },
    );

  try {
    mockUser.mockResolvedValue({ ...user, roles: ["HK_STAFF"] });
    expect((await post(input, [upload])).status).toBe(201);

    const photo = await db.stockReturnPhoto.findFirstOrThrow({
      where: { returnBatchId: input.requestId },
      select: { id: true },
    });

    mockUser.mockResolvedValue(null);
    expect((await read(input.requestId)).status).toBe(401);

    mockUser.mockResolvedValue({ ...user, roles: ["SYSTEM_ADMIN"] });
    expect((await read(input.requestId)).status).toBe(403);

    mockUser.mockResolvedValue({ ...user, roles: ["MANAGEMENT"] });
    expect((await read("invalid-id")).status).toBe(404);
    expect((await read(randomUUID())).status).toBe(404);

    const response = await read(input.requestId);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");

    const detail = await response.json();
    expect(detail).toMatchObject({
      id: input.requestId,
      guestVisitId: fixture.visit.id,
      receivedBy: { id: fixture.actor.id, name: fixture.actor.name },
      totalQuantity: 2,
      lines: [{
        quantity: 2,
        condition: "DAMAGED",
        needsCare: true,
        location: { id: fixture.location.id, name: fixture.location.name },
        item: { id: fixture.item.id, name: fixture.item.name },
        borrowing: {
          id: fixture.borrowing.id,
          primaryGuestNameSnapshot: fixture.borrowing.primaryGuestNameSnapshot,
          roomNumberSnapshot: fixture.borrowing.roomNumberSnapshot,
        },
      }],
    });
    expect(detail.photos).toEqual([{
      id: photo.id,
      url: `/api/stock-returns/${input.requestId}/photos/${photo.id}`,
    }]);
    expect(detail).not.toHaveProperty("requestHash");
  } finally {
    await cleanUp(fixture, input.requestId);
  }
});

it("lists only outstanding stock for the selected visit after checkout", async () => {
  const fixture = await createFixture([5, 2]);
  const otherVisit = await createFixture([4]);
  const [openLineId, closedLineId] = fixture.lineIds;
  const cleanupId = randomUUID();

  const read = () =>
    getOutstandingStock(
      new Request(`${origin}/api/guest-visits/${fixture.visit.id}/outstanding-stock`),
      { params: Promise.resolve({ visitId: fixture.visit.id }) },
    );

  try {
    await db.stockBorrowingLine.update({
      where: { id: closedLineId },
      data: { outstandingQuantity: 0 },
    });
    await db.guestVisit.update({
      where: { id: fixture.visit.id },
      data: { status: "CHECKED_OUT", checkedOutAt: new Date() },
    });

    mockUser.mockResolvedValue(null);
    expect((await read()).status).toBe(401);

    const user = {
      id: fixture.actor.id,
      name: fixture.actor.name,
      isActive: true as const,
    };

    mockUser.mockResolvedValue({ ...user, roles: ["MANAGEMENT"] });
    expect((await read()).status).toBe(403);

    mockUser.mockResolvedValue({ ...user, roles: ["HK_STAFF"] });
    const response = await read();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      lines: [{
        id: openLineId,
        outstandingQuantity: 5,
        item: { id: fixture.item.id, name: fixture.item.name, department: "HK" },
        borrowing: {
          id: fixture.borrowing.id,
          issuedAt: fixture.borrowing.issuedAt.toISOString(),
        },
      }],
      nextCursor: null,
    });
  } finally {
    await cleanUp(fixture, cleanupId);
    await cleanUp(otherVisit, cleanupId);
  }
});

it("requires checkout acknowledgement for outstanding stock and allows a later partial return", async () => {
  const fixture = await createFixture([5, 2]);
  const [openLineId, closedLineId] = fixture.lineIds;
  const requestId = randomUUID();

  try {
    await db.stockBorrowingLine.update({
      where: { id: closedLineId },
      data: { outstandingQuantity: 0 },
    });

    await expect(
      checkoutGuestVisit(fixture.visit.id, {}, fixture.actor.id),
    ).rejects.toMatchObject({
      name: GuestVisitCheckoutError.name,
      code: "OUTSTANDING_BORROWINGS",
      outstandingLines: 5,
    });

    expect(await db.guestVisit.findUniqueOrThrow({
      where: { id: fixture.visit.id },
      select: { status: true },
    })).toEqual({ status: "STAYING" });

    const checkout = await checkoutGuestVisit(
      fixture.visit.id,
      { acknowledgeOutstanding: true },
      fixture.actor.id,
    );
    expect(checkout.visit.status).toBe("CHECKED_OUT");
    expect(checkout.outstandingLines).toBe(5);

    await receive(fixture, {
      requestId,
      guestVisitId: fixture.visit.id,
      defaultLocationId: fixture.location.id,
      lines: [{
        borrowingLineId: openLineId,
        quantity: 2,
        condition: "GOOD",
        needsCare: false,
      }],
    });

    const replay = await checkoutGuestVisit(
      fixture.visit.id,
      {},
      fixture.actor.id,
    );
    expect(replay.alreadyCheckedOut).toBe(true);
    expect(replay.outstandingLines).toBe(3);

    expect(await db.auditEvent.count({
      where: {
        entityType: "GUEST_VISIT",
        entityId: fixture.visit.id,
        action: "GUEST_VISIT_CHECKED_OUT",
      },
    })).toBe(1);
  } finally {
    await db.auditEvent.deleteMany({
      where: {
        entityType: "GUEST_VISIT",
        entityId: fixture.visit.id,
        action: "GUEST_VISIT_CHECKED_OUT",
      },
    });
    await cleanUp(fixture, requestId);
  }
});

it("splits returned stock by care needs and applies the same request only once", async () => {
  const fixture = await createFixture([5]);
  const [borrowingLineId] = fixture.lineIds;
  const requestId = randomUUID();

  const input = {
    requestId,
    guestVisitId: fixture.visit.id,
    defaultLocationId: fixture.location.id,
    lines: [
      { borrowingLineId, quantity: 3, condition: "GOOD", needsCare: false },
      { borrowingLineId, quantity: 2, condition: "GOOD", needsCare: true },
    ],
  } satisfies ReceiveStockReturnInput;

  try {
    await expect(receive(fixture, input)).resolves.toEqual({
      id: requestId,
      replayed: false,
    });
    await expect(receive(fixture, input)).resolves.toEqual({
      id: requestId,
      replayed: true,
    });

    const loan = await db.stockBorrowingLine.findUniqueOrThrow({
      where: { id: borrowingLineId },
    });
    expect(loan.outstandingQuantity).toBe(0);

    const balances = await db.stockBalance.findMany({
      where: { itemId: fixture.item.id, locationId: fixture.location.id },
      select: { status: true, quantity: true },
    });
    expect(balances).toHaveLength(2);
    expect(balances).toEqual(expect.arrayContaining([
      { status: "READY", quantity: 3 },
      { status: "IN_CARE", quantity: 2 },
    ]));

    const batch = await db.returnBatch.findUniqueOrThrow({
      where: { id: requestId },
      select: {
        stockLines: {
          select: {
            stockBorrowingLineId: true,
            locationId: true,
            quantity: true,
            condition: true,
            needsCare: true,
          },
        },
      },
    });
    expect(batch.stockLines).toHaveLength(2);
    expect(batch.stockLines).toEqual(expect.arrayContaining([
      {
        stockBorrowingLineId: borrowingLineId,
        locationId: fixture.location.id,
        quantity: 3,
        condition: "GOOD",
        needsCare: false,
      },
      {
        stockBorrowingLineId: borrowingLineId,
        locationId: fixture.location.id,
        quantity: 2,
        condition: "GOOD",
        needsCare: true,
      },
    ]));
  } finally {
    await cleanUp(fixture, requestId);
  }
});

it("rolls back the entire return when a later line exceeds its outstanding quantity", async () => {
  const fixture = await createFixture([5, 1]);
  const [firstLineId, secondLineId] = fixture.lineIds;
  const requestId = randomUUID();

  const input = {
    requestId,
    guestVisitId: fixture.visit.id,
    defaultLocationId: fixture.location.id,
    lines: [
      {
        borrowingLineId: firstLineId,
        quantity: 2,
        condition: "GOOD",
        needsCare: false,
      },
      {
        borrowingLineId: secondLineId,
        quantity: 2,
        condition: "GOOD",
        needsCare: false,
      },
    ],
  } satisfies ReceiveStockReturnInput;

  try {
    await expect(receive(fixture, input)).rejects.toThrow(
      new StockReturnError("QUANTITY_UNAVAILABLE"),
    );

    const loans = await db.stockBorrowingLine.findMany({
      where: { borrowingId: fixture.borrowing.id },
      orderBy: { id: "asc" },
      select: { id: true, outstandingQuantity: true },
    });
    expect(loans).toEqual([
      { id: firstLineId, outstandingQuantity: 5 },
      { id: secondLineId, outstandingQuantity: 1 },
    ]);

    expect(await db.stockBalance.count({
      where: { itemId: fixture.item.id },
    })).toBe(0);

    expect(await db.returnBatch.findUnique({
      where: { id: requestId },
    })).toBeNull();
  } finally {
    await cleanUp(fixture, requestId);
  }
});

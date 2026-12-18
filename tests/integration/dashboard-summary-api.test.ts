import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "../../src/app/api/dashboard/summary/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import type { getDashboardSummary } from "../../src/server/dashboard-summary";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));
type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;
type Summary = Awaited<ReturnType<typeof getDashboardSummary>>;
const mockUser = vi.mocked(getActiveUser);
let actor: ActiveUser;
let userId: string | undefined;

async function readSummary() {
  const response = await GET();
  expect(response.status).toBe(200);
  return response.json() as Promise<Summary>;
}

beforeEach(async () => {
  mockUser.mockReset();
  const user = await db.user.create({
    data: { name: "Dashboard summary test", email: randomUUID() + "@example.test" },
  });
  userId = user.id;
  actor = { id: user.id, name: user.name, isActive: true, roles: ["HK_STAFF"] };
  mockUser.mockResolvedValue(actor);
});

afterEach(async () => {
  if (!userId) return;
  await db.$transaction([
    db.stockAudit.deleteMany({ where: { createdById: userId } }),
    db.stockBorrowingLine.deleteMany({ where: { item: { createdById: userId } } }),
    db.borrowing.deleteMany({ where: { issuedById: userId } }),
    db.guestVisit.deleteMany({ where: { createdById: userId } }),
    db.stockBalance.deleteMany({ where: { item: { createdById: userId } } }),
    db.location.deleteMany({ where: { code: { startsWith: "DASH-" + userId } } }),
    db.item.deleteMany({ where: { createdById: userId } }),
    db.user.delete({ where: { id: userId } }),
  ]);
  userId = undefined;
});

afterAll(() => db.$disconnect());

it("authorizes dashboard roles and disables response caching", async () => {
  mockUser.mockResolvedValue(null);
  expect((await GET()).status).toBe(401);
  mockUser.mockResolvedValue({ ...actor, roles: ["SYSTEM_ADMIN"] });
  expect((await GET()).status).toBe(403);
  for (const role of ["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const) {
    mockUser.mockResolvedValue({ ...actor, roles: [role] });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
});

it("counts quantity stock by status, scopes by department, and keeps unit borrowings visible", async () => {
  await db.$transaction(async (tx) => {
    // Both counts and fixtures share a snapshot, excluding parallel test writes.
    const snapshotQuery = tx.$queryRaw.bind(tx);
    const summaryQuery = vi.spyOn(db, "$queryRaw").mockImplementation(snapshotQuery);
    try {
      mockUser.mockResolvedValue({ ...actor, roles: ["HK_STAFF", "FB_STAFF"] });
      const before = await readSummary();
      mockUser.mockResolvedValue({ ...actor, roles: ["HK_STAFF"] });
      const beforeHk = await readSummary();

      const name = "Dashboard " + randomUUID();
      const make = (suffix: string, extra: Record<string, unknown> = {}) =>
        tx.item.create({ data: {
          name: name + suffix, normalizedName: (name + suffix).toLowerCase(),
          createdById: actor.id, updatedById: actor.id, ...extra,
        } });
      const hk = await make(" hk");
      const fb = await make(" fb", { department: "FB" });
      const inactive = await make(" inactive", { isActive: false });
      const active = await tx.location.create({ data: { code: "DASH-" + userId + "-a", name: "Aktif " + name } });
      const closed = await tx.location.create({ data: { code: "DASH-" + userId + "-c", name: "Nonaktif " + name, isActive: false } });
      await tx.stockBalance.createMany({ data: [
        { itemId: hk.id, locationId: active.id, status: "READY", quantity: 10 },
        { itemId: hk.id, locationId: closed.id, status: "READY", quantity: 4 },
        { itemId: hk.id, locationId: active.id, status: "IN_CARE", quantity: 3 },
        { itemId: hk.id, locationId: active.id, status: "PENDING_VERIFICATION", quantity: 2 },
        { itemId: hk.id, locationId: active.id, status: "MISSING", quantity: 1 },
        { itemId: hk.id, locationId: active.id, status: "LOST", quantity: 5 },
        { itemId: hk.id, locationId: active.id, status: "RETIRED", quantity: 6 },
        { itemId: fb.id, locationId: active.id, status: "READY", quantity: 7 },
        { itemId: inactive.id, locationId: active.id, status: "READY", quantity: 9 },
      ] });
      const visit = await tx.guestVisit.create({ data: {
        primaryGuestName: name, normalizedPrimaryGuestName: name.toLowerCase(),
        roomNumber: "TEST-" + randomUUID(),
        checkInDate: new Date("2026-10-28T00:00:00.000Z"),
        plannedCheckoutDate: new Date("2026-10-30T00:00:00.000Z"),
        createdById: actor.id, updatedById: actor.id,
      } });
      await tx.borrowing.create({ data: {
        guestVisitId: visit.id, requestHash: "b".repeat(64),
        primaryGuestNameSnapshot: name, roomNumberSnapshot: visit.roomNumber, issuedById: actor.id,
        stockLines: { create: [{ itemId: hk.id, issuedQuantity: 8, outstandingQuantity: 5 }] },
      } });

      mockUser.mockResolvedValue({ ...actor, roles: ["HK_STAFF", "FB_STAFF"] });
      const after = await readSummary();
      const inv = (summary: Summary) => summary.inventory;
      // HK + FB: HK ready (10) + FB ready (7); closed location and inactive item are not ready.
      expect(inv(after).ready - inv(before).ready).toBe(17);
      expect(inv(after).inCare - inv(before).inCare).toBe(3);
      expect(inv(after).pendingVerification - inv(before).pendingVerification).toBe(2);
      expect(inv(after).missing - inv(before).missing).toBe(1);
      expect(inv(after).lost - inv(before).lost).toBe(5);
      expect(inv(after).retired - inv(before).retired).toBe(6);
      expect(inv(after).borrowed - inv(before).borrowed).toBe(5);
      // Registered = every balance (incl. closed location, inactive item) + outstanding loans.
      expect(inv(after).registeredQuantity - inv(before).registeredQuantity).toBe(10 + 4 + 3 + 2 + 1 + 5 + 6 + 7 + 9 + 5);

      mockUser.mockResolvedValue({ ...actor, roles: ["HK_STAFF"] });
      const afterHk = await readSummary();
      expect(inv(afterHk).ready - inv(beforeHk).ready).toBe(10);
      expect(inv(afterHk).borrowed - inv(beforeHk).borrowed).toBe(5);
    } finally {
      summaryQuery.mockRestore();
    }
  }, { isolationLevel: "RepeatableRead", timeout: 15_000 });
});

it("reports active audit freezes only for the caller departments", async () => {
  const name = "Dashboard audit " + randomUUID();
  const item = await db.item.create({ data: {
    name, normalizedName: name.toLowerCase(), department: "FB", createdById: actor.id, updatedById: actor.id,
  } });
  await db.stockAudit.create({ data: {
    sessionCode: "DASH-" + randomUUID(), department: "FB", auditDate: new Date("2026-12-17T00:00:00.000Z"),
    status: "ACTIVE", startedAt: new Date(), createdById: actor.id,
    scopeItems: { create: [{ itemId: item.id, reservedQty: 2 }] },
  } });

  mockUser.mockResolvedValue({ ...actor, roles: ["FB_STAFF"] });
  const fb = await readSummary();
  expect(fb.audits.frozenItems).toBeGreaterThanOrEqual(1);
  expect(fb.audits.active.some((audit) => audit.department === "FB" && audit.itemCount === 1)).toBe(true);

  mockUser.mockResolvedValue({ ...actor, roles: ["HK_STAFF"] });
  const hk = await readSummary();
  expect(hk.audits.active.every((audit) => audit.department === "HK")).toBe(true);
});

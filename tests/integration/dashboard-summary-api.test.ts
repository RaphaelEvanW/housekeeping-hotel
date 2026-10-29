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
    db.borrowingLine.deleteMany({ where: { borrowing: { issuedById: userId } } }),
    db.borrowing.deleteMany({ where: { issuedById: userId } }),
    db.guestVisit.deleteMany({ where: { createdById: userId } }),
    db.itemUnit.deleteMany({ where: { createdById: userId } }),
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

it("counts physical states and keeps settled lost units out of outstanding", async () => {
  await db.$transaction(async (tx) => {
    // Both counts and fixtures share a snapshot, excluding parallel test writes.
    const snapshotQuery = tx.$queryRaw.bind(tx);
    const summaryQuery = vi.spyOn(db, "$queryRaw")
      .mockImplementation(snapshotQuery);
    try {
      const before = await readSummary();
      const name = "Dashboard " + randomUUID();
      const item = await tx.item.create({
        data: { name, normalizedName: name.toLowerCase(), createdById: actor.id, updatedById: actor.id },
      });
      const inactiveName = name + " inactive";
      const inactiveItem = await tx.item.create({
        data: {
          name: inactiveName,
          normalizedName: inactiveName.toLowerCase(),
          isActive: false,
          createdById: actor.id,
          updatedById: actor.id,
        },
      });
      const ids = Object.fromEntries(
        ["ready", "inactive", "retired", "lost", "storage", "inspection", "verification", "missing", "settled"]
          .map(key => [key, randomUUID()]),
      ) as Record<string, string>;
      const base = { itemId: item.id, createdById: actor.id, updatedById: actor.id };
      await tx.itemUnit.createMany({ data: [
        { ...base, id: ids.ready },
        { ...base, id: ids.inactive, itemId: inactiveItem.id },
        { ...base, id: ids.retired, lifecycle: "RETIRED" },
        { ...base, id: ids.lost, custody: "GUEST", lossState: "LOST", readiness: "ON_HOLD" },
        { ...base, id: ids.storage },
        { ...base, id: ids.inspection, readiness: "PENDING_INSPECTION" },
        { ...base, id: ids.verification, readiness: "PENDING_VERIFICATION" },
        { ...base, id: ids.missing, lossState: "MISSING", readiness: "ON_HOLD" },
        { ...base, id: ids.settled, lossState: "LOST", readiness: "ON_HOLD" },
      ] });
      const visit = await tx.guestVisit.create({ data: {
        primaryGuestName: name,
        normalizedPrimaryGuestName: name.toLowerCase(),
        roomNumber: "TEST-" + randomUUID(),
        checkInDate: new Date("2026-10-28T00:00:00.000Z"),
        plannedCheckoutDate: new Date("2026-10-30T00:00:00.000Z"),
        createdById: actor.id,
        updatedById: actor.id,
      } });
      await tx.borrowing.create({ data: {
        guestVisitId: visit.id,
        requestHash: "a".repeat(64),
        primaryGuestNameSnapshot: name,
        roomNumberSnapshot: visit.roomNumber,
        issuedById: actor.id,
        lines: { create: [
          { unitId: ids.lost, conditionAtIssue: "GOOD" },
          { unitId: ids.storage, conditionAtIssue: "GOOD" },
          {
            unitId: ids.settled,
            conditionAtIssue: "GOOD",
            status: "SETTLED",
            resolutionMethod: "COMPENSATION",
            resolvedAt: new Date(),
          },
        ] },
      } });
      const after = await readSummary();
      expect(after.inventory.registeredUnits - before.inventory.registeredUnits).toBe(9);
      expect(after.inventory.readyUnits - before.inventory.readyUnits).toBe(1);
      expect(after.inventory.retiredUnits - before.inventory.retiredUnits).toBe(1);
      expect(after.inventory.onHoldUnits - before.inventory.onHoldUnits).toBe(3);
      expect(after.inventory.pendingInspectionUnits - before.inventory.pendingInspectionUnits).toBe(1);
      expect(after.inventory.pendingVerificationUnits - before.inventory.pendingVerificationUnits).toBe(1);
      expect(after.inventory.missingUnits - before.inventory.missingUnits).toBe(1);
      expect(after.inventory.lostUnits - before.inventory.lostUnits).toBe(2);
      expect(after.borrowings.outstandingUnits - before.borrowings.outstandingUnits).toBe(2);
    } finally {
      summaryQuery.mockRestore();
    }
  }, { isolationLevel: "RepeatableRead", timeout: 15_000 });
});

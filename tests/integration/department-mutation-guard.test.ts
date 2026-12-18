import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { PATCH as PATCH_ITEM } from "../../src/app/api/items/[itemId]/route";
import { POST as REQUEST_DEACTIVATION } from "../../src/app/api/items/[itemId]/deactivation-requests/route";
import { POST as REACTIVATE } from "../../src/app/api/items/[itemId]/reactivations/route";
import { GET as ITEM_PHOTOS } from "../../src/app/api/items/[itemId]/photos/[photoId]/route";
import { POST as MAINTENANCE_START } from "../../src/app/api/stock-maintenance/route";
import { POST as MAINTENANCE_COMPLETE } from "../../src/app/api/stock-maintenance/[entryId]/complete/route";
import { POST as MAINTENANCE_VERIFY } from "../../src/app/api/stock-maintenance/[entryId]/verify/route";
import { POST as MAINTENANCE_RELEASE } from "../../src/app/api/stock-maintenance/[entryId]/release/route";
import { POST as STOCK_BORROWING } from "../../src/app/api/stock-borrowings/route";
import { POST as STOCK_RETURN } from "../../src/app/api/stock-returns/route";
import { POST as STOCK_RECEIPT } from "../../src/app/api/stock-receipts/route";
import { GET as UNIT_DETAIL, PATCH as UNIT_PATCH } from "../../src/app/api/item-units/[unitId]/route";
import { GET as UNIT_HISTORY } from "../../src/app/api/item-units/[unitId]/history/route";
import { POST as UNIT_RETIRE } from "../../src/app/api/item-unit-retirements/route";
import { POST as UNIT_MISSING } from "../../src/app/api/item-unit-missing-reports/route";
import { POST as UNIT_VERIFY } from "../../src/app/api/unit-verifications/route";
import { POST as UNIT_HANDOVER } from "../../src/app/api/unit-maintenance/handover/route";
import { POST as DEACT_DECISION } from "../../src/app/api/item-deactivation-requests/[requestId]/decision/route";
import { GET as OUTSTANDING_STOCK } from "../../src/app/api/guest-visits/[visitId]/outstanding-stock/route";
import { GET as RETURN_BATCH } from "../../src/app/api/stock-returns/[returnBatchId]/route";
import { GET as RETURN_BATCH_PHOTO } from "../../src/app/api/stock-returns/[returnBatchId]/photos/[photoId]/route";
import { GET as LOSS_LIST } from "../../src/app/api/borrowing-loss-reports/route";
import { GET as LOSS_DETAIL } from "../../src/app/api/borrowing-loss-reports/[reportId]/route";
import { POST as LOSS_DECISION } from "../../src/app/api/borrowing-loss-reports/[reportId]/decision/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));
const activeUser = vi.mocked(getActiveUser);
type Actor = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;
const origin = "http://localhost:3000";

let actor: Actor;
let fbItemId: string;
let hkItemId: string;
let locationId: string;
let visitId: string;
let borrowingLineId: string;
let entryId: string;
let fbUnitId: string;
let hkUnitId: string;
let requestId: string;
let returnBatchId: string;
let stockReturnPhotoId: string;
let lossReportId: string;
const photoId = randomUUID();

const as = (role: Actor["roles"][number]) => activeUser.mockResolvedValue({ ...actor, roles: [role] });
const json = (body: unknown = {}) =>
  new Request(`${origin}/api/x`, {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const multipart = (data: unknown) => {
  const form = new FormData();
  form.set("data", JSON.stringify(data));
  return new Request(`${origin}/api/x`, { method: "POST", headers: { origin }, body: form });
};
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

type Probe = () => Promise<Response>;
function probes(itemId: string): Record<string, Probe> {
  return {
    "PATCH item": () => PATCH_ITEM(new Request(`${origin}/api/x`, {
      method: "PATCH", headers: { origin, "Content-Type": "application/json" }, body: "{}",
    }), ctx({ itemId })),
    "request deactivation": () => REQUEST_DEACTIVATION(json(), ctx({ itemId })),
    reactivate: () => REACTIVATE(json(), ctx({ itemId })),
    "start maintenance": () => MAINTENANCE_START(json({ itemId, locationId, quantity: 1, notes: "x" })),
    "stock receipt": () => STOCK_RECEIPT(multipart({ requestId: randomUUID(), itemId, initialLocationId: locationId, quantity: 1 })),
    "stock borrowing": () => STOCK_BORROWING(multipart({ requestId: randomUUID(), guestVisitId: visitId, lines: [{ itemId, quantity: 1 }] })),
  };
}

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv("BETTER_AUTH_TRUSTED_ORIGINS", origin);
  const suffix = randomUUID();
  const user = await db.user.create({ data: { name: "Dept guard test", email: `${suffix}@example.test` } });
  actor = { id: user.id, name: user.name, isActive: true, roles: ["HK_STAFF"] };
  const make = (department: "HK" | "FB") => db.item.create({
    data: { name: `Guard ${department} ${suffix}`, normalizedName: `guard ${department} ${suffix}`, department, createdById: user.id, updatedById: user.id },
  });
  fbItemId = (await make("FB")).id;
  hkItemId = (await make("HK")).id;
  locationId = (await db.location.create({ data: { code: `G-${suffix}`, name: "Gudang guard" } })).id;
  visitId = (await db.guestVisit.create({ data: { roomNumber: `G-${suffix.slice(0, 8)}`, createdById: user.id, updatedById: user.id } })).id;
  const borrowing = await db.borrowing.create({
    data: { guestVisitId: visitId, requestHash: "a".repeat(64), primaryGuestNameSnapshot: "Kamar", roomNumberSnapshot: "G", issuedById: user.id },
  });
  borrowingLineId = (await db.stockBorrowingLine.create({
    data: { borrowingId: borrowing.id, itemId: fbItemId, issuedQuantity: 2, outstandingQuantity: 2 },
  })).id;
  const makeUnit = async (itemId: string) =>
    (await db.itemUnit.create({ data: { itemId, createdById: user.id, updatedById: user.id } })).id;
  fbUnitId = await makeUnit(fbItemId);
  hkUnitId = await makeUnit(hkItemId);
  requestId = (
    await db.itemDeactivationRequest.create({ data: { itemId: fbItemId, reason: "x", requestedById: user.id } })
  ).id;
  returnBatchId = (await db.returnBatch.create({
    data: { guestVisitId: visitId, requestHash: "b".repeat(64), defaultLocationId: locationId, receivedById: user.id },
  })).id;
  await db.stockReturnLine.create({
    data: { returnBatchId, stockBorrowingLineId: borrowingLineId, locationId, quantity: 1, condition: "GOOD", needsCare: false },
  });
  stockReturnPhotoId = (await db.stockReturnPhoto.create({
    data: { returnBatchId, photoKey: `guard-${randomUUID()}.webp` },
  })).id;
  const legacyBorrowing = await db.borrowing.create({
    data: { guestVisitId: visitId, requestHash: "d".repeat(64), primaryGuestNameSnapshot: "Kamar", roomNumberSnapshot: "G", issuedById: user.id },
  });
  const legacyLine = await db.borrowingLine.create({
    data: { borrowingId: legacyBorrowing.id, unitId: fbUnitId, conditionAtIssue: "GOOD" },
  });
  lossReportId = (await db.borrowingLossReport.create({
    data: { id: randomUUID(), borrowingLineId: legacyLine.id, notes: "x", requestHash: "e".repeat(64), reportedById: user.id },
  })).id;
  await db.stockBalance.create({ data: { itemId: fbItemId, locationId, status: "IN_CARE", quantity: 2 } });
  entryId = (await db.stockMaintenanceEntry.create({
    data: { itemId: fbItemId, locationId, quantity: 2, status: "IN_MAINTENANCE", notes: "x", createdById: user.id },
  })).id;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  const items = [fbItemId, hkItemId];
  await db.$transaction([
    db.stockReturnPhoto.deleteMany({ where: { returnBatchId } }),
    db.stockReturnLine.deleteMany({ where: { returnBatchId } }),
    db.returnBatch.deleteMany({ where: { id: returnBatchId } }),
    db.borrowingLossReport.deleteMany({ where: { id: lossReportId } }),
    db.borrowingLine.deleteMany({ where: { unitId: { in: [fbUnitId, hkUnitId] } } }),
    db.stockMovement.deleteMany({ where: { itemId: { in: items } } }),
    db.stockMaintenanceRelease.deleteMany({ where: { entry: { itemId: { in: items } } } }),
    db.stockMaintenanceEntry.deleteMany({ where: { itemId: { in: items } } }),
    db.stockBorrowingLine.deleteMany({ where: { itemId: { in: items } } }),
    db.borrowing.deleteMany({ where: { guestVisitId: visitId } }),
    db.stockBalance.deleteMany({ where: { itemId: { in: items } } }),
    db.itemDeactivationRequest.deleteMany({ where: { itemId: { in: items } } }),
    db.itemUnit.deleteMany({ where: { itemId: { in: items } } }),
    db.guestVisit.deleteMany({ where: { id: visitId } }),
    db.item.deleteMany({ where: { id: { in: items } } }),
    db.location.deleteMany({ where: { id: locationId } }),
    db.auditEvent.deleteMany({ where: { actorId: actor.id } }),
    db.user.delete({ where: { id: actor.id } }),
  ]);
});

afterAll(() => db.$disconnect());

async function expectDepartmentDenied(response: Response) {
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error: "DEPARTMENT_FORBIDDEN" });
}
async function expectNotDepartmentDenied(response: Response) {
  const body = await response.clone().json().catch(() => null);
  expect(body?.error).not.toBe("DEPARTMENT_FORBIDDEN");
}

it.each(["HK_STAFF", "HK_SUPERVISOR"] as const)("%s cannot mutate FB items or their stock", async (role) => {
  as(role);
  for (const [name, run] of Object.entries(probes(fbItemId))) {
    const response = await run();
    expect(response.status, name).toBe(403);
    expect((await response.json()).error, name).toMatch(/DEPARTMENT_FORBIDDEN|FORBIDDEN/);
  }
});

it.each(["FB_STAFF", "FB_SUPERVISOR"] as const)("%s is not blocked by the department guard on FB items", async (role) => {
  as(role);
  for (const [name, run] of Object.entries(probes(fbItemId))) {
    const response = await run();
    expect((await response.clone().json().catch(() => ({}))).error, name).not.toBe("DEPARTMENT_FORBIDDEN");
  }
});

it("HK staff are not blocked on HK items, FB staff are blocked on HK items", async () => {
  as("HK_STAFF");
  for (const [name, run] of Object.entries(probes(hkItemId))) {
    expect((await (await run()).clone().json().catch(() => ({}))).error, name).not.toBe("DEPARTMENT_FORBIDDEN");
  }
  as("FB_STAFF");
  await expectDepartmentDenied(await probes(hkItemId)["start maintenance"]());
  await expectDepartmentDenied(await probes(hkItemId)["stock receipt"]());
});

it("guards maintenance completion, verification, release, and returns by the item's department", async () => {
  as("HK_SUPERVISOR");
  await expectDepartmentDenied(await MAINTENANCE_COMPLETE(json({ quantity: 1, notes: "x" }), ctx({ entryId })));
  await expectDepartmentDenied(await MAINTENANCE_VERIFY(json({ result: "FIT_FOR_USE", quantity: 1, notes: "x" }), ctx({ entryId })));
  await expectDepartmentDenied(await MAINTENANCE_RELEASE(json({ quantity: 1, notes: "x" }), ctx({ entryId })));
  await expectDepartmentDenied(await STOCK_RETURN(multipart({
    requestId: randomUUID(), guestVisitId: visitId, defaultLocationId: locationId,
    lines: [{ borrowingLineId, quantity: 1, condition: "GOOD" }],
  })));
  as("FB_STAFF");
  const done = await MAINTENANCE_COMPLETE(json({ quantity: 1, notes: "Dicuci" }), ctx({ entryId }));
  expect(done.status).toBe(201);
  as("FB_SUPERVISOR");
  const verified = await MAINTENANCE_VERIFY(json({ result: "FIT_FOR_USE", quantity: 1, notes: "ok" }), ctx({ entryId }));
  expect(verified.status).toBe(201);
});

it("hides item photos of another department", async () => {
  as("HK_STAFF");
  const response = await ITEM_PHOTOS(new Request(`${origin}/api/x`), ctx({ itemId: fbItemId, photoId }));
  expect(response.status).toBe(404);
  await expectNotDepartmentDenied(response);
});

it("lets roles that see every department pass the department guard", async () => {
  for (const role of ["MANAGEMENT", "DUTY_MANAGER"] as const) {
    as(role);
    // these roles hold no mutation permission, so the permission check (403 FORBIDDEN) answers first
    const response = await probes(fbItemId)["start maintenance"]();
    expect(response.status).toBe(403);
    expect((await response.json()).error).not.toBe("DEPARTMENT_FORBIDDEN");
  }
});

function legacyProbes(unitId: string): Record<string, Probe> {
  const now = new Date().toISOString();
  return {
    "retire unit": () => UNIT_RETIRE(json({ requestId: randomUUID(), unitId, reason: "x" })),
    "report missing": () => UNIT_MISSING(json({ requestId: randomUUID(), unitId, notes: "x" })),
    "verify unit": () => UNIT_VERIFY(multipart({ requestId: randomUUID(), units: [{ unitId, expectedUpdatedAt: now, result: "FIT_FOR_USE", notes: "x" }] })),
    "handover unit": () => UNIT_HANDOVER(multipart({ requestId: randomUUID(), unitId, expectedUpdatedAt: now, occurredAt: now, condition: "DAMAGED", handedOverTo: "Teknisi", notes: "x" })),
    "patch unit": () =>
      UNIT_PATCH(
        new Request(`${origin}/api/x`, { method: "PATCH", headers: { origin, "Content-Type": "application/json" }, body: "{}" }),
        ctx({ unitId }),
      ),
  };
}

it("keeps legacy unit routes inside the actor's department", async () => {
  as("HK_SUPERVISOR");
  for (const [name, run] of Object.entries(legacyProbes(fbUnitId))) {
    const response = await run();
    expect(response.status, name).toBe(403);
    expect(await response.json(), name).toMatchObject({ error: "DEPARTMENT_FORBIDDEN" });
  }
  for (const [name, run] of Object.entries(legacyProbes(hkUnitId))) {
    await expectNotDepartmentDenied(await run());
    void name;
  }
  as("FB_SUPERVISOR");
  for (const run of Object.values(legacyProbes(fbUnitId))) {
    await expectNotDepartmentDenied(await run());
  }
});

it("hides legacy unit detail/history and protects deactivation decisions across departments", async () => {
  as("HK_STAFF");
  const get = () => new Request(`${origin}/api/x`);
  expect((await UNIT_DETAIL(get(), ctx({ unitId: fbUnitId }))).status).toBe(404);
  expect((await UNIT_HISTORY(get(), ctx({ unitId: fbUnitId }))).status).toBe(404);
  expect((await UNIT_DETAIL(get(), ctx({ unitId: hkUnitId }))).status).toBe(200);
  as("HK_SUPERVISOR");
  await expectDepartmentDenied(await DEACT_DECISION(json({ decision: "APPROVE" }), ctx({ requestId })));
  as("FB_SUPERVISOR");
  await expectNotDepartmentDenied(await DEACT_DECISION(json({ decision: "APPROVE" }), ctx({ requestId })));
});

const asRoles = (...roles: Actor["roles"]) => activeUser.mockResolvedValue({ ...actor, roles });

it.each([
  ["SYSTEM_ADMIN", "FB_SUPERVISOR"],
  ["MANAGEMENT", "FB_SUPERVISOR"],
] as const)("%s + FB_SUPERVISOR may view HK stock but cannot mutate it (operable departments only)", async (...roles) => {
  asRoles(...roles);
  // read: viewing roles still see every department
  expect((await UNIT_DETAIL(new Request(`${origin}/api/x`), ctx({ unitId: hkUnitId }))).status).toBe(200);
  // mutation: only FB is operable
  for (const [name, run] of Object.entries(probes(hkItemId))) {
    const response = await run();
    expect(response.status, name).toBe(403);
    expect((await response.json()).error, name).toBe("DEPARTMENT_FORBIDDEN");
  }
  for (const [name, run] of Object.entries(probes(fbItemId))) {
    await expectNotDepartmentDenied(await run());
    void name;
  }
});

it("limits open loans of a visit to the caller's department", async () => {
  const outstanding = (role: Actor["roles"][number]) => {
    as(role);
    return OUTSTANDING_STOCK(new Request(`${origin}/api/x`), ctx({ visitId })).then((response) => response.json());
  };
  expect((await outstanding("HK_STAFF")).lines).toEqual([]);
  expect((await outstanding("FB_STAFF")).lines).toHaveLength(1);
});

it("hides a return batch and its photos from another department", async () => {
  const get = () => new Request(`${origin}/api/x`);
  as("HK_STAFF");
  expect((await RETURN_BATCH(get(), ctx({ returnBatchId }))).status).toBe(404);
  expect((await RETURN_BATCH_PHOTO(get(), ctx({ returnBatchId, photoId: stockReturnPhotoId }))).status).toBe(404);
  as("FB_STAFF");
  const detail = await RETURN_BATCH(get(), ctx({ returnBatchId }));
  expect(detail.status).toBe(200);
  const body = await detail.json();
  expect(body.lines).toHaveLength(1);
  expect(body.photos).toHaveLength(1);
  // a batch that also holds another department's line shows no shared photos
  const hkLine = await db.stockBorrowingLine.create({
    data: { borrowingId: (await db.stockBorrowingLine.findUniqueOrThrow({ where: { id: borrowingLineId } })).borrowingId, itemId: hkItemId, issuedQuantity: 1, outstandingQuantity: 1 },
  });
  await db.stockReturnLine.create({
    data: { returnBatchId, stockBorrowingLineId: hkLine.id, locationId, quantity: 1, condition: "GOOD", needsCare: false },
  });
  const mixed = await (await RETURN_BATCH(get(), ctx({ returnBatchId }))).json();
  expect(mixed.lines).toHaveLength(1);
  expect(mixed.photos).toEqual([]);
  await db.stockReturnLine.deleteMany({ where: { stockBorrowingLineId: hkLine.id } });
  await db.stockBorrowingLine.delete({ where: { id: hkLine.id } });
});

it("scopes borrowing loss reports by department for reads and mutations", async () => {
  const get = () => new Request(`${origin}/api/x`);
  as("HK_SUPERVISOR");
  expect((await LOSS_DETAIL(get(), ctx({ reportId: lossReportId }))).status).toBe(404);
  const hkList = await (await LOSS_LIST(new Request(`${origin}/api/borrowing-loss-reports`))).json();
  expect(hkList.lossReports.map((report: { id: string }) => report.id)).not.toContain(lossReportId);
  await expectDepartmentDenied(await LOSS_DECISION(
    new Request(`${origin}/api/borrowing-loss-reports/${lossReportId}/decision`, {
      method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify({ decision: "APPROVE", notes: "x" }),
    }),
    ctx({ reportId: lossReportId }),
  ));
  as("FB_SUPERVISOR");
  expect((await LOSS_DETAIL(get(), ctx({ reportId: lossReportId }))).status).toBe(200);
  const fbList = await (await LOSS_LIST(new Request(`${origin}/api/borrowing-loss-reports`))).json();
  expect(fbList.lossReports.map((report: { id: string }) => report.id)).toContain(lossReportId);
});

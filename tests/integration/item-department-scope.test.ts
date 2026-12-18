import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { GET, POST } from "../../src/app/api/items/route";
import { GET as getStock } from "../../src/app/api/items/[itemId]/stock/route";
import { GET as getReactivations } from "../../src/app/api/items/[itemId]/reactivations/route";
import { GET as listDeactivations } from "../../src/app/api/item-deactivation-requests/route";
import { GET as getUnits } from "../../src/app/api/items/[itemId]/units/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";
import { getItemStockSummaries } from "../../src/server/item-stock-summary";
import { getItemUnits } from "../../src/server/item-units";
import { listItems } from "../../src/server/list-items";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));
type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;
const mockUser = vi.mocked(getActiveUser);
let actor: ActiveUser;
let userId: string | undefined;
let prefix: string;
let hkId: string;
let fbId: string;

const call = (query: string) => GET(new Request(`http://localhost:3000/api/items?${query}`));

beforeEach(async () => {
  mockUser.mockReset();
  const user = await db.user.create({
    data: { name: "Department scope test", email: randomUUID() + "@example.test" },
  });
  userId = user.id;
  actor = { id: user.id, name: user.name, isActive: true, roles: ["HK_STAFF"] };
  mockUser.mockResolvedValue(actor);
  prefix = "deptscope " + randomUUID();
  const make = (suffix: string, department: "HK" | "FB") =>
    db.item.create({
      data: {
        name: `${prefix} ${suffix}`, normalizedName: `${prefix} ${suffix}`.toLowerCase(),
        department, createdById: user.id, updatedById: user.id,
      },
    });
  hkId = (await make("hk", "HK")).id;
  fbId = (await make("fb", "FB")).id;
});

afterEach(async () => {
  if (!userId) return;
  await db.$transaction([
    db.auditEvent.deleteMany({ where: { actorId: userId } }),
    db.itemDeactivationRequest.deleteMany({ where: { requestedById: userId } }),
    db.item.deleteMany({ where: { createdById: userId } }),
    db.user.delete({ where: { id: userId } }),
  ]);
  userId = undefined;
});

afterAll(() => db.$disconnect());

it.each([true, false])("lists only the caller's departments (gallery: %s)", async includeGallery => {
  const input = { page: 1, pageSize: 20, q: prefix.toLowerCase() };
  const names = async (departments: ("HK" | "FB")[]) =>
    (await listItems(input, { includeGallery, departments })).items.map(item => item.id).sort();

  expect(await names(["HK"])).toEqual([hkId]);
  expect(await names(["FB"])).toEqual([fbId]);
  expect(await names(["HK", "FB"])).toEqual([hkId, fbId].sort());
  expect(await names([])).toEqual([]);
  expect((await listItems(input, { includeGallery, departments: ["FB"] })).pagination.total).toBe(1);
});

it("filters stock summaries and item details by department", async () => {
  expect([...(await getItemStockSummaries([hkId, fbId], ["FB"])).keys()]).toEqual([fbId]);
  expect(await getItemUnits(hkId, undefined, false, ["FB"])).toBeNull();
  expect((await getItemUnits(fbId, undefined, false, ["FB"]))?.item.id).toBe(fbId);
  expect((await getItemUnits(hkId))?.item.id).toBe(hkId);
});

it("applies the caller's departments to the items and units APIs", async () => {
  const hkList = await (await call(`q=${encodeURIComponent(prefix.toLowerCase())}`)).json();
  expect(hkList.items.map((item: { id: string }) => item.id)).toEqual([hkId]);

  mockUser.mockResolvedValue({ ...actor, roles: ["FB_STAFF"] });
  const fbList = await (await call(`q=${encodeURIComponent(prefix.toLowerCase())}`)).json();
  expect(fbList.items.map((item: { id: string }) => item.id)).toEqual([fbId]);

  const hiddenUnits = await getUnits(new Request(`http://localhost:3000/api/items/${hkId}/units`), { params: Promise.resolve({ itemId: hkId }) });
  expect(hiddenUnits.status).toBe(404);
  const ownUnits = await getUnits(new Request(`http://localhost:3000/api/items/${fbId}/units`), { params: Promise.resolve({ itemId: fbId }) });
  expect(ownUnits.status).toBe(200);
});

it.each([
  { roles: ["HK_STAFF"], department: "HK" },
  { roles: ["FB_SUPERVISOR"], department: "FB" },
] as const)("creates new item types in the creator's department: $roles", async ({ roles, department }) => {
  mockUser.mockResolvedValue({ ...actor, roles: [...roles] });
  const name = `${prefix} created ${department}`;
  const response = await POST(new Request("http://localhost/api/items", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify({ name }),
  }));
  expect(response.status).toBe(201);
  const created = await db.item.findFirstOrThrow({ where: { normalizedName: name.toLowerCase() } });
  expect(created.department).toBe(department);
});

it("scopes the borrowing-form stock summary to departments the caller operates", async () => {
  const stock = (itemId: string) =>
    getStock(new Request(`http://localhost:3000/api/items/${itemId}/stock`), { params: Promise.resolve({ itemId }) });
  expect((await stock(hkId)).status).toBe(200);
  expect((await stock(fbId)).status).toBe(404);

  mockUser.mockResolvedValue({ ...actor, roles: ["FB_STAFF"] });
  expect((await stock(hkId)).status).toBe(404);
  expect((await stock(fbId)).status).toBe(200);
});

it("hides reactivation history of another department's item", async () => {
  const history = (itemId: string) =>
    getReactivations(new Request(`http://localhost:3000/api/items/${itemId}/reactivations`), { params: Promise.resolve({ itemId }) });
  expect((await history(hkId)).status).toBe(200);
  expect((await history(fbId)).status).toBe(404);
  expect((await history("not-a-uuid")).status).toBe(400);

  mockUser.mockResolvedValue({ ...actor, roles: ["AUDIT"] });
  expect((await history(hkId)).status).toBe(200);
  expect((await history(fbId)).status).toBe(200);
});

it("lists deactivation requests only for viewable departments", async () => {
  for (const itemId of [hkId, fbId]) {
    await db.itemDeactivationRequest.create({ data: { itemId, reason: "scope test", requestedById: userId! } });
  }
  const ids = async () =>
    (await (await listDeactivations(new Request("http://localhost:3000/api/item-deactivation-requests?status=ALL&pageSize=50"))).json())
      .deactivationRequests
      .filter((row: { item: { id: string } }) => [hkId, fbId].includes(row.item.id))
      .map((row: { item: { id: string } }) => row.item.id);

  expect(await ids()).toEqual([hkId]);
  mockUser.mockResolvedValue({ ...actor, roles: ["FB_SUPERVISOR"] });
  expect(await ids()).toEqual([fbId]);
  mockUser.mockResolvedValue({ ...actor, roles: ["AUDIT"] });
  expect((await ids()).sort()).toEqual([hkId, fbId].sort());
});

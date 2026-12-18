import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

import { GET } from "../../src/app/api/items/[itemId]/stock/route";
import { db } from "../../src/server/db";
import { getActiveUser } from "../../src/server/get-active-user";

vi.mock("../../src/server/get-active-user", () => ({ getActiveUser: vi.fn() }));
type ActiveUser = NonNullable<Awaited<ReturnType<typeof getActiveUser>>>;
const mockUser = vi.mocked(getActiveUser);

let userId: string | undefined;
let actor: ActiveUser;
let itemId: string;
let locationId: string;

const call = (id: string) =>
  GET(new Request(`http://localhost:3000/api/items/${id}/stock`), { params: Promise.resolve({ itemId: id }) });

beforeEach(async () => {
  const user = await db.user.create({ data: { name: "Stock api test", email: randomUUID() + "@example.test" } });
  userId = user.id;
  actor = { id: user.id, name: user.name, isActive: true, roles: ["HK_STAFF"] };
  mockUser.mockResolvedValue(actor);
  const name = "stockapi " + randomUUID();
  itemId = (await db.item.create({ data: { name, normalizedName: name, createdById: user.id, updatedById: user.id } })).id;
  locationId = (await db.location.create({ data: { code: "SA-" + user.id, name: "Stock API" } })).id;
  await db.stockBalance.createMany({ data: [
    { itemId, locationId, status: "READY", quantity: 7 },
    { itemId, locationId, status: "IN_CARE", quantity: 2 },
  ] });
});

afterEach(async () => {
  if (!userId) return;
  await db.stockBalance.deleteMany({ where: { itemId } });
  await db.location.deleteMany({ where: { id: locationId } });
  await db.item.deleteMany({ where: { id: itemId } });
  await db.user.delete({ where: { id: userId } });
  userId = undefined;
});

afterAll(() => db.$disconnect());

it("returns the quantity summary for a department the caller can access", async () => {
  const response = await call(itemId);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ itemId, ready: 7, inCare: 2, borrowed: 0, isAuditFrozen: false });
});

it("hides items outside the caller's department and rejects invalid ids", async () => {
  mockUser.mockResolvedValue({ ...actor, roles: ["FB_STAFF"] });
  expect((await call(itemId)).status).toBe(404);
  expect((await call("not-a-uuid")).status).toBe(400);
});

it("requires permission to create borrowings", async () => {
  mockUser.mockResolvedValue({ ...actor, roles: ["AUDIT"] });
  expect((await call(itemId)).status).toBe(403);
  mockUser.mockResolvedValue(null);
  expect((await call(itemId)).status).toBe(401);
});

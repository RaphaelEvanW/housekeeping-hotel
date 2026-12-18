import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";

import { db } from "../../src/server/db";
import { withRollback } from "../helpers/transaction";

afterAll(() => db.$disconnect());

it("rejects a stock decrement that would make the balance negative", async () => {
  await withRollback(async (tx) => {
    const suffix = randomUUID();
    const actor = await tx.user.create({
      data: {
        name: "Stock balance test",
        email: `${suffix}@example.test`,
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

    await tx.stockBalance.create({
      data: {
        itemId: item.id,
        locationId: location.id,
        status: "READY",
        quantity: 3,
      },
    });

    await expect(
      tx.$executeRaw`
        UPDATE "stock_balance"
        SET "quantity" = "quantity" - 4
        WHERE "itemId" = ${item.id}
          AND "locationId" = ${location.id}
          AND "status" = 'READY'
      `,
    ).rejects.toMatchObject({
      code: "P2010",
      meta: { driverAdapterError: { cause: { code: "23514" } } },
    });
  });
});

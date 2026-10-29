import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";

import { recoverStockUnitInputSchema } from "../../src/server/recover-stock-unit-input";

function input() {
  return {
    requestId: randomUUID(),
    lossConfirmationId: randomUUID(),
    expectedUpdatedAt: "2026-10-29T08:00:00+07:00",
    occurredAt: "2026-10-29T09:00:00+07:00",
    locationId: randomUUID(),
    condition: "GOOD",
    notes: "  Barang diterima kembali di gudang.  ",
  };
}

it("normalizes timestamps and trims receipt notes", () => {
  expect(recoverStockUnitInputSchema.parse(input())).toMatchObject({
    expectedUpdatedAt: "2026-10-29T01:00:00.000Z",
    occurredAt: "2026-10-29T02:00:00.000Z",
    notes: "Barang diterima kembali di gudang.",
  });
});

it.each([
  { notes: "   " },
  { condition: "LOST" },
  { locationId: "invalid" },
  { lossConfirmationId: "invalid" },
  { occurredAt: "invalid" },
  { unexpected: true },
])("rejects invalid recovery input %j", override => {
  expect(recoverStockUnitInputSchema.safeParse({ ...input(), ...override }).success).toBe(false);
});

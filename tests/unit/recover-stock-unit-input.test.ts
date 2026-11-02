import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";

import {
  recoverMissingStockUnitInputSchema,
  recoverStockUnitInputSchema,
} from "../../src/server/recover-stock-unit-input";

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

function missingInput() {
  const { lossConfirmationId, ...receipt } = input();
  return { ...receipt, missingReportId: lossConfirmationId };
}

it("normalizes a MISSING receipt without requiring a LOST confirmation", () => {
  expect(recoverMissingStockUnitInputSchema.parse(missingInput())).toMatchObject({
    expectedUpdatedAt: "2026-10-29T01:00:00.000Z",
    occurredAt: "2026-10-29T02:00:00.000Z",
    notes: "Barang diterima kembali di gudang.",
  });
});

it.each([
  { missingReportId: undefined },
  { missingReportId: "invalid" },
  { lossConfirmationId: randomUUID() },
  { notes: "   " },
  { notes: "x".repeat(2001) },
  { condition: "MISSING" },
  { locationId: "invalid" },
  { expectedUpdatedAt: "invalid" },
  { occurredAt: "invalid" },
  { unexpected: true },
])("rejects invalid MISSING recovery input %j", override => {
  expect(
    recoverMissingStockUnitInputSchema.safeParse({
      ...missingInput(),
      ...override,
    }).success,
  ).toBe(false);
});

it("keeps the LOST and MISSING request contracts separate", () => {
  expect(recoverStockUnitInputSchema.safeParse(missingInput()).success).toBe(false);
  expect(recoverMissingStockUnitInputSchema.safeParse(input()).success).toBe(false);
});

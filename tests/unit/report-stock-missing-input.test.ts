import { describe, expect, it } from "vitest";

import { reportStockMissingInputSchema } from "../../src/server/report-stock-missing-input";

describe("report stock missing input", () => {
  it("normalizes notes and the expected unit version", () => {
    const expectedUpdatedAt = "2026-10-29T05:00:00.000Z";
    expect(reportStockMissingInputSchema.parse({
      requestId: "53d35a78-a499-42b3-b559-4868306e8e53",
      unitId: "fb313a08-1fb6-4810-ab2b-0c05e971a255",
      expectedUpdatedAt,
      notes: "  Unit tidak ditemukan  ",
    })).toMatchObject({
      expectedUpdatedAt,
      notes: "Unit tidak ditemukan",
    });
  });

  it.each([
    { notes: "   " },
    { notes: "x".repeat(2001) },
    { requestId: "invalid" },
    { expectedUpdatedAt: "2026-10-29" },
    { unexpected: true },
  ])("rejects invalid reports %#", overrides => {
    expect(reportStockMissingInputSchema.safeParse({
      requestId: "53d35a78-a499-42b3-b559-4868306e8e53",
      unitId: "fb313a08-1fb6-4810-ab2b-0c05e971a255",
      expectedUpdatedAt: "2026-10-29T05:00:00.000Z",
      notes: "Unit tidak ditemukan",
      ...overrides,
    }).success).toBe(false);
  });
});

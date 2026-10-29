import { describe, expect, it } from "vitest";

import {
  globalHistoryInputSchema,
  historyDateBounds,
} from "../../src/server/global-history-input";

describe("global history input", () => {
  it("uses all activity, ten rows, and the first page by default", () => {
    expect(globalHistoryInputSchema.parse({})).toMatchObject({
      activity: "ALL",
      from: "",
      page: 1,
      pageSize: 10,
      q: "",
      to: "",
    });
  });

  it("normalizes search and accepts the supported activity groups", () => {
    expect(globalHistoryInputSchema.parse({
      activity: "RETURN",
      from: "2026-10-28",
      page: "2",
      q: "  Unit   Seri  ",
      to: "2026-10-29",
    })).toMatchObject({ activity: "RETURN", from: "2026-10-28", page: 2, q: "unit seri", to: "2026-10-29" });
    expect(["ALL", "BORROWING", "RETURN", "LOSS", "MAINTENANCE", "INVENTORY"].every(
      activity => globalHistoryInputSchema.safeParse({ activity }).success,
    )).toBe(true);
  });

  it.each([
    { page: "0" },
    { page: "1.5" },
    { page: "1001" },
    { pageSize: "50" },
    { activity: "UNKNOWN" },
    { q: "x".repeat(101) },
    { from: "2026-02-30" },
    { from: "2026/10/29" },
    { from: "2026-10-30", to: "2026-10-29" },
    { unexpected: "value" },
  ])("rejects invalid query %#", query => {
    expect(globalHistoryInputSchema.safeParse(query).success).toBe(false);
  });

  it("converts Jakarta date filters to an inclusive start and exclusive end", () => {
    expect(historyDateBounds("2026-10-29", "2026-10-29")).toEqual({
      from: new Date("2026-10-28T17:00:00.000Z"),
      toExclusive: new Date("2026-10-29T17:00:00.000Z"),
    });
  });

  it("supports one-sided date filters and leap days", () => {
    expect(historyDateBounds("2028-02-29", "")).toEqual({
      from: new Date("2028-02-28T17:00:00.000Z"),
      toExclusive: undefined,
    });
    expect(historyDateBounds("", "2026-10-29")).toEqual({
      from: undefined,
      toExclusive: new Date("2026-10-29T17:00:00.000Z"),
    });
  });
});

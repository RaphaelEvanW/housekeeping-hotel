import { describe, expect, it } from "vitest";

import {
  buildLegacyStockPlan,
  checkPlanConsistency,
  classifyUnit,
  type LegacyUnit,
} from "../../scripts/legacy-stock-backfill-plan";

const main = { HK: "loc-hk", FB: "loc-fb" };
const base: LegacyUnit = {
  id: "u1", itemId: "i1", department: "HK", locationId: "loc-x", locationCode: "HK_MAIN_STORAGE",
  lifecycle: "ACTIVE", custody: "HOUSEKEEPING", condition: "GOOD", readiness: "CLEAR",
  lossState: "NONE", createdById: "user", outstanding: false,
};
const unit = (patch: Partial<LegacyUnit>, id = "u1"): LegacyUnit => ({ ...base, ...patch, id });

describe("classifyUnit", () => {
  it.each([
    [{ outstanding: true, lossState: "LOST" }, { kind: "BORROWED" }],
    [{ lifecycle: "RETIRED" }, { kind: "BALANCE", status: "RETIRED" }],
    [{ lossState: "LOST" }, { kind: "BALANCE", status: "LOST" }],
    [{ lossState: "MISSING" }, { kind: "BALANCE", status: "MISSING" }],
    [{ readiness: "PENDING_VERIFICATION" }, { kind: "BALANCE", status: "PENDING_VERIFICATION" }],
    [{ readiness: "ON_HOLD" }, { kind: "BALANCE", status: "IN_CARE" }],
    [{ readiness: "PENDING_INSPECTION" }, { kind: "BALANCE", status: "IN_CARE" }],
    [{ custody: "ENGINEERING" }, { kind: "BALANCE", status: "IN_CARE" }],
    [{ custody: "EXTERNAL_VENDOR" }, { kind: "BALANCE", status: "IN_CARE" }],
    [{ condition: "DAMAGED" }, { kind: "BALANCE", status: "IN_CARE" }],
    [{}, { kind: "BALANCE", status: "READY" }],
  ] as const)("%j -> %j", (patch, expected) => {
    expect(classifyUnit(unit(patch))).toEqual(expected);
  });

  it("flags custody GUEST without an open borrowing line", () => {
    expect(classifyUnit(unit({ custody: "GUEST" })).kind).toBe("ANOMALY");
  });
});

describe("buildLegacyStockPlan", () => {
  it("groups by item, location and status and keeps borrowed units out of balances", () => {
    const units = [
      unit({}, "a"), unit({}, "b"), unit({ condition: "DAMAGED" }, "c"),
      unit({ outstanding: true, custody: "GUEST", locationId: null, locationCode: null }, "d"),
    ];
    const lines = [{ borrowingId: "b1", itemId: "i1", quantity: 1 }];
    const plan = buildLegacyStockPlan(units, lines, main);
    expect(plan.balances).toEqual([
      expect.objectContaining({ status: "READY", quantity: 2, locationId: "loc-x" }),
      expect.objectContaining({ status: "IN_CARE", quantity: 1 }),
    ]);
    expect(plan.careEntries).toHaveLength(1);
    expect(plan.borrowedQuantity).toBe(1);
    expect(checkPlanConsistency(plan, { unitCount: 4, outstandingLines: 1 }).ok).toBe(true);
  });

  it("falls back to the department main storage when the location is missing or WITH_GUEST", () => {
    const plan = buildLegacyStockPlan(
      [unit({ locationId: null, locationCode: null }, "a"), unit({ locationId: "g", locationCode: "WITH_GUEST", department: "FB" }, "b")],
      [], main,
    );
    expect(plan.locationFallbacks).toBe(2);
    expect(plan.balances.map((b) => b.locationId).sort()).toEqual(["loc-fb", "loc-hk"]);
  });

  it("reports mismatches instead of passing silently", () => {
    const plan = buildLegacyStockPlan([unit({ custody: "GUEST" }, "a")], [], main);
    const report = checkPlanConsistency(plan, { unitCount: 1, outstandingLines: 0 });
    expect(report.ok).toBe(false);
    expect(report.messages.join(" ")).toContain("tidak bisa diklasifikasikan");
    expect(checkPlanConsistency(buildLegacyStockPlan([unit({})], [], main), { unitCount: 1, outstandingLines: 2 }).ok).toBe(false);
  });
});

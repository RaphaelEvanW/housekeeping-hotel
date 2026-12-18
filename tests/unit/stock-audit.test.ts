import { describe, expect, it } from "vitest";
import { getAccessibleDepartments, hasPermission } from "@/lib/permissions";
import { getNavigationItems } from "@/lib/navigation";
import { computeAuditCounts } from "@/server/stock-audit";

describe("Stock Audit roles, permissions, and counts", () => {
  it("grants audit:manage exclusively to AUDIT and audit:view to AUDIT and MANAGEMENT", () => {
    expect(hasPermission(["AUDIT"], "audit:view")).toBe(true);
    expect(hasPermission(["AUDIT"], "audit:manage")).toBe(true);
    expect(hasPermission(["MANAGEMENT"], "audit:view")).toBe(true);
    expect(hasPermission(["MANAGEMENT"], "audit:manage")).toBe(false);
    expect(hasPermission(["HK_STAFF"], "audit:view")).toBe(false);
    expect(hasPermission(["SYSTEM_ADMIN"], "audit:manage")).toBe(false);
  });

  it("isolates HK and FB departments while allowing AUDIT and MANAGEMENT to see both", () => {
    expect(getAccessibleDepartments(["HK_STAFF"])).toEqual(["HK"]);
    expect(getAccessibleDepartments(["FB_SUPERVISOR"])).toEqual(["FB"]);
    expect(getAccessibleDepartments(["AUDIT"])).toEqual(["HK", "FB"]);
    expect(getAccessibleDepartments(["MANAGEMENT"])).toEqual(["HK", "FB"]);
  });

  it("exposes Audit Stok menu in navigation for AUDIT role", () => {
    const nav = getNavigationItems(["AUDIT"]);
    expect(nav.some((n) => n.href === "/audit" && n.available)).toBe(true);
  });

  it("computes audit summary counts accurately", () => {
    const counts = computeAuditCounts([
      {
        isInScope: true,
        warehouseStatus: "TERVERIFIKASI",
        warehouseDifference: -2,
        warehouseReason: null,
        checks: [
          { verificationStatus: "TERVERIFIKASI", needsFollowUp: false, reason: null },
          { verificationStatus: "BELUM_DAPAT_DIVERIFIKASI", needsFollowUp: true, reason: "" },
        ],
      },
      {
        isInScope: true,
        warehouseStatus: "BELUM_DIPERIKSA",
        warehouseDifference: null,
        warehouseReason: null,
        checks: [
          { verificationStatus: "BELUM_DIPERIKSA", needsFollowUp: false, reason: null },
        ],
      },
      {
        isInScope: false,
        warehouseStatus: "BELUM_DIPERIKSA",
        warehouseDifference: null,
        warehouseReason: null,
        checks: [],
      },
    ]);

    expect(counts).toEqual({
      scopeItemCount: 2,
      warehousePendingCount: 1,
      checkPendingCount: 1,
      followUpCount: 1,
      differenceItemCount: 1,
      missingReasonCount: 2,
    });
  });
});

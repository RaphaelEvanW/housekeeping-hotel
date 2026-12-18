import { describe, expect, it } from "vitest";

import { getNavigationItems } from "../../src/lib/navigation";
import {
  getAccessibleDepartments,
  getDefaultDepartment,
  getOperableDepartments,
  getViewableDepartments,
  permissionRoles,
  type Permission,
} from "../../src/lib/permissions";

const mutations = (Object.keys(permissionRoles) as Permission[]).filter(
  (permission) => !/:view$/u.test(permission) && !permission.startsWith("administration:") && !permission.startsWith("audit:"),
);
const can = (role: string, permission: Permission) =>
  (permissionRoles[permission] as readonly string[]).includes(role);

describe("roles added with the quantity-stock model", () => {
  it.each(["FB_STAFF", "FB_SUPERVISOR"] as const)("%s mirrors the HK role on operational work", (role) => {
    const hk = role === "FB_STAFF" ? "HK_STAFF" : "HK_SUPERVISOR";
    for (const permission of mutations) {
      expect(can(role, permission), permission).toBe(can(hk, permission));
    }
  });

  it.each(["AUDIT", "FRONT_OFFICE", "DUTY_MANAGER"] as const)("%s can read operational pages but run no stock mutation", (role) => {
    for (const permission of mutations) expect(can(role, permission), permission).toBe(false);
    for (const permission of ["dashboard:view", "inventory:view", "guests:view", "maintenance:view", "history:view"] as const) {
      expect(can(role, permission), permission).toBe(true);
    }
  });

  it("limits Stock Audit management to the AUDIT role and read access to AUDIT and MANAGEMENT", () => {
    expect(permissionRoles["audit:manage"]).toEqual(["AUDIT"]);
    expect([...permissionRoles["audit:view"]].sort()).toEqual(["AUDIT", "MANAGEMENT"]);
  });

  it("keeps verification and release decisions with supervisors", () => {
    for (const permission of ["inspection:verify", "loss:decide", "inventory:item:reactivate"] as const) {
      expect([...permissionRoles[permission]].sort(), permission).toEqual(["FB_SUPERVISOR", "HK_SUPERVISOR"]);
    }
    expect(can("FB_STAFF", "inspection:verify")).toBe(false);
    expect(can("HK_STAFF", "inspection:verify")).toBe(false);
  });
});

describe("department scope", () => {
  it.each([
    [["HK_STAFF"], ["HK"]],
    [["HK_SUPERVISOR"], ["HK"]],
    [["FB_STAFF"], ["FB"]],
    [["FB_SUPERVISOR"], ["FB"]],
    [["HK_STAFF", "FB_STAFF"], ["HK", "FB"]],
    [["AUDIT"], ["HK", "FB"]],
    [["FRONT_OFFICE"], ["HK", "FB"]],
    [["DUTY_MANAGER"], ["HK", "FB"]],
    [["MANAGEMENT"], ["HK", "FB"]],
  ] as const)("%j sees %j", (roles, expected) => {
    expect([...getAccessibleDepartments(roles)].sort()).toEqual([...expected].sort());
  });

  it.each([
    [["HK_STAFF"], ["HK"], ["HK"]],
    [["FB_SUPERVISOR"], ["FB"], ["FB"]],
    [["HK_STAFF", "FB_STAFF"], ["HK", "FB"], ["HK", "FB"]],
    [["SYSTEM_ADMIN"], [], ["HK", "FB"]],
    [["SYSTEM_ADMIN", "FB_STAFF"], ["FB"], ["HK", "FB"]],
    [["AUDIT"], [], ["HK", "FB"]],
    [["FRONT_OFFICE"], [], ["HK", "FB"]],
    [["DUTY_MANAGER"], [], ["HK", "FB"]],
    [["MANAGEMENT"], [], ["HK", "FB"]],
  ] as const)("%j operates %j but views %j", (roles, operable, viewable) => {
    expect([...getOperableDepartments(roles)].sort()).toEqual([...operable].sort());
    expect([...getViewableDepartments(roles)].sort()).toEqual([...viewable].sort());
  });

  it("defaults new items to the actor's department", () => {
    expect(getDefaultDepartment(["FB_STAFF"])).toBe("FB");
    expect(getDefaultDepartment(["HK_STAFF"])).toBe("HK");
    expect(getDefaultDepartment(["MANAGEMENT"])).toBe("HK");
  });
});

describe("navigation per role", () => {
  const hrefs = (role: Parameters<typeof getNavigationItems>[0][number]) =>
    getNavigationItems([role]).filter((item) => item.available).map((item) => item.href);

  it.each(["FB_STAFF", "FB_SUPERVISOR"] as const)("%s sees the operational menu without audit or administration", (role) => {
    expect(hrefs(role)).toEqual(["/dashboard", "/inventory", "/guests", "/maintenance", "/loss", "/history"]);
  });
  it("shows Audit Stok to AUDIT and MANAGEMENT only", () => {
    expect(hrefs("AUDIT")).toContain("/audit");
    expect(hrefs("MANAGEMENT")).toContain("/audit");
    for (const role of ["HK_STAFF", "FB_STAFF", "FRONT_OFFICE", "DUTY_MANAGER", "SYSTEM_ADMIN"] as const) {
      expect(hrefs(role), role).not.toContain("/audit");
    }
  });
  it("shows the loss menu to every read-only operational viewer (loss:view follows operationalViewerRoles)", () => {
    for (const role of ["AUDIT", "FRONT_OFFICE", "DUTY_MANAGER", "MANAGEMENT"] as const) expect(hrefs(role), role).toContain("/loss");
  });
  it("gives SYSTEM_ADMIN only administration", () => {
    expect(hrefs("SYSTEM_ADMIN")).toEqual(["/administration"]);
  });
});

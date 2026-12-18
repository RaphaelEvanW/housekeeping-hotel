import { expect, it } from "vitest";
import { getNavigationItems } from "../../src/lib/navigation";
import { workspaceBreadcrumbs } from "../../src/lib/workspace-breadcrumbs";
it("keeps borrowing/return in guest detail and exposes maintenance to operational readers", () => {
  for (const role of ["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const) {
    const navigation = getNavigationItems([role]);
    expect(navigation).toContainEqual(expect.objectContaining({ href: "/maintenance", available: true }));
    const hrefs = navigation.map(item => item.href);
    expect(hrefs).not.toContain("/borrowings");
    expect(hrefs).not.toContain("/returns");
  }
  expect(getNavigationItems(["SYSTEM_ADMIN"]).some(item => item.href === "/maintenance")).toBe(false);
});
it("distinguishes creation/detail breadcrumb labels", () => {
  expect(workspaceBreadcrumbs("/maintenance/new").at(-1)?.label).toBe("Mulai maintenance unit");
  expect(workspaceBreadcrumbs("/maintenance/example").at(-1)?.label).toBe("Detail maintenance");
  expect(workspaceBreadcrumbs("/maintenance-other")).toEqual([]);
});

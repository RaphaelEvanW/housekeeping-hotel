import { expect, it } from "vitest";
import { getNavigationItems } from "../../src/lib/navigation";
import { workspaceBreadcrumbs } from "../../src/lib/workspace-breadcrumbs";

it("exposes the implemented loss route to operational readers", () => {
  for (const role of ["HK_STAFF", "HK_SUPERVISOR", "MANAGEMENT"] as const) {
    expect(getNavigationItems([role])).toContainEqual(expect.objectContaining({ href: "/loss", available: true }));
  }
  expect(getNavigationItems(["SYSTEM_ADMIN"]).some(item => item.href === "/loss")).toBe(false);
});
it("builds loss breadcrumbs without treating unrelated prefixes as the route", () => {
  expect(workspaceBreadcrumbs("/loss/example")).toEqual([
    { href: "/loss", label: "Kehilangan" },
    { href: "/loss/example", label: "Detail kehilangan" },
  ]);
  expect(workspaceBreadcrumbs("/loss-other")).toEqual([]);
});

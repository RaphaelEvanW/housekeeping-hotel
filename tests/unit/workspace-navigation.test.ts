import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WorkspaceNavigation } from "../../src/app/(workspace)/workspace-navigation";

const { link } = vi.hoisted(() => ({
  link: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/inventory" }));
vi.mock("next/link", () => ({
  default: (props: { href: string; children: ReactNode }) => {
    link(props);
    return createElement("a", { href: props.href }, props.children);
  },
  useLinkStatus: () => ({ pending: false }),
}));

it("uses Next.js default prefetching for all workspace navigation links", () => {
  link.mockClear();
  const items = [
    { href: "/dashboard", label: "Dashboard", available: true },
    { href: "/maintenance", label: "Engineering", available: true },
    { href: "/loss", label: "Kehilangan", available: true },
    { href: "/audit", label: "Audit Stok", available: true },
  ] as Parameters<typeof WorkspaceNavigation>[0]["items"];
  renderToStaticMarkup(createElement(WorkspaceNavigation, { items }));

  const props = Object.fromEntries(link.mock.calls.map(([value]) => [value.href, value]));
  for (const href of ["/dashboard", "/maintenance", "/loss", "/audit"]) {
    expect(props[href].prefetch).toBeUndefined();
  }
});

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WorkspaceNavigation } from "../../src/app/(workspace)/workspace-navigation";

const { link, supportsHover } = vi.hoisted(() => ({
  link: vi.fn(),
  supportsHover: vi.fn(),
}));

vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useSyncExternalStore: supportsHover,
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/inventory" }));
vi.mock("next/link", () => ({
  default: (props: { href: string; children: ReactNode }) => {
    link(props);
    return createElement("a", { href: props.href }, props.children);
  },
  useLinkStatus: () => ({ pending: false }),
}));

it.each([true, false])("only defers secondary links when desktop hover is available (%s)", (hover) => {
  supportsHover.mockReturnValue(hover);
  link.mockClear();
  const items = [
    { href: "/dashboard", label: "Dashboard", available: true },
    { href: "/maintenance", label: "Engineering", available: true },
    { href: "/loss", label: "Kehilangan", available: true },
  ] as Parameters<typeof WorkspaceNavigation>[0]["items"];
  renderToStaticMarkup(createElement(WorkspaceNavigation, { items }));

  const props = Object.fromEntries(link.mock.calls.map(([value]) => [value.href, value]));
  expect(props["/dashboard"].prefetch).toBeUndefined();
  for (const href of ["/maintenance", "/loss"]) {
    expect(props[href].prefetch).toBe(hover ? false : undefined);
    expect(typeof props[href].onFocus).toBe(hover ? "function" : "undefined");
    expect(typeof props[href].onMouseEnter).toBe(hover ? "function" : "undefined");
  }
});

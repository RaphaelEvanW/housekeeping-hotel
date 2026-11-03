import { createElement, Suspense } from "react";
import { expect, it, vi } from "vitest";
import InventoryLayout from "../../src/app/(workspace)/inventory/layout";
import GuestsLayout from "../../src/app/(workspace)/guests/layout";

const { headers } = vi.hoisted(() => ({ headers: vi.fn() }));
vi.mock("next/headers", () => ({ headers }));

it.each([InventoryLayout, GuestsLayout])("$name keeps the skeleton for documents and skips it for sidebar requests", async (Layout) => {
  const children = createElement("main");
  headers.mockResolvedValueOnce(new Headers({ "sec-fetch-mode": "navigate" }));
  expect(await Layout({ children })).toMatchObject({ type: Suspense });

  headers.mockResolvedValueOnce(new Headers({ "sec-fetch-mode": "cors" }));
  expect(await Layout({ children })).toBe(children);
});

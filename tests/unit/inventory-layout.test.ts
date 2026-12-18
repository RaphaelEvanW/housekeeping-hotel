import { createElement } from "react";
import { expect, it } from "vitest";
import InventoryLayout from "../../src/app/(workspace)/inventory/layout";
import GuestsLayout from "../../src/app/(workspace)/guests/layout";

it.each([InventoryLayout, GuestsLayout])("$name renders children statically without reading request headers", Layout => {
  const children = createElement("main");
  expect(Layout({ children })).toBe(children);
});

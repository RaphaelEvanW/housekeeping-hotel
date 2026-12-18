import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  LIVE_SEARCH_DELAY_MS,
  buildLiveFilterQuery,
  createLiveSearchTimer,
  liveFilterNavigationMode,
} from "../../src/lib/live-filter-query";

const form = (fields: Record<string, string>) => Object.entries(fields) as [string, unknown][];

it("keeps typed text, trims it and drops empty values", () => {
  expect(buildLiveFilterQuery(form({ q: "  setrika ", from: "" })).toString()).toBe("q=setrika");
});

it("leaves page defaults out of the URL so they never count as an active filter", () => {
  const query = buildLiveFilterQuery(form({ q: "", status: "ALL" }), {}, { status: "ALL" });
  expect(query.toString()).toBe("");
  expect(liveFilterNavigationMode(query, "discrete")).toBe("replace");
});

it("never copies page and so always restarts from page 1", () => {
  expect(buildLiveFilterQuery(form({ q: "a", page: "4" })).toString()).toBe("q=a");
  expect(buildLiveFilterQuery(form({ q: "a" }), { page: "3" }).has("page")).toBe(false);
});

it("lets overrides win over form fields and remove a field when they equal the default", () => {
  const defaults = { status: "ALL" };
  expect(buildLiveFilterQuery(form({ q: "a", status: "ALL" }), { status: "LOST" }, defaults).toString()).toBe("q=a&status=LOST");
  expect(buildLiveFilterQuery(form({ q: "a", status: "LOST" }), { status: "ALL" }, defaults).toString()).toBe("q=a");
  expect(buildLiveFilterQuery(form({ q: "a" }), { itemId: "item-1" }).toString()).toBe("q=a&itemId=item-1");
});

it("ignores file inputs", () => {
  expect(buildLiveFilterQuery([["q", new Blob(["x"])], ["s", "1"]]).toString()).toBe("s=1");
});

it("replaces history while typing and for a single filter, pushes only for 2+ filters", () => {
  const one = new URLSearchParams("q=a");
  const two = new URLSearchParams("q=a&status=LOST");
  expect(liveFilterNavigationMode(one, "discrete")).toBe("replace");
  expect(liveFilterNavigationMode(two, "typing")).toBe("replace");
  expect(liveFilterNavigationMode(two, "discrete")).toBe("push");
  expect(liveFilterNavigationMode(new URLSearchParams(), "discrete")).toBe("replace");
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("applies typed text only after 200ms of silence", () => {
  const run = vi.fn();
  const timer = createLiveSearchTimer();
  timer.schedule(run);
  vi.advanceTimersByTime(LIVE_SEARCH_DELAY_MS - 1);
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(1);
  expect(LIVE_SEARCH_DELAY_MS).toBe(200);
});

it("restarts the delay on every keystroke and applies once", () => {
  const run = vi.fn();
  const timer = createLiveSearchTimer();
  timer.schedule(run);
  vi.advanceTimersByTime(150);
  timer.schedule(run);
  vi.advanceTimersByTime(150);
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(50);
  expect(run).toHaveBeenCalledTimes(1);
});

it("cancel drops the pending call, as Enter, clear and unmount do", () => {
  const run = vi.fn();
  const timer = createLiveSearchTimer();
  timer.schedule(run);
  timer.cancel();
  vi.advanceTimersByTime(1000);
  expect(run).not.toHaveBeenCalled();
});

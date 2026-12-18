/** Delay before typed search text is applied. Enter applies immediately. */
export const LIVE_SEARCH_DELAY_MS = 200;

export type LiveFilterMode = "typing" | "discrete";

const isActive = (value: string, key: string, defaults: Record<string, string>) =>
  value.trim() !== "" && value.trim() !== (defaults[key] ?? "");

/**
 * Query for the filters currently in effect: empty values and values equal to the page default
 * are left out, `overrides` replace the matching form fields, and `page` is always dropped so any
 * filter change starts again from page 1.
 */
export function buildLiveFilterQuery(
  entries: Iterable<[string, unknown]>,
  overrides: Record<string, string> = {},
  defaults: Record<string, string> = {},
) {
  const next = new URLSearchParams();
  for (const [key, raw] of entries) {
    if (typeof raw !== "string") continue;
    const value = key in overrides ? overrides[key] : raw;
    if (isActive(value, key, defaults)) next.set(key, value.trim());
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (isActive(value, key, defaults)) next.set(key, value.trim());
    else next.delete(key);
  }
  next.delete("page");
  return next;
}

/** Typing replaces the history entry; a discrete change adds one only when 2+ filters are in effect. */
export function liveFilterNavigationMode(next: URLSearchParams, mode: LiveFilterMode): "push" | "replace" {
  return mode === "discrete" && next.size >= 2 ? "push" : "replace";
}

/** Restarting schedule: a new call cancels the pending one; `cancel` drops it (Enter, clear, unmount). */
export function createLiveSearchTimer(delay = LIVE_SEARCH_DELAY_MS) {
  let handle: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (handle) clearTimeout(handle);
    handle = null;
  };
  return {
    schedule(run: () => void) {
      cancel();
      handle = setTimeout(() => {
        handle = null;
        run();
      }, delay);
    },
    cancel,
  };
}

import { createSignal } from "solid-js";

/** Dopesheet rows pinned to the top (group keys such as "bone:<id>"), kept per browser. */
const PIN_KEY = "openbone.pinnedRows.v1";
function loadPins(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PIN_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
const [pinnedGroups, setPinnedGroupsRaw] = createSignal<string[]>(loadPins());
export { pinnedGroups };
/** Pin or unpin a dopesheet row group: pinned groups come first, in the order they were pinned. */
export function togglePinned(key: string) {
  const cur = pinnedGroups();
  const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
  setPinnedGroupsRaw(next);
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify(next.slice(-500)));
  } catch {
    /* storage unavailable: pins last for this session */
  }
}
/** Groups in dopesheet order: pinned ones first (in pin order), then the rest as the animation lists them. */
export function orderGroups<G extends { key: string }>(groups: G[], pins: readonly string[]): G[] {
  const pinned = pins.map((k) => groups.find((g) => g.key === k)).filter((g): g is G => !!g);
  return [...pinned, ...groups.filter((g) => !pins.includes(g.key))];
}

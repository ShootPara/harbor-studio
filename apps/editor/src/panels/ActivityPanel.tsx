import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { type ActivitySource, activityEntries, clearActivity, markActivitySeen } from "../activity.ts";

const SOURCE_LABEL: Record<ActivitySource, string> = { you: "You", mcp: "MCP", system: "Editor" };

const clock = (t: number) => {
  const d = new Date(t);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};

/** Bottom-dock panel: every edit (yours or an agent's over MCP), MCP connection changes and errors, newest last. */
export function ActivityPanel() {
  const [filter, setFilter] = createSignal<"all" | ActivitySource | "errors">("all");
  const shown = createMemo(() => {
    const f = filter();
    const list = activityEntries();
    if (f === "all") return list;
    if (f === "errors") return list.filter((e) => e.level === "error");
    return list.filter((e) => e.source === f);
  });
  let box!: HTMLDivElement;
  let pinned = true; // follow new entries unless the user scrolled up to read
  onMount(() => markActivitySeen());
  onCleanup(() => markActivitySeen());
  createEffect(
    on(shown, () => {
      markActivitySeen();
      if (pinned) queueMicrotask(() => box && (box.scrollTop = box.scrollHeight));
    }),
  );
  return (
    <div class="activity-panel">
      <div class="activity-head">
        <span>Rig history</span>
        <span class="spacer" />
        <div class="seg" role="tablist" aria-label="Show">
          <For each={[["all", "All"], ["you", "You"], ["errors", "Errors"]] as const}>
            {([id, label]) => (
              <button role="tab" aria-selected={filter() === id} classList={{ active: filter() === id }} onClick={() => setFilter(id)}>
                {label}
              </button>
            )}
          </For>
        </div>
        <button class="link" disabled={!activityEntries().length} onClick={clearActivity}>
          Clear
        </button>
      </div>
      <div
        class="activity-list selectable"
        ref={box}
        aria-live="polite"
        onScroll={() => (pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 24)}
      >
        <For
          each={shown()}
          fallback={
            <div class="muted small activity-empty">
              Your edits and rig errors appear here.
            </div>
          }
        >
          {(e) => (
            <div class={`activity-row src-${e.source}`} classList={{ error: e.level === "error" }}>
              <time class="muted">{clock(e.time)}</time>
              <span class="activity-src">{SOURCE_LABEL[e.source]}</span>
              <span class="activity-text">
                {e.text}
                <Show when={e.count > 1}>
                  <span class="muted"> ×{e.count}</span>
                </Show>
              </span>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

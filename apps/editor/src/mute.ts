import { createSignal } from "solid-js";
import type { AnimationData, Timeline } from "@openbone/core";
import { timelineKey } from "./panels/GraphView.tsx";

/**
 * Muted timelines (editor only): a muted timeline is skipped when the editor previews its animation, so you can see the
 * motion without it while you work. Nothing is saved in the document, and Play, the preview window and exports always
 * use every timeline. Keyed by animation id, then timeline key.
 */
const [muted, setMuted] = createSignal<Record<string, Set<string>>>({});

export const isMuted = (animId: string, tl: Timeline) => !!muted()[animId]?.has(timelineKey(tl));

/** Mute or unmute some timelines of an animation (one row, or every row of a group). */
export function setTimelinesMuted(animId: string, tls: Timeline[], on: boolean) {
  setMuted((m) => {
    const set = new Set(m[animId]);
    for (const tl of tls) on ? set.add(timelineKey(tl)) : set.delete(timelineKey(tl));
    const out = { ...m };
    if (set.size) out[animId] = set;
    else delete out[animId];
    return out;
  });
}

export const toggleMuted = (animId: string, tl: Timeline) => setTimelinesMuted(animId, [tl], !isMuted(animId, tl));

/** How many timelines of the animation are muted. */
export const mutedCount = (animId: string) => muted()[animId]?.size ?? 0;
export const unmuteAll = (animId: string) => setMuted(({ [animId]: _, ...rest }) => rest);

// One filtered copy per animation object and mute state, so the viewport doesn't allocate every frame.
const cache = new WeakMap<AnimationData, { set: Set<string> | undefined; anim: AnimationData }>();

/** The animation the editor viewport should play: the same object when nothing is muted, else a copy without them. */
export function previewAnimation(anim: AnimationData): AnimationData {
  const set = muted()[anim.id];
  if (!set?.size) return anim;
  const hit = cache.get(anim);
  if (hit && hit.set === set) return hit.anim;
  const out = { ...anim, timelines: anim.timelines.filter((tl) => !set.has(timelineKey(tl))) };
  cache.set(anim, { set, anim: out });
  return out;
}

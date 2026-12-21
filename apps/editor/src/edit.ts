import { BONE_PROPERTIES, type BoneProperty, type Curve, EASINGS, type Key, getAttachment } from "@openbone/core";
import { sampleStep } from "@openbone/runtime";
import { createSignal } from "solid-js";
import { showPanel } from "./layout.ts";
import { activeSkin, animationId, apply, autoKey, mode, ownerSkinArg, setAnimationId, setMode, setPlaying, store, time, toast, transaction } from "./state.ts";

/** Make sure an animation is selected in animate mode (creates one if the doc has none). */
export function ensureAnimation(): string | null {
  const id = animationId();
  if (id && store.doc.animations.some((a) => a.id === id)) return id;
  const first = store.doc.animations[0];
  if (first) {
    setAnimationId(first.id);
    return first.id;
  }
  const res = apply("createAnimation", { name: "animation" }) as { id: string } | undefined;
  if (res) setAnimationId(res.id);
  return res?.id ?? null;
}

/**
 * Switch to Animate mode with an animation to work on: the selected one, else the first, else a new one (so the
 * timeline is never an empty panel there). Returns false if no animation could be made.
 */
export function enterAnimate(): boolean {
  const made = store.doc.animations.length === 0;
  if (!ensureAnimation()) return false;
  if (mode() !== "animate") setMode("animate");
  setPlaying(false);
  if (made) {
    showPanel("timeline");
    toast('New animation "animation": move or rotate a bone to set a key', "info");
  }
  return true;
}

// ---- last-used curve: new keys take the curve picked last (remembered between sessions) ----
const CURVE_KEY = "openbone.lastCurve";
const loadCurve = (): Curve => {
  try {
    const v = JSON.parse(localStorage.getItem(CURVE_KEY) ?? "null");
    if (v === "linear" || v === "stepped" || (Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number"))) return v as Curve;
  } catch {
    // no storage (private window) or a bad value: linear
  }
  return "linear";
};
const [lastCurve, setLastCurveSignal] = createSignal<Curve>(loadCurve());
export { lastCurve };
/** Remember a curve (or an EASINGS name) for the next new keys. */
export function setLastCurve(c: Curve | string) {
  const curve: Curve = typeof c === "string" && c in EASINGS ? EASINGS[c] : (c as Curve);
  setLastCurveSignal(curve);
  try {
    localStorage.setItem(CURVE_KEY, JSON.stringify(curve));
  } catch {
    // not persisted
  }
}

type KeyArgs = { animation: string; target?: unknown; id?: unknown; property?: unknown; attachment?: unknown; keys: { time: number; curve?: unknown; [k: string]: unknown }[]; [k: string]: unknown };

/**
 * Fill in the curve of keys that don't name one: a key replacing one at the same time keeps that key's curve, a new
 * key takes the last-used curve. Keys that name a curve (stepped attachment keys) are left alone.
 */
export function withCurves<T extends KeyArgs>(args: T): T {
  if (args.keys.every((k) => k.curve !== undefined)) return args;
  const tl = store.doc.animations
    .find((a) => a.id === args.animation || a.name === args.animation)
    ?.timelines.find((t) => t.target === args.target && t.id === args.id && t.property === args.property && ("attachment" in t ? t.attachment : undefined) === args.attachment);
  // Inherit modes are always stepped (the op forces it).
  const fallback = lastCurve();
  return {
    ...args,
    keys: args.keys.map((k) => {
      if (k.curve !== undefined) return k;
      const old = tl?.keys.find((o) => Math.abs(o.time - k.time) < 1e-6);
      return { ...k, curve: old ? old.curve : fallback };
    }),
  };
}

/**
 * Set keys like the `setKeys` op, and when a key lands past an animation's fixed length, extend the length to it
 * (recording past the end grows the animation, as in Spine). One undo step.
 */
export function setKeysExtending(args: { animation: string; keys: { time: number; [k: string]: unknown }[]; [k: string]: unknown }) {
  transaction("key", () => {
    store.apply("setKeys", withCurves(args));
    const a = store.doc.animations.find((x) => x.id === args.animation);
    const last = Math.max(...args.keys.map((k) => k.time));
    if (a && a.duration > 0 && last > a.duration + 1e-6) store.apply("updateAnimation", { animation: a.id, duration: last });
  });
}

/** Write bone values: setup pose in Setup mode, keyframes at the current time in Animate mode. */
export function commitBone(boneId: string, props: Record<string, number>) {
  if (mode() === "setup") {
    apply("updateBone", { bone: boneId, ...props });
    return;
  }
  if (!autoKey()) {
    toast("Auto-key is off: use the key buttons in the inspector to key values", "info");
    return;
  }
  const anim = ensureAnimation();
  if (!anim) return;
  transaction("key bone", () => {
    for (const [property, value] of Object.entries(props))
      if (BONE_PROPERTIES.includes(property as BoneProperty))
        setKeysExtending({ animation: anim, target: "bone", id: boneId, property, keys: [{ time: round3(time()), value }] });
  });
}

export function keyBoneProperty(boneId: string, property: BoneProperty, value: number) {
  const anim = ensureAnimation();
  if (anim) setKeysExtending({ animation: anim, target: "bone", id: boneId, property, keys: [{ time: round3(time()), value }] });
}

/** Key a bone's inherit mode at the current time (stepped). */
export function keyBoneInherit(boneId: string, value: string) {
  const anim = ensureAnimation();
  if (anim) setKeysExtending({ animation: anim, target: "bone", id: boneId, property: "inherit", keys: [{ time: round3(time()), value, curve: "stepped" }] });
}

export function keySlot(slotId: string, property: "color" | "attachment" | "dark", value: string | null) {
  const anim = ensureAnimation();
  if (anim) setKeysExtending({ animation: anim, target: "slot", id: slotId, property, keys: [{ time: round3(time()), value, curve: property === "attachment" ? "stepped" : "linear" }] });
}

/** Key a constraint value at the current time (Animate mode). */
export function keyConstraint(target: "ik" | "transform" | "path" | "physics", id: string, property: string, value: number) {
  const anim = ensureAnimation();
  // IK switches (bend, stretch, compress) change at keys instead of blending.
  const stepped = target === "ik" && (property === "bend" || property === "stretch" || property === "compress");
  if (anim) setKeysExtending({ animation: anim, target, id, property, keys: [{ time: round3(time()), value, ...(stepped ? { curve: "stepped" } : {}) }] });
}

export function commitAttachmentMove(slotId: string, name: string, x: number, y: number) {
  const att = getAttachment(store.doc, slotId, name, activeSkin()?.id);
  if (!att) return;
  apply("updateAttachment", { slot: slotId, attachment: name, ...ownerSkinArg(slotId, name), props: { x, y } });
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The order of a draw order folder's slots at the current time, back to front: the folder's key there (unlisted slots
 * keep their setup place within the folder), or the setup order when the folder has no keys.
 */
export function folderOrderAt(animId: string, folder: string, members: readonly string[], at: number): string[] {
  const setup = store.doc.skeleton.slots.map((s) => s.id).filter((id) => members.includes(id));
  const tl = store.doc.animations.find((a) => a.id === animId)?.timelines.find((t) => t.target === "drawOrder" && t.id === folder);
  if (!tl?.keys.length) return setup;
  const listed = (sampleStep(tl.keys as Key<string[]>[], at) ?? []).filter((id) => setup.includes(id));
  const out = setup.map((id) => (listed.includes(id) ? null : id));
  let next = 0;
  return out.map((id) => id ?? listed[next++]);
}

/** Animate mode: move a slot one place back or forward among the slots of its folder, as a key on that folder's draw order. */
export function keyFolderOrder(slotId: string, dir: "backward" | "forward") {
  const slot = store.doc.skeleton.slots.find((s) => s.id === slotId);
  const folder = slot?.folder;
  if (!folder) return toast("Put the part in a folder first: a folder's draw order is keyed on its own", "info");
  const members = store.doc.skeleton.slots.filter((s) => s.folder === folder || s.folder?.startsWith(`${folder}/`)).map((s) => s.id);
  if (members.length < 2) return toast(`"${folder}" has only this part: nothing to reorder`, "info");
  const anim = ensureAnimation();
  if (!anim) return;
  const order = folderOrderAt(anim, folder, members, time());
  const i = order.indexOf(slotId);
  const j = dir === "forward" ? i + 1 : i - 1;
  if (j < 0 || j >= order.length) return toast(dir === "forward" ? `Already in front of everything in "${folder}"` : `Already behind everything in "${folder}"`, "info");
  [order[i], order[j]] = [order[j], order[i]];
  apply("setKeys", { animation: anim, target: "drawOrder", id: folder, slots: members, keys: [{ time: round3(time()), value: order, curve: "stepped" }] });
}

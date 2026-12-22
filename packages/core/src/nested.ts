import { findSkin, newId } from "./document.ts";
import type { AnimationData, Attachment, Id, NestedSkeletonData, OpenBoneDocument, Timeline } from "./types.ts";

/**
 * Nested skeletons: merge another document's skeleton into this one (under a bone, after a host slot) so it can play
 * its own animation on its own clock (`skeleton.nested`). Pure data work, used by the `addNestedSkeleton` op.
 */

export interface NestOptions {
  /** Name of the nested skeleton; also the prefix of its bones, slots, constraints and animations ("sword/blade"). */
  name: string;
  /** Host slot (id): the nested slots go right after it in the draw order. */
  slot: Id;
  /** Bone (id) the nested root goes under. Default: the host slot's bone. */
  bone?: Id;
  /** Animation (name or id in the child) to play. Default: its first animation, if any. */
  animation?: string | null;
  /** Skin (name or id in the child) whose attachments are used on top of its default skin. */
  skin?: string;
  loop?: boolean;
  speed?: number;
  offset?: number;
  /** Where the nested root sits in the bone's space. */
  x?: number;
  y?: number;
  rotation?: number;
  scale?: number;
}

/** Fields that hold ids (bones, slots, constraints, images, animations) in copied attachments, constraints and timelines. */
const REF_KEYS = new Set(["id", "parent", "bone", "bones", "target", "slot", "slots", "image", "end", "animation"]);

function remap<T>(value: T, ids: ReadonlyMap<Id, Id>, key = ""): T {
  if (typeof value === "string") return (REF_KEYS.has(key) ? (ids.get(value) ?? value) : value) as T;
  if (Array.isArray(value)) return value.map((v) => remap(v, ids, key)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = remap(v, ids, k);
    return out as T;
  }
  return value;
}

/**
 * Merge `child`'s skeleton into `doc` as a nested skeleton. Bones, slots and constraints get new ids and names
 * prefixed with `name/`; the child's root bones go under one new root bone placed under `bone`. Animations keep their
 * bone, slot, constraint, deform, sequence and particle keys; a skeleton-wide draw order key becomes a draw order
 * folder over the nested slots; skin, event and audio keys are left out (state machines, scripts, sounds and inputs
 * of the child are not copied). Images are added (reusing an image with the same source). Returns the new record.
 */
export function nestSkeleton(doc: OpenBoneDocument, child: OpenBoneDocument, o: NestOptions): NestedSkeletonData {
  const sk = doc.skeleton;
  const host = sk.slots.find((s) => s.id === o.slot);
  if (!host) throw new Error(`Slot "${o.slot}" not found`);
  const parentBone = o.bone ?? host.bone;
  if (!sk.bones.some((b) => b.id === parentBone)) throw new Error(`Bone "${parentBone}" not found`);
  const name = o.name.trim();
  if (!name) throw new Error("A nested skeleton needs a name");
  if ((sk.nested ?? []).some((n) => n.name === name)) throw new Error(`A nested skeleton named "${name}" already exists`);
  const c = structuredClone(child);
  const csk = c.skeleton;
  const ids = new Map<Id, Id>();
  const fresh = (old: Id, prefix: string) => {
    const id = newId(prefix);
    ids.set(old, id);
    return id;
  };
  const prefixed = (n: string) => `${name}/${n}`;

  // Images: reuse one with the same source, else add it.
  for (const img of c.images ?? []) {
    const same = doc.images.find((i) => i.src === img.src && i.width === img.width && i.height === img.height);
    if (same) ids.set(img.id, same.id);
    else doc.images.push({ id: fresh(img.id, "img"), name: prefixed(img.name), src: img.src, width: img.width, height: img.height });
  }
  for (const f of c.fonts ?? []) if (!(doc.fonts ??= []).some((x) => x.family === f.family)) doc.fonts.push(f);

  // Bones: a new root holds the child's root bones.
  const root = newId("bone");
  const s = o.scale ?? 1;
  const boneIds: Id[] = [root];
  sk.bones.push({
    id: root,
    name,
    parent: parentBone,
    x: o.x ?? 0,
    y: o.y ?? 0,
    rotation: o.rotation ?? 0,
    scaleX: s,
    scaleY: s,
    shearX: 0,
    shearY: 0,
    length: 0,
    inherit: "normal",
  } as (typeof sk.bones)[number]);
  for (const b of csk.bones) fresh(b.id, "bone");
  for (const b of csk.bones) {
    boneIds.push(ids.get(b.id)!);
    sk.bones.push({ ...remap(b, ids), name: prefixed(b.name), parent: b.parent ? ids.get(b.parent)! : root });
  }

  // Slots, right after the host (and after any nested slots already following it).
  for (const sl of csk.slots) fresh(sl.id, "slot");
  const slotIds = csk.slots.map((sl) => ids.get(sl.id)!);
  for (const kind of ["ik", "transform", "path", "physics"] as const) for (const k of csk[kind] ?? []) fresh(k.id, kind);
  for (const a of c.animations) fresh(a.id, "anim");
  const newSlots = csk.slots.map((sl) => ({ ...remap(sl, ids), name: prefixed(sl.name) }));
  let at = sk.slots.indexOf(host) + 1;
  const taken = new Set((sk.nested ?? []).filter((n) => n.slot === host.id).flatMap((n) => n.slots));
  while (at < sk.slots.length && taken.has(sk.slots[at].id)) at++;
  sk.slots.splice(at, 0, ...newSlots);

  // Attachments: the child's default skin, with the chosen skin's on top, go into this document's default skin.
  // A skin or a skin set of the child.
  const chosen = o.skin ? (findSkin(c, o.skin) ?? undefined) : undefined;
  if (o.skin && !chosen)
    throw new Error(`Skin "${o.skin}" not found in the nested skeleton. Skins: ${[...csk.skins, ...(csk.skinSets ?? [])].map((x) => x.name).join(", ")}`);
  const target = sk.skins.find((x) => x.name === "default") ?? sk.skins[0];
  for (const from of [csk.skins.find((x) => x.name === "default") ?? csk.skins[0], chosen])
    for (const [slotId, atts] of Object.entries(from?.attachments ?? {})) {
      const to = ids.get(slotId);
      if (!to) continue;
      const list = (target.attachments[to] ??= {});
      for (const [an, att] of Object.entries(atts)) list[an] = remap(att, ids) as Attachment;
    }

  // Constraints.
  const constraintIds: Id[] = [];
  for (const kind of ["ik", "transform", "path", "physics"] as const)
    for (const k of csk[kind] ?? []) {
      const copy = { ...remap(k, ids), name: prefixed(k.name) } as (typeof sk)[typeof kind][number];
      delete (copy as { order?: number }).order;
      (sk[kind] as unknown[]).push(copy);
      constraintIds.push(copy.id);
    }

  // Animations.
  const animIds: Id[] = [];
  for (const a of c.animations) {
    const timelines: Timeline[] = [];
    for (const tl of a.timelines) {
      if (tl.target === "skin") continue;
      if (tl.target === "drawOrder") {
        const slots = "slots" in tl ? tl.slots.map((x: Id) => ids.get(x) ?? x) : slotIds;
        if (slots.length < 2) continue;
        timelines.push({ ...remap(tl, ids), id: tl.id === "skeleton" ? name : prefixed(tl.id), slots, keys: tl.keys.map((k) => ({ ...k, value: k.value.map((x) => ids.get(x) ?? x) })) });
        continue;
      }
      timelines.push(remap(tl, ids));
    }
    const anim: AnimationData = { id: ids.get(a.id)!, name: prefixed(a.name), duration: a.duration, timelines, events: [], export: false, ...(a.folder ? { folder: prefixed(a.folder) } : {}) };
    doc.animations.push(anim);
    animIds.push(anim.id);
  }

  // A child that had nested skeletons of its own keeps them (already merged into its data). They come after this one,
  // so this one hides them with its bones first and they can still hide themselves.
  const re = (id: Id) => ids.get(id) ?? id;
  const inner = (csk.nested ?? []).map((n) => ({
    ...remap(n, ids),
    id: newId("nested"),
    name: prefixed(n.name),
    root: re(n.root),
    constraints: n.constraints.map(re),
    animations: n.animations.map(re),
  }));

  const pick = o.animation === null ? null : o.animation === undefined ? (c.animations[0]?.id ?? null) : (c.animations.find((x) => x.id === o.animation || x.name === o.animation)?.id ?? null);
  if (o.animation && !pick) throw new Error(`Animation "${o.animation}" not found in the nested skeleton. Animations: ${c.animations.map((x) => x.name).join(", ")}`);
  const rec: NestedSkeletonData = {
    id: newId("nested"),
    name,
    slot: host.id,
    root,
    bones: boneIds,
    slots: slotIds,
    constraints: constraintIds,
    animations: animIds,
    animation: pick ? ids.get(pick)! : null,
    loop: o.loop ?? true,
    speed: o.speed ?? 1,
    offset: o.offset ?? 0,
  };
  (sk.nested ??= []).push(rec, ...inner);
  return rec;
}

/** After a delete: forget removed bones, slots, constraints and animations; drop a nested skeleton whose root or host is gone. */
export function pruneNested(doc: OpenBoneDocument) {
  const sk = doc.skeleton;
  if (!sk.nested) return;
  const bones = new Set(sk.bones.map((b) => b.id));
  const slots = new Set(sk.slots.map((s) => s.id));
  const cons = new Set([...sk.ik, ...sk.transform, ...sk.path, ...sk.physics].map((c) => c.id));
  const anims = new Set(doc.animations.map((a) => a.id));
  sk.nested = sk.nested.filter((n) => bones.has(n.root) && slots.has(n.slot));
  for (const n of sk.nested) {
    n.bones = n.bones.filter((x) => bones.has(x));
    n.slots = n.slots.filter((x) => slots.has(x));
    n.constraints = n.constraints.filter((x) => cons.has(x));
    n.animations = n.animations.filter((x) => anims.has(x));
    if (n.animation && !anims.has(n.animation)) n.animation = null;
  }
  if (!sk.nested.length) delete sk.nested;
}

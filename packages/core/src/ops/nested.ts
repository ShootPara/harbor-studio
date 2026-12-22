import { z } from "zod";
import { get } from "../document.ts";
import { nestSkeleton, pruneNested } from "../nested.ts";
import type { NestedSkeletonData, OpenBoneDocument } from "../types.ts";
import { defineOp, ref, unchanged } from "./registry.ts";

/** Nested skeletons: a whole skeleton in a slot, playing its own animation (see `NestedSkeletonData`). */

function findNested(doc: OpenBoneDocument, r: string): NestedSkeletonData {
  const list = doc.skeleton.nested ?? [];
  const n = list.find((x) => x.id === r) ?? list.find((x) => x.name === r);
  if (!n) throw new Error(`Nested skeleton "${r}" not found. Nested skeletons: ${list.map((x) => x.name).join(", ") || "(none)"}`);
  return n;
}

const animRef = (doc: OpenBoneDocument, n: NestedSkeletonData, r: string | null) => {
  if (r === null) return null;
  const a = doc.animations.find((x) => n.animations.includes(x.id) && (x.id === r || x.name === r || x.name === `${n.name}/${r}`));
  if (!a) throw new Error(`"${r}" is not an animation of the nested skeleton "${n.name}". Its animations: ${n.animations.map((id) => doc.animations.find((x) => x.id === id)?.name).join(", ")}`);
  return a.id;
};

defineOp({
  name: "addNestedSkeleton",
  group: "rig",
  description:
    "Put a whole skeleton in a slot (a character holding an animated prop): `document` is the other OpenBone document (JSON object or text). Its bones go under a new bone `name` (under `bone`, default the slot's bone), its slots after the slot in the draw order, its animations into this document named `name/…`; it plays `animation` (default its first) on its own clock, looping. It is shown while the slot has an attachment. State machines, scripts, sounds and events of the other document are not copied.",
  schema: z.object({
    document: z.union([z.string(), z.record(z.string(), z.unknown())]).describe("The skeleton to nest: an OpenBone document (JSON), or through MCP a project file path"),
    name: z.string().min(1),
    slot: ref("Slot").describe("Host slot"),
    bone: ref("Bone").optional().describe("Bone the nested skeleton hangs from (default: the slot's bone)"),
    animation: z.string().nullable().optional().describe("Its animation to play (name); null holds its setup pose"),
    skin: z.string().optional().describe("Its skin to use on top of its default skin"),
    loop: z.boolean().default(true),
    speed: z.number().default(1),
    offset: z.number().default(0).describe("Clock start (seconds)"),
    x: z.number().default(0),
    y: z.number().default(0),
    rotation: z.number().default(0),
    scale: z.number().positive().default(1),
  }),
  apply(doc, a) {
    const child = (typeof a.document === "string" ? JSON.parse(a.document) : a.document) as OpenBoneDocument;
    if (!child?.skeleton?.bones || !Array.isArray(child.animations)) throw new Error("`document` is not an OpenBone document");
    const slot = get.slot(doc, a.slot);
    const n = nestSkeleton(doc, child, { ...a, slot: slot.id, bone: a.bone ? get.bone(doc, a.bone).id : undefined });
    // Shown while the host slot has an attachment: give an empty slot an invisible point to show.
    const skin = doc.skeleton.skins.find((x) => x.name === "default") ?? doc.skeleton.skins[0];
    if (!slot.attachment) {
      (skin.attachments[slot.id] ??= {})[n.name] = { type: "point", name: n.name, x: 0, y: 0, rotation: 0 } as never;
      slot.attachment = n.name;
    }
    return { id: n.id, name: n.name, root: n.root, bones: n.bones.length, slots: n.slots.length, animations: n.animations.length };
  },
});

defineOp({
  name: "updateNestedSkeleton",
  group: "rig",
  description: "Change what a nested skeleton plays: its `animation` (name, or null for its setup pose), `loop`, clock `speed` and start `offset`, or rename it.",
  schema: z.object({
    nested: z.string().describe("Nested skeleton id or name"),
    name: z.string().min(1).optional(),
    animation: z.string().nullable().optional(),
    loop: z.boolean().optional(),
    speed: z.number().optional(),
    offset: z.number().optional(),
  }),
  apply(doc, a) {
    const n = findNested(doc, a.nested);
    const before = JSON.stringify(n);
    if (a.name !== undefined && a.name !== n.name) {
      if ((doc.skeleton.nested ?? []).some((x) => x.name === a.name)) throw new Error(`A nested skeleton named "${a.name}" already exists`);
      n.name = a.name;
    }
    if (a.animation !== undefined) n.animation = animRef(doc, n, a.animation);
    if (a.loop !== undefined) n.loop = a.loop;
    if (a.speed !== undefined) n.speed = a.speed;
    if (a.offset !== undefined) n.offset = a.offset;
    return before === JSON.stringify(n) ? unchanged({}) : {};
  },
});

defineOp({
  name: "deleteNestedSkeleton",
  group: "rig",
  description: "Remove a nested skeleton with its bones, slots, attachments, constraints and animations.",
  schema: z.object({ nested: z.string().describe("Nested skeleton id or name") }),
  apply(doc, a) {
    const n = findNested(doc, a.nested);
    const sk = doc.skeleton;
    const bones = new Set(n.bones);
    const slots = new Set(n.slots);
    const cons = new Set(n.constraints);
    const anims = new Set(n.animations);
    sk.bones = sk.bones.filter((b) => !bones.has(b.id));
    sk.slots = sk.slots.filter((s) => !slots.has(s.id));
    for (const skin of sk.skins) for (const id of slots) delete skin.attachments[id];
    for (const kind of ["ik", "transform", "path", "physics"] as const) (sk[kind] as { id: string }[]) = sk[kind].filter((c) => !cons.has(c.id));
    doc.animations = doc.animations.filter((x) => !anims.has(x.id));
    for (const anim of doc.animations)
      anim.timelines = anim.timelines.filter((t) => !bones.has(t.id) && !slots.has(t.id) && !cons.has(t.id) && !(t.target === "drawOrder" && t.id === n.name));
    sk.nested = (sk.nested ?? []).filter((x) => x !== n);
    pruneNested(doc);
    return { deletedBones: bones.size, deletedSlots: slots.size };
  },
});

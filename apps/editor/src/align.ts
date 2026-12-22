import { type Attachment, apply as applyM, getAttachment, invert } from "@openbone/core";
import { type Skeleton, Skeleton as RuntimeSkeleton, applyAnimation } from "@openbone/runtime";
import { commitBone } from "./edit.ts";
import { activeSkinId, apply, autoKey, currentAnimation, mode, ownerSkinArg, selectedBoneIds, selectedSlotIds, store, time, toast, transaction } from "./state.ts";

/**
 * Align and distribute tools for bones and parts (several selected), in world space with y up: line their left
 * edges, centres or right edges up (top/middle/bottom likewise), or space them evenly between the two outermost.
 * Bones use their origin (a point); parts use the box around what they draw. Bones key in Animate mode like a drag;
 * parts move their attachment offset (setup data), so they align in Setup mode.
 */

export type AlignHow = "left" | "centerX" | "right" | "top" | "centerY" | "bottom" | "distributeX" | "distributeY";

export const ALIGN_LABEL: Record<AlignHow, string> = {
  left: "Align left edges",
  centerX: "Align centres horizontally",
  right: "Align right edges",
  top: "Align top edges",
  centerY: "Align centres vertically",
  bottom: "Align bottom edges",
  distributeX: "Space evenly left to right",
  distributeY: "Space evenly bottom to top",
};

/** A world-space box (a point has min = max). */
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * How far to move each box (world dx, dy) to align or distribute them. Distribute keeps the two outermost boxes
 * (by centre) and spaces the centres of the others evenly between them, in their current order.
 */
export function alignDeltas(boxes: readonly Box[], how: AlignHow): [number, number][] {
  const out = boxes.map((): [number, number] => [0, 0]);
  if (boxes.length < 2) return out;
  const cx = (b: Box) => (b.minX + b.maxX) / 2;
  const cy = (b: Box) => (b.minY + b.maxY) / 2;
  const minX = Math.min(...boxes.map((b) => b.minX));
  const maxX = Math.max(...boxes.map((b) => b.maxX));
  const minY = Math.min(...boxes.map((b) => b.minY));
  const maxY = Math.max(...boxes.map((b) => b.maxY));
  boxes.forEach((b, i) => {
    if (how === "left") out[i][0] = minX - b.minX;
    else if (how === "right") out[i][0] = maxX - b.maxX;
    else if (how === "centerX") out[i][0] = (minX + maxX) / 2 - cx(b);
    else if (how === "bottom") out[i][1] = minY - b.minY;
    else if (how === "top") out[i][1] = maxY - b.maxY;
    else if (how === "centerY") out[i][1] = (minY + maxY) / 2 - cy(b);
  });
  if (how === "distributeX" || how === "distributeY") {
    const c = how === "distributeX" ? cx : cy;
    const order = boxes.map((b, i) => i).sort((a, b) => c(boxes[a]) - c(boxes[b]));
    const first = c(boxes[order[0]]);
    const step = (c(boxes[order[order.length - 1]]) - first) / (order.length - 1);
    order.forEach((i, k) => {
      out[i][how === "distributeX" ? 0 : 1] = first + step * k - c(boxes[i]);
    });
  }
  return out;
}

/** The skeleton as the viewport shows it: setup pose, plus the current animation at the current time in Animate mode. */
function shownSkeleton(): Skeleton {
  const sk = new RuntimeSkeleton(store.doc);
  sk.setSkin(activeSkinId());
  sk.setToSetupPose();
  const a = currentAnimation();
  if (mode() === "animate" && a) applyAnimation(sk, a, time());
  sk.updateWorldTransform();
  return sk;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Align or distribute the selected bones (2 or more) by their origins. */
export function alignBones(how: AlignHow) {
  const ids = selectedBoneIds();
  if (ids.length < 2) return toast("Select two or more bones to align them", "info");
  if (mode() === "animate" && !autoKey()) return toast("Auto-key is off: turn it on to key the aligned positions", "info");
  const sk = shownSkeleton();
  const bones = ids.map((id) => sk.boneById_(id)).filter((b) => !!b);
  const deltas = alignDeltas(
    bones.map((b) => ({ minX: b.world.x, minY: b.world.y, maxX: b.world.x, maxY: b.world.y })),
    how,
  );
  const target = new Map(bones.map((b, i) => [b, [b.world.x + deltas[i][0], b.world.y + deltas[i][1]] as const]));
  // Parents first, so a child's new local position is worked out under its parent's new place.
  const depth = (b: (typeof bones)[number]) => {
    let n = 0;
    for (let p = b.parent; p; p = p.parent) n++;
    return n;
  };
  const values: { id: string; x: number; y: number }[] = [];
  for (const b of [...bones].sort((a, c) => depth(a) - depth(c))) {
    const [wx, wy] = target.get(b)!;
    const [x, y] = b.parent ? applyM(invert(b.parent.world), wx, wy) : [wx, wy];
    b.x = x;
    b.y = y;
    sk.updateWorldTransform();
    values.push({ id: b.data.id, x: r3(x), y: r3(y) });
  }
  transaction(ALIGN_LABEL[how], () => {
    for (const v of values) commitBone(v.id, { x: v.x, y: v.y });
  });
}

type Movable = Extract<Attachment, { type: "region" | "sequence" | "shape" | "point" | "text" }>;
const movable = (a: Attachment | null | undefined): a is Movable =>
  !!a && (a.type === "region" || a.type === "sequence" || a.type === "shape" || a.type === "point" || a.type === "text");

/** Align or distribute the selected parts (2 or more) by the boxes around what they draw. Setup mode. */
export function alignParts(how: AlignHow) {
  const ids = selectedSlotIds();
  if (ids.length < 2) return toast("Select two or more parts to align them", "info");
  if (mode() === "animate") return toast("Part offsets are setup data: align parts in Setup mode", "info");
  const sk = shownSkeleton();
  const items = sk.drawList();
  const parts: { slotId: string; name: string; att: Movable; box: Box; inv: ReturnType<typeof invert> }[] = [];
  let skipped = 0;
  for (const id of ids) {
    const slot = sk.slotById_(id);
    const name = slot?.attachmentName;
    const att = slot && name ? getAttachment(store.doc, id, name, activeSkinId() ?? undefined) : null;
    if (!slot || !name || !movable(att)) {
      skipped++;
      continue;
    }
    const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const it of items) {
      if (it.slot !== slot) continue;
      for (let i = 0; i < it.vertices.length; i += 2) {
        box.minX = Math.min(box.minX, it.vertices[i]);
        box.maxX = Math.max(box.maxX, it.vertices[i]);
        box.minY = Math.min(box.minY, it.vertices[i + 1]);
        box.maxY = Math.max(box.maxY, it.vertices[i + 1]);
      }
    }
    if (!(box.minX <= box.maxX)) {
      // Draws nothing (a point): its origin.
      const [x, y] = applyM(slot.bone.world, att.x, att.y);
      Object.assign(box, { minX: x, maxX: x, minY: y, maxY: y });
    }
    parts.push({ slotId: id, name, att, box, inv: invert({ ...slot.bone.world, x: 0, y: 0 }) });
  }
  if (parts.length < 2) return toast("Only images, shapes, points and text can be aligned (meshes have no offset)", "info");
  const deltas = alignDeltas(
    parts.map((p) => p.box),
    how,
  );
  transaction(ALIGN_LABEL[how], () => {
    parts.forEach((p, i) => {
      // World delta into the bone's space (no translation): the offset moves by that much.
      const [lx, ly] = applyM(p.inv, deltas[i][0], deltas[i][1]);
      if (Math.abs(lx) < 1e-9 && Math.abs(ly) < 1e-9) return;
      apply("updateAttachment", { slot: p.slotId, attachment: p.name, ...ownerSkinArg(p.slotId, p.name), props: { x: r3(p.att.x + lx), y: r3(p.att.y + ly) } });
    });
  });
  if (skipped) toast(`${skipped} part${skipped === 1 ? "" : "s"} skipped: meshes and hidden parts have no offset to move`, "info");
}

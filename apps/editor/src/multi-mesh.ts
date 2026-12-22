import { type Attachment, attachmentOwner, getAttachment } from "@openbone/core";
import type { MeshTarget } from "./mesh-edit.ts";
import { traceRegions } from "./mesh-trace.ts";
import { apply, autoReach, doc, selectedSlotIds, selection, shownSkinId, store, toast, transaction } from "./state.ts";

/**
 * Several meshes at once: the attachments shown by every selected part, and the mesh actions (trace, bind, smooth,
 * prune) that run on all of them as one undo step.
 */

type Region = Extract<Attachment, { type: "region" }>;
type Mesh = Extract<Attachment, { type: "mesh" }>;

export interface SelectedPart<A extends Attachment = Attachment> {
  slotId: string;
  slotBone: string;
  /** Skin that owns the attachment (for op `skin` arguments). */
  skinId: string;
  att: A;
}

/** The attachment each selected part shows (the primary part first, with its picked attachment; the others' current one). */
export function selectedParts(): SelectedPart[] {
  const d = doc();
  const sel = selection();
  const skin = shownSkinId();
  const out: SelectedPart[] = [];
  const primary = sel?.kind === "slot" ? sel.id : null;
  const ids = selectedSlotIds();
  for (const id of primary && ids.includes(primary) ? [primary, ...ids.filter((x) => x !== primary)] : ids) {
    const slot = d.skeleton.slots.find((s) => s.id === id);
    if (!slot) continue;
    const name = sel?.kind === "slot" && sel.id === id ? (sel.attachment ?? slot.attachment) : slot.attachment;
    const att = name ? getAttachment(d, id, name, skin) : null;
    const owner = name ? attachmentOwner(d, id, name, skin) : null;
    if (att && owner) out.push({ slotId: id, slotBone: slot.bone, skinId: owner.id, att });
  }
  return out;
}

export const selectedMeshes = () => selectedParts().filter((p): p is SelectedPart<Mesh> => p.att.type === "mesh");
export const selectedRegions = () => selectedParts().filter((p): p is SelectedPart<Region> => p.att.type === "region");
/** Selected meshes with their own geometry (linked meshes take theirs from a parent). */
export const editableMeshes = () => selectedMeshes().filter((p) => !p.att.linked);

/** Mesh-tool targets for every selected editable mesh except `primary` (weight painting reaches all of them). */
export function otherMeshTargets(primary: MeshTarget | null): MeshTarget[] {
  return editableMeshes()
    .filter((p) => !primary || p.slotId !== primary.slotId || p.att.name !== primary.name)
    .map((p) => ({ slotId: p.slotId, slotBone: p.slotBone, name: p.att.name, att: p.att }));
}

type MeshArgs = { slot: string; attachment: string; skin: string };
const args = (p: SelectedPart): MeshArgs => ({ slot: p.slotId, attachment: p.att.name, skin: p.skinId });

/** Run a weight op (`autoWeights`, `smoothWeights`, `pruneWeights`) on every editable selected mesh in one step. */
function weightOp(op: string, extra: Record<string, unknown>, needWeights: boolean): void {
  const list = editableMeshes().filter((p) => !needWeights || p.att.weights?.length);
  if (!list.length) return void toast(needWeights ? "None of the selected meshes is bound to bones yet" : "Select one or more meshes", "error");
  const [first, ...more] = list;
  const r = apply(op, { ...args(first), ...extra, ...(more.length ? { more: more.map(args) } : {}) }) as { vertices?: number } | undefined;
  if (r !== undefined) toast(`${list.length} mesh${list.length > 1 ? "es" : ""}: ${r?.vertices ?? 0} vertices changed`, "info");
}

export const bindSelected = (bones: string[], maxInfluences = 2) => weightOp("autoWeights", { bones, maxInfluences, ...(autoReach() > 0 ? { maxDistance: autoReach() } : {}) }, false);
export const smoothSelected = (strength = 0.5) => weightOp("smoothWeights", { strength }, true);
export const pruneSelected = (threshold = 0.05, maxInfluences = 4) => weightOp("pruneWeights", { threshold, maxInfluences }, true);

/** Trace every selected image part (region) into a mesh, asking for the detail once. */
export const traceSelected = () => traceRegions(selectedRegions().map((p) => ({ slotId: p.slotId, skinId: p.skinId, r: p.att })));

/**
 * Set (or clear, with null) vertex colours: the given vertices of the primary mesh when there are any, else every
 * vertex of each selected mesh. One undo step.
 */
export function colorVertices(color: string | null, primaryVertices?: number[]): void {
  const all = editableMeshes();
  const list = primaryVertices?.length ? all.slice(0, 1) : all;
  if (!list.length) return;
  transaction(color ? "colour vertices" : "clear vertex colours", () => {
    for (const p of list) {
      if (!color) {
        if (p.att.colors) store.apply("setVertexColors", { ...args(p), clear: true });
      } else store.apply("setVertexColors", { ...args(p), color, ...(primaryVertices?.length ? { vertices: primaryVertices } : {}) });
    }
  });
}

export type GradientDirection = "down" | "up" | "right" | "left";

/** A gradient across all selected meshes together (their combined setup-pose bounds), from `from` to `to`. */
export function gradientVertices(from: string, to: string, dir: GradientDirection, setupWorld: (p: SelectedPart<Mesh>) => number[]): void {
  const list = editableMeshes();
  if (!list.length) return;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of list) {
    const w = setupWorld(p);
    for (let i = 0; i < w.length; i += 2) {
      x0 = Math.min(x0, w[i]);
      x1 = Math.max(x1, w[i]);
      y0 = Math.min(y0, w[i + 1]);
      y1 = Math.max(y1, w[i + 1]);
    }
  }
  if (!Number.isFinite(x0)) return;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  // Skeleton space is y-up: "down" runs from the top edge (y1) to the bottom edge (y0).
  const ends = { down: [[cx, y1], [cx, y0]], up: [[cx, y0], [cx, y1]], right: [[x0, cy], [x1, cy]], left: [[x1, cy], [x0, cy]] }[dir];
  transaction("vertex colour gradient", () => {
    for (const p of list)
      store.apply("setVertexColors", { ...args(p), gradient: { from: { x: ends[0][0], y: ends[0][1] }, to: { x: ends[1][0], y: ends[1][1] }, colors: [from, to] } });
  });
}

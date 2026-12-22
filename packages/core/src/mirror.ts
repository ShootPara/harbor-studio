import { invert } from "./math.ts";
import { setupWorld } from "./setup.ts";
import { BONE_PROPERTIES, type BoneData, type BoneProperty, type OpenBoneDocument } from "./types.ts";

/**
 * Mirroring poses and animations by bone names: "armL" ↔ "armR", "left_leg" ↔ "right_leg", "frontHand" ↔ "backHand".
 * Bones keep their own setup pose; what moves across is each bone's change from its setup pose, reflected across the
 * skeleton's vertical axis when `flip` is on (a front-facing character raising the other arm), as is otherwise
 * (a side view where the far leg does what the near leg did).
 */

/** Which bones take whose motion: swap both sides, or copy one side onto the other. */
export type MirrorSides = "swap" | "leftToRight" | "rightToLeft";
export interface MirrorOptions {
  sides?: MirrorSides;
  /** Reflect the motion across the vertical axis (rotations turn the other way, moves go the other way). Default true. */
  flip?: boolean;
  /** Only these bones (ids) and their partners. Default: all. */
  bones?: ReadonlySet<string>;
}

export type BoneValues = Record<BoneProperty, number>;

const PAIRS: Record<string, string> = { left: "right", right: "left", front: "back", back: "front", near: "far", far: "near", l: "r", r: "l" };
const LEFT = new Set(["left", "front", "near", "l"]);

const sameCase = (word: string, like: string) =>
  like === like.toUpperCase() && like.length > 1 ? word.toUpperCase() : like[0] === like[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;

// Side words as their own token: at the start or after a separator / lower case letter, and followed by the end, a
// separator, an upper-case letter or a digit ("leftArm", "arm_left", "Arm Left", "armLeft"; not "background").
const WORD = /(^|[_\-. ]|(?<=[a-z0-9]))(left|right|front|back|near|far|Left|Right|Front|Back|Near|Far|LEFT|RIGHT|FRONT|BACK|NEAR|FAR)(?=$|[_\-. ]|[A-Z0-9])/g;
// A single L / R: a token of its own ("arm_L", "L_arm", "arm.l") or a capital suffix after lower case ("armL").
const LETTER = /(^|[_\-. ])([lLrR])(?=$|[_\-. 0-9]|[A-Z])|(?<=[a-z0-9])([LR])(?=$|[_\-. 0-9])/g;

/** The side a name is on ("left" for left / front / near / L), or null for a centre bone. */
export function nameSide(name: string): "left" | "right" | null {
  for (const re of [WORD, LETTER]) {
    re.lastIndex = 0;
    const m = re.exec(name);
    if (m) return LEFT.has((m[2] ?? m[3]).toLowerCase()) ? "left" : "right";
  }
  return null;
}

/** The name of the other side's part, or null when the name has no side ("armL" → "armR"). */
export function mirrorName(name: string): string | null {
  let out = name.replace(WORD, (_m, pre: string, w: string) => pre + sameCase(PAIRS[w.toLowerCase()], w));
  if (out === name) out = name.replace(LETTER, (m, pre: string | undefined, a: string | undefined, b: string | undefined) => {
    const c = a ?? b!;
    const swapped = c === "l" ? "r" : c === "r" ? "l" : c === "L" ? "R" : "L";
    return (pre ?? "") + swapped;
  });
  return out === name ? null : out;
}

/** Bone id → its partner's id, for every bone whose mirrored name is another bone. */
export function mirrorPartners(doc: OpenBoneDocument): Map<string, string> {
  const byName = new Map(doc.skeleton.bones.map((b) => [b.name, b.id]));
  const out = new Map<string, string>();
  for (const b of doc.skeleton.bones) {
    const other = mirrorName(b.name);
    const id = other !== null ? byName.get(other) : undefined;
    if (id && id !== b.id) out.set(b.id, id);
  }
  return out;
}

/** Same as mirrorPartners for slots (for attachment, colour and draw order keys). */
export function mirrorSlotPartners(doc: OpenBoneDocument): Map<string, string> {
  const byName = new Map(doc.skeleton.slots.map((s) => [s.name, s.id]));
  const out = new Map<string, string>();
  for (const s of doc.skeleton.slots) {
    const other = mirrorName(s.name);
    const id = other !== null ? byName.get(other) : undefined;
    if (id && id !== s.id) out.set(s.id, id);
  }
  return out;
}

/** For each bone that changes, the bone it takes its motion from (itself for a centre bone that is only flipped). */
export function mirrorSources(doc: OpenBoneDocument, o: MirrorOptions = {}): Map<string, string> {
  const sides = o.sides ?? "swap";
  const flip = o.flip ?? true;
  const partners = mirrorPartners(doc);
  const out = new Map<string, string>();
  for (const b of doc.skeleton.bones) {
    const p = partners.get(b.id);
    if (o.bones && !o.bones.has(b.id) && !(p && o.bones.has(p))) continue;
    if (!p) {
      // A centre bone: only a full mirror (both sides, flipped) turns it round.
      if (sides === "swap" && flip) out.set(b.id, b.id);
      continue;
    }
    const side = nameSide(b.name);
    if (sides === "swap") out.set(b.id, p);
    else if ((sides === "leftToRight" && side === "right") || (sides === "rightToLeft" && side === "left")) out.set(b.id, p);
  }
  return out;
}

type Lin = { a: number; b: number; c: number; d: number };
const linOf = (m: Lin | undefined): Lin => (m ? { a: m.a, b: m.b, c: m.c, d: m.d } : { a: 1, b: 0, c: 0, d: 1 });

/**
 * A function turning the source bone's local values into the target's: the change from the source's setup pose,
 * reflected when flipping, added to the target's setup pose. Scales are copied as ratios.
 */
export function mirrorTransfer(doc: OpenBoneDocument, flip: boolean): (target: BoneData, source: BoneData, v: BoneValues) => BoneValues {
  const world = setupWorld(doc);
  const parentLin = (b: BoneData) => linOf(b.parent ? world.get(b.parent) : undefined);
  return (t, s, v) => {
    let dx = v.x - s.x;
    let dy = v.y - s.y;
    if (flip) {
      // The move in the world (through the source's parent), reflected (x → −x), back into the target's parent.
      const ps = parentLin(s);
      const wx = -(ps.a * dx + ps.b * dy);
      const wy = ps.c * dx + ps.d * dy;
      const inv = invert({ ...parentLin(t), x: 0, y: 0 });
      dx = inv.a * wx + inv.b * wy;
      dy = inv.c * wx + inv.d * wy;
    }
    const k = flip ? -1 : 1;
    const ratio = (p: "scaleX" | "scaleY") => (Math.abs(s[p]) > 1e-9 ? t[p] * (v[p] / s[p]) : t[p] + v[p] - s[p]);
    return {
      rotation: t.rotation + k * (v.rotation - s.rotation),
      x: t.x + dx,
      y: t.y + dy,
      scaleX: ratio("scaleX"),
      scaleY: ratio("scaleY"),
      shearX: t.shearX + k * (v.shearX - s.shearX),
      shearY: t.shearY + k * (v.shearY - s.shearY),
    };
  };
}

/** Mirror a pose: bone id → local values (bones missing from `pose` are at their setup pose). Returns the changed bones. */
export function mirrorPose(doc: OpenBoneDocument, pose: ReadonlyMap<string, BoneValues>, o: MirrorOptions = {}): Map<string, BoneValues> {
  const sources = mirrorSources(doc, o);
  const transfer = mirrorTransfer(doc, o.flip ?? true);
  const bone = new Map(doc.skeleton.bones.map((b) => [b.id, b]));
  const valuesOf = (b: BoneData): BoneValues => pose.get(b.id) ?? (Object.fromEntries(BONE_PROPERTIES.map((p) => [p, b[p]])) as BoneValues);
  const out = new Map<string, BoneValues>();
  for (const [t, s] of sources) out.set(t, transfer(bone.get(t)!, bone.get(s)!, valuesOf(bone.get(s)!)));
  return out;
}

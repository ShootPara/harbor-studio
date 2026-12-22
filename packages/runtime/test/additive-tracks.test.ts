import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deserialize } from "@openbone/core";
import { describe, expect, it } from "vitest";
import { OpenBoneInstance, type PlaybackState } from "../src/index.ts";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../conformance/fixtures");
// layers: hip > torso > arm; walk keys hip x, torso and arm rotation; breathe keys torso rotation and scaleY, arm
// rotation and the chest colour; recoil keys torso rotation, hip x and the arm's inherit mode.
const doc = () => deserialize(fs.readFileSync(path.join(fixtures, "layers.obone"), "utf8"));
const bone = (inst: OpenBoneInstance, name: string) => inst.skeleton.bones.find((b) => b.data.name === name)!;
const pose = (inst: OpenBoneInstance, names: string[]) => names.map((n) => bone(inst, n)).map((b) => [b.x, b.y, b.rotation, b.scaleX, b.scaleY]);

/** The pose one animation alone gives at `t` seconds. */
function alone(anim: string, t: number) {
  const inst = new OpenBoneInstance(doc());
  inst.play(anim, true);
  inst.advance(0);
  inst.advance(t);
  return inst;
}

describe("additive animation tracks", () => {
  const bones = ["hip", "torso", "arm"];

  it("adds the track's change from the setup pose to the tracks below", () => {
    const inst = new OpenBoneInstance(doc());
    inst.play("walk", true, 0);
    const e = inst.animationState.setAnimation(1, "breathe", true, 0);
    e.additive = true;
    inst.advance(0);
    inst.advance(0.4);
    const walk = alone("walk", 0.4);
    const breathe = alone("breathe", 0.4);
    const got = pose(inst, bones);
    const w = pose(walk, bones);
    const b = pose(breathe, bones);
    bones.forEach((name, i) => {
      const d = bone(inst, name).data;
      const setup = [d.x, d.y, d.rotation, d.scaleX, d.scaleY];
      for (let k = 0; k < 5; k++) expect(got[i][k]).toBeCloseTo(w[i][k] + (b[i][k] - setup[k]), 6);
    });
    // The chest colour is not additive: it blends in fully, as on any track.
    expect(inst.skeleton.slots[0].color).toEqual(breathe.skeleton.slots[0].color);
  });

  it("scales the added change by alpha, and blends other keys by alpha", () => {
    const full = new OpenBoneInstance(doc());
    const half = new OpenBoneInstance(doc());
    for (const [inst, alpha] of [[full, 1], [half, 0.5]] as const) {
      inst.play("walk", true, 0);
      const e = inst.animationState.setAnimation(1, "breathe", true, 0);
      e.additive = true;
      e.alpha = alpha;
      inst.advance(0);
      inst.advance(0.6);
    }
    const walk = alone("walk", 0.6);
    const torso = (i: OpenBoneInstance) => bone(i, "torso").rotation;
    expect(torso(half) - torso(walk)).toBeCloseTo((torso(full) - torso(walk)) / 2, 6);
    expect(bone(half, "torso").scaleY - bone(walk, "torso").scaleY).toBeCloseTo((bone(full, "torso").scaleY - bone(walk, "torso").scaleY) / 2, 6);
  });

  it("over nothing it poses like the animation alone", () => {
    const inst = new OpenBoneInstance(doc());
    const e = inst.animationState.setAnimation(0, "breathe", true, 0);
    e.additive = true;
    inst.advance(0);
    inst.advance(0.3);
    const ref = alone("breathe", 0.3);
    const got = pose(inst, bones);
    pose(ref, bones).forEach((r, i) => r.forEach((v, k) => expect(got[i][k]).toBeCloseTo(v, 6)));
  });

  it("a fade between additive entries ends on the new one, with no pop at the start", () => {
    const inst = new OpenBoneInstance(doc());
    inst.play("walk", true, 0);
    inst.animationState.setAnimation(1, "breathe", true, 0).additive = true;
    inst.advance(0);
    inst.advance(0.5);
    const before = pose(inst, bones);
    inst.animationState.setAnimation(1, "recoil", false, 0.2).additive = true;
    inst.advance(0);
    const atStart = pose(inst, bones);
    before.forEach((r, i) => r.forEach((v, k) => expect(atStart[i][k]).toBeCloseTo(v, 6)));
    inst.advance(0.3);
    // Fade over: walk at 0.8 plus recoil's change at 0.3.
    const walk = pose(alone("walk", 0.8), bones);
    const recoil = pose(alone("recoil", 0.3), bones);
    const got = pose(inst, bones);
    bones.forEach((name, i) => {
      const d = bone(inst, name).data;
      const setup = [d.x, d.y, d.rotation, d.scaleX, d.scaleY];
      for (let k = 0; k < 5; k++) expect(got[i][k]).toBeCloseTo(walk[i][k] + (recoil[i][k] - setup[k]), 5);
    });
  });

  it("an inherit key switches the mode only from a half-mixed entry; otherwise the mode underneath stays", () => {
    const at = (alpha: number) => {
      const inst = new OpenBoneInstance(doc());
      inst.play("walk", true, 0);
      const e = inst.animationState.setAnimation(1, "recoil", false, 0);
      e.additive = true;
      e.alpha = alpha;
      inst.advance(0);
      inst.advance(0.2);
      return bone(inst, "arm").inherit;
    };
    expect(at(1)).toBe("noRotation");
    expect(at(0.4)).toBe("normal");
  });

  it("is kept by saveState / restoreState", () => {
    const a = new OpenBoneInstance(doc());
    a.play("walk", true, 0);
    a.animationState.setAnimation(1, "breathe", true, 0).additive = true;
    a.advance(0);
    a.advance(0.7);
    const st = JSON.parse(JSON.stringify(a.saveState())) as PlaybackState;
    expect(JSON.stringify(st)).toContain('"additive":true');
    const b = new OpenBoneInstance(doc());
    b.restoreState(st);
    for (let i = 0; i < 30; i++) {
      a.advance(1 / 60);
      b.advance(1 / 60);
    }
    expect(pose(b, bones)).toEqual(pose(a, bones));
  });
});

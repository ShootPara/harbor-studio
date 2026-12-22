import { describe, expect, it } from "vitest";
import { DocumentStore, createDocument, mirrorName, mirrorPartners, nameSide, setupWorld } from "../src/index.ts";

describe("mirror names", () => {
  it("swap side words and letters, keeping their case", () => {
    const cases: [string, string | null][] = [
      ["armL", "armR"],
      ["arm_l", "arm_r"],
      ["L_arm", "R_arm"],
      ["arm.R", "arm.L"],
      ["leftArm", "rightArm"],
      ["Left Arm", "Right Arm"],
      ["arm_LEFT", "arm_RIGHT"],
      ["frontLeg", "backLeg"],
      ["leg-far", "leg-near"],
      ["handR2", "handL2"],
      ["Leg", null],
      ["background", null],
      ["torso", null],
      ["Lantern", null],
    ];
    for (const [a, b] of cases) expect(mirrorName(a), a).toBe(b);
    expect(nameSide("armL")).toBe("left");
    expect(nameSide("backLeg")).toBe("right");
    expect(nameSide("spine")).toBeNull();
  });
});

/** A front-facing rig: a spine with mirrored arms (forearms under them) and a root. */
function rig() {
  const s = new DocumentStore(createDocument("m"));
  s.apply("addBone", { name: "spine", y: 50, rotation: 90, length: 60 });
  s.apply("addBone", { name: "armL", parent: "spine", x: 50, rotation: 90, length: 40 });
  s.apply("addBone", { name: "armR", parent: "spine", x: 50, rotation: -90, length: 40, scaleY: -1 });
  s.apply("addBone", { name: "foreL", parent: "armL", x: 40, length: 30 });
  s.apply("addBone", { name: "foreR", parent: "armR", x: 40, length: 30 });
  s.apply("addSlot", { name: "handL", bone: "foreL" });
  s.apply("addSlot", { name: "handR", bone: "foreR" });
  s.apply("addShape", { slot: "handL", shape: "rect", name: "open" });
  s.apply("addShape", { slot: "handL", shape: "ellipse", name: "fist", activate: false });
  s.apply("addShape", { slot: "handR", shape: "rect", name: "open" });
  s.apply("addShape", { slot: "handR", shape: "ellipse", name: "fist", activate: false });
  s.apply("createAnimation", { name: "wave", duration: 1 });
  return s;
}
const keysOf = (s: DocumentStore, bone: string, property: string) => {
  const id = s.doc.skeleton.bones.find((b) => b.name === bone)!.id;
  return s.doc.animations[0].timelines.find((t) => t.target === "bone" && t.id === id && t.property === property)?.keys.map((k) => [k.time, k.value]);
};

describe("mirrorKeys", () => {
  it("raises the other arm in a front view: rotation changes turn the other way", () => {
    const s = rig();
    expect(mirrorPartners(s.doc).size).toBe(4);
    s.apply("setKeys", { animation: "wave", target: "bone", id: "armL", property: "rotation", keys: [{ time: 0, value: 90 }, { time: 0.5, value: 130, curve: "easeInOut" }] });
    s.apply("setKeys", { animation: "wave", target: "slot", id: "handL", property: "attachment", keys: [{ time: 0.5, value: "fist" }] });
    s.apply("mirrorKeys", { animation: "wave", sides: "leftToRight" });
    expect(keysOf(s, "armR", "rotation")).toEqual([[0, -90], [0.5, -130]]);
    // The left side keeps its keys; the hand's attachment key went across.
    expect(keysOf(s, "armL", "rotation")).toEqual([[0, 90], [0.5, 130]]);
    const handR = s.doc.skeleton.slots.find((x) => x.name === "handR")!.id;
    expect(s.doc.animations[0].timelines.find((t) => t.target === "slot" && t.id === handR)?.keys.map((k) => k.value)).toEqual(["fist"]);
    // The curve came along.
    const curve = (n: string) => {
      const id = s.doc.skeleton.bones.find((b) => b.name === n)!.id;
      return s.doc.animations[0].timelines.find((t) => t.target === "bone" && t.id === id)!.keys[1].curve;
    };
    expect(curve("armR")).toEqual(curve("armL"));
  });

  it("reflects moves through each side's parent, so world positions mirror", () => {
    const s = rig();
    s.apply("setKeys", { animation: "wave", target: "bone", id: "armL", property: "x", keys: [{ time: 0, value: 60 }] });
    s.apply("setKeys", { animation: "wave", target: "bone", id: "armL", property: "y", keys: [{ time: 0, value: 10 }] });
    s.apply("mirrorKeys", { animation: "wave", sides: "leftToRight" });
    // Apply the keys to the setup pose and compare world positions: armR's is armL's reflected across x = 0.
    const posed = structuredClone(s.doc);
    for (const t of posed.animations[0].timelines)
      if (t.target === "bone" && (t.property === "x" || t.property === "y")) (posed.skeleton.bones.find((b) => b.id === t.id)! as unknown as Record<string, number>)[t.property] = t.keys[0].value as number;
    const w = setupWorld(posed);
    const id = (n: string) => posed.skeleton.bones.find((b) => b.name === n)!.id;
    expect(w.get(id("armR"))!.x).toBeCloseTo(-w.get(id("armL"))!.x, 6);
    expect(w.get(id("armR"))!.y).toBeCloseTo(w.get(id("armL"))!.y, 6);
  });

  it("swaps a side-view walk with half a cycle of offset, without flipping", () => {
    const s = new DocumentStore(createDocument("walk"));
    s.apply("addBone", { name: "hip", y: 100 });
    s.apply("addBone", { name: "legFront", parent: "hip", rotation: -90, length: 50 });
    s.apply("addBone", { name: "legBack", parent: "hip", rotation: -90, length: 50 });
    s.apply("createAnimation", { name: "walk", duration: 1 });
    s.apply("setKeys", { animation: "walk", target: "bone", id: "legFront", property: "rotation", keys: [{ time: 0, value: -60 }, { time: 0.5, value: -120 }, { time: 1, value: -60 }] });
    s.apply("mirrorKeys", { animation: "walk", sides: "leftToRight", flip: false, offset: 0.5 });
    const back = s.doc.skeleton.bones.find((b) => b.name === "legBack")!.id;
    const keys = s.doc.animations[0].timelines.find((t) => t.target === "bone" && t.id === back)!.keys.map((k) => [k.time, k.value]);
    expect(keys).toEqual([[0, -120], [0.5, -60], [1, -120]]);
  });

  it("mirrors one pose with swap, and centre bones turn round", () => {
    const s = rig();
    s.apply("setKeys", { animation: "wave", target: "bone", id: "armL", property: "rotation", keys: [{ time: 0.2, value: 120 }] });
    s.apply("setKeys", { animation: "wave", target: "bone", id: "spine", property: "rotation", keys: [{ time: 0.2, value: 100 }] });
    s.apply("mirrorKeys", { animation: "wave", time: 0.2 });
    expect(keysOf(s, "armR", "rotation")).toEqual([[0.2, -120]]);
    // armL takes armR's change (none): back to its setup rotation at that key.
    expect(keysOf(s, "armL", "rotation")).toEqual([[0.2, 90]]);
    expect(keysOf(s, "spine", "rotation")).toEqual([[0.2, 80]]);
    expect(() => s.apply("mirrorKeys", { animation: "wave", bones: ["spine"], sides: "leftToRight" })).toThrow(/No bones to mirror/);
  });

  it("applies a saved pose mirrored", () => {
    const s = rig();
    s.apply("updateBone", { bone: "armL", rotation: 140 });
    s.apply("savePose", { name: "up" });
    s.apply("updateBone", { bone: "armL", rotation: 90 });
    s.apply("applyPose", { pose: "up", animation: "wave", time: 0, mirror: { sides: "swap" } });
    expect(keysOf(s, "armR", "rotation")).toEqual([[0, -140]]);
    expect(keysOf(s, "armL", "rotation")).toBeUndefined();
  });
});

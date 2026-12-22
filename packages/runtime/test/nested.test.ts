import { DocumentStore, createDocument, deserialize, parseDocument, serialize, serializeBinary, validate } from "@openbone/core";
import { describe, expect, it } from "vitest";
import { OpenBoneInstance } from "../src/index.ts";

/** A prop: a spinning blade on a handle, with its own spin animation and a two-slot draw order swap. */
function prop() {
  const s = new DocumentStore(createDocument("sword"));
  s.apply("addBone", { name: "handle", length: 20 });
  s.apply("addBone", { name: "blade", parent: "handle", x: 20, length: 40 });
  s.apply("addSlot", { name: "handle", bone: "handle" });
  s.apply("addShape", { slot: "handle", shape: "rect", width: 20, height: 6 });
  s.apply("addSlot", { name: "blade", bone: "blade" });
  s.apply("addShape", { slot: "blade", shape: "rect", width: 40, height: 4 });
  s.apply("createAnimation", { name: "spin", duration: 1 });
  s.apply("setKeys", { animation: "spin", target: "bone", id: "blade", property: "rotation", keys: [{ time: 0, value: 0 }, { time: 1, value: 360 }] });
  s.apply("setKeys", { animation: "spin", target: "drawOrder", id: "skeleton", property: "order", keys: [{ time: 0, value: ["handle", "blade"] }, { time: 0.5, value: ["blade", "handle"] }] });
  s.apply("createAnimation", { name: "still", duration: 1 });
  return s.doc;
}

/** A character whose hand holds the prop; "wave" moves the hand and hides the prop half way. */
function character() {
  const s = new DocumentStore(createDocument("hero"));
  s.apply("addBone", { name: "arm", length: 50 });
  s.apply("addBone", { name: "hand", parent: "arm", x: 50 });
  s.apply("addSlot", { name: "body", bone: "arm" });
  s.apply("addShape", { slot: "body", shape: "rect", width: 50, height: 10 });
  s.apply("addSlot", { name: "grip", bone: "hand" });
  s.apply("addSlot", { name: "front", bone: "arm" });
  s.apply("addNestedSkeleton", { document: prop(), name: "sword", slot: "grip", animation: "spin", speed: 2 });
  s.apply("createAnimation", { name: "wave", duration: 2 });
  s.apply("setKeys", { animation: "wave", target: "bone", id: "arm", property: "rotation", keys: [{ time: 0, value: 0 }, { time: 2, value: 90 }] });
  s.apply("setKeys", { animation: "wave", target: "slot", id: "grip", property: "attachment", keys: [{ time: 0, value: "sword" }, { time: 1, value: null }] });
  return s;
}

const bone = (inst: OpenBoneInstance, name: string) => inst.skeleton.bones.find((b) => b.data.name === name)!;
const order = (inst: OpenBoneInstance) => inst.skeleton.drawOrder.map((sl) => sl.data.name).join(",");

describe("nested skeletons", () => {
  it("merge in with prefixed names, after the host slot", () => {
    const s = character();
    const n = s.doc.skeleton.nested![0];
    expect(n.name).toBe("sword");
    expect(s.doc.skeleton.slots.map((x) => x.name)).toEqual(["body", "grip", "sword/handle", "sword/blade", "front"]);
    expect(s.doc.skeleton.bones.find((b) => b.id === n.root)!.parent).toBe(s.doc.skeleton.bones.find((b) => b.name === "hand")!.id);
    // The new root, then the prop's own root, handle and blade.
    expect(n.bones.length).toBe(4);
    expect(s.doc.animations.map((a) => a.name)).toEqual(["sword/spin", "sword/still", "wave"]);
    // The prop's skeleton-wide draw order key became a folder over its slots.
    const dot = s.doc.animations[0].timelines.find((t) => t.target === "drawOrder")!;
    expect(dot.id).toBe("sword");
    expect(validate(s.doc).filter((p) => p.level === "error")).toEqual([]);
  });

  it("play on their own clock, move with the host and hide with its attachment", () => {
    const s = character();
    const inst = new OpenBoneInstance(s.doc);
    inst.play("wave");
    inst.advance(0.125);
    // speed 2: the spin is at 0.25 s, a quarter turn.
    expect(bone(inst, "sword/blade").rotation).toBeCloseTo(90, 6);
    // The blade follows the hand: the arm turned 5.625° by now.
    const hand = bone(inst, "hand");
    expect(bone(inst, "sword").worldX).toBeCloseTo(hand.worldX, 6);
    expect(order(inst)).toBe("body,grip,sword/handle,sword/blade,front");
    inst.advance(0.25);
    // Spin at 0.75 s: the folder swap is on, only among the prop's slots.
    expect(order(inst)).toBe("body,grip,sword/blade,sword/handle,front");
    inst.advance(0.75);
    // The grip lost its attachment at 1 s: the prop is hidden (bones inactive, not drawn).
    expect(bone(inst, "sword/blade").active).toBe(false);
    expect(inst.skeleton.drawOrder.filter((sl) => sl.bone.active).map((sl) => sl.data.name)).toEqual(["body", "grip", "front"]);
  });

  it("can switch animations and save their clocks", () => {
    const s = character();
    const inst = new OpenBoneInstance(s.doc);
    inst.play("wave");
    inst.advance(0.1);
    inst.skeleton.setNestedAnimation("sword", "still");
    inst.advance(0.1);
    expect(bone(inst, "sword/blade").rotation).toBeCloseTo(0, 6);
    expect(inst.skeleton.getNestedTime("sword")).toBeCloseTo(0.2, 9);
    const snap = JSON.parse(JSON.stringify(inst.saveState()));
    expect(snap.skeleton.nested).toEqual([{ time: expect.closeTo(0.2, 9), animation: s.doc.animations[1].id }]);
    const copy = new OpenBoneInstance(s.doc);
    copy.restoreState(snap);
    inst.skeleton.setNestedAnimation("sword", "spin", false);
    copy.skeleton.setNestedAnimation("sword", "sword/spin", false);
    inst.advance(0.05);
    copy.advance(0.05);
    expect(bone(copy, "sword/blade").rotation).toBeCloseTo(bone(inst, "sword/blade").rotation, 9);
    expect(bone(copy, "sword/blade").rotation).toBeCloseTo(108, 6);
  });

  it("survive JSON and binary, and go away whole", () => {
    const s = character();
    for (const d of [deserialize(serialize(s.doc)), parseDocument(serializeBinary(s.doc))]) expect(d.skeleton.nested).toEqual(s.doc.skeleton.nested);
    s.apply("updateNestedSkeleton", { nested: "sword", animation: "still", speed: 1, loop: false });
    expect(s.doc.skeleton.nested![0]).toMatchObject({ animation: s.doc.animations[1].id, speed: 1, loop: false });
    s.apply("deleteAnimation", { animation: "sword/still" });
    expect(s.doc.skeleton.nested![0].animation).toBeNull();
    s.apply("deleteNestedSkeleton", { nested: "sword" });
    expect(s.doc.skeleton.nested).toBeUndefined();
    expect(s.doc.skeleton.slots.map((x) => x.name)).toEqual(["body", "grip", "front"]);
    expect(s.doc.animations.map((a) => a.name)).toEqual(["wave"]);
    expect(validate(s.doc).filter((p) => p.level === "error")).toEqual([]);
  });
  it("a nested skeleton nested again keeps valid ids for the inner one", () => {
    const outer = new DocumentStore(createDocument("stage"));
    outer.apply("addBone", { name: "spot" });
    outer.apply("addSlot", { name: "mark", bone: "spot" });
    outer.apply("addNestedSkeleton", { document: character().doc, name: "hero", slot: "mark", animation: "wave" });
    const sk = outer.doc.skeleton;
    expect(sk.nested!.map((n) => n.name)).toEqual(["hero", "hero/sword"]);
    const inner = sk.nested![1];
    const boneIds = new Set(sk.bones.map((b) => b.id));
    const animIds = new Set(outer.doc.animations.map((a) => a.id));
    expect(boneIds.has(inner.root)).toBe(true);
    expect(inner.animations.length).toBe(2);
    for (const a of inner.animations) expect(animIds.has(a)).toBe(true);
    expect(inner.animations).toContain(inner.animation);
    expect(validate(outer.doc).filter((p) => p.level === "error")).toEqual([]);
    const inst = new OpenBoneInstance(outer.doc);
    inst.skeleton.setNestedAnimation("hero/sword", "still");
    inst.skeleton.setNestedAnimation("hero/sword", "spin");
    // Deleting nothing related keeps both records.
    outer.apply("addBone", { name: "extra" });
    outer.apply("deleteBone", { bone: "extra" });
    expect(outer.doc.skeleton.nested!.length).toBe(2);
  });
});

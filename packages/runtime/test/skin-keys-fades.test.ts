import { DocumentStore, createDocument, validate } from "@openbone/core";
import { describe, expect, it } from "vitest";
import { OpenBoneInstance, Skeleton, applyAnimation, trustedFunctionHost } from "../src/index.ts";

/** A head slot with a region in the default skin and another in skin "armor"; an eyes slot with two regions. */
function rig() {
  const s = new DocumentStore(createDocument("skins"));
  s.apply("addBone", { name: "head", length: 40 });
  for (const name of ["face", "helmet", "eyes", "shut"]) s.apply("addImage", { name, src: "data:,", width: 20, height: 20 });
  s.apply("addSlot", { name: "head", bone: "head" });
  s.apply("addRegion", { slot: "head", image: "face", name: "head" });
  s.apply("addSlot", { name: "eyes", bone: "head", color: "#ffffff80" });
  s.apply("addRegion", { slot: "eyes", image: "eyes" });
  s.apply("addRegion", { slot: "eyes", image: "shut", activate: false });
  s.apply("addSkin", { name: "armor" });
  s.apply("addRegion", { slot: "head", image: "helmet", name: "head", skin: "armor" });
  s.apply("createAnimation", { name: "a", duration: 2 });
  const skinId = (name: string) => s.doc.skeleton.skins.find((k) => k.name === name)!.id;
  return { s, skinId };
}

/** Pose `sk` at `t` like a frame does. */
function pose(sk: Skeleton, s: DocumentStore, t: number) {
  sk.setToSetupPose();
  applyAnimation(sk, s.doc.animations[0], t);
  sk.updateWorldTransform();
  // Alphas relative to the eyes slot's own (128/255), so fade factors read as 1, 0.5…
  return sk.drawList().map((d) => [d.attachment.type === "region" ? d.attachment.image : "", Math.round(((d.color[3] * 255) / 128) * 1000) / 1000]);
}

describe("skin keys", () => {
  it("stores skin ids, takes names, and checks values", () => {
    const { s, skinId } = rig();
    s.apply("setKeys", { animation: "a", target: "skin", keys: [{ time: 0.5, value: "armor" }, { time: 1, value: null }] });
    const tl = s.doc.animations[0].timelines[0];
    expect(tl).toMatchObject({ target: "skin", id: "skeleton", property: "skin" });
    expect(tl.keys.map((k) => k.value)).toEqual([skinId("armor"), null]);
    expect(() => s.apply("setKeys", { animation: "a", target: "skin", keys: [{ time: 0, value: "nope" }] })).toThrow(/nope/);
    expect(() => s.apply("setKeys", { animation: "a", target: "skin", keys: [{ time: 0, value: 3 }] })).toThrow();
  });

  it("switches skins at keys and puts the game's skin back at the setup pose", () => {
    const { s, skinId } = rig();
    s.apply("setKeys", { animation: "a", target: "skin", keys: [{ time: 0.5, value: "armor" }, { time: 1, value: null }] });
    const img = (n: string) => s.doc.images.find((i) => i.name === n)!.id;
    const sk = new Skeleton(s.doc);
    expect(pose(sk, s, 0.7)[0][0]).toBe(img("helmet"));
    expect(sk.skin?.id).toBe(skinId("armor"));
    // null: back to the skin set from outside (none here).
    expect(pose(sk, s, 1.2)[0][0]).toBe(img("face"));
    pose(sk, s, 0.7);
    sk.setToSetupPose();
    expect(sk.skin).toBeNull();
    // The game's skin is what null and the setup pose return to.
    sk.setSkin("armor");
    expect(pose(sk, s, 1.2)[0][0]).toBe(img("helmet"));
    sk.setToSetupPose();
    expect(sk.skin?.id).toBe(skinId("armor"));
  });

  it("is cleaned up with the skin, flagged when broken, and mapped on import", () => {
    const { s, skinId } = rig();
    s.apply("addSkin", { name: "gold" });
    s.apply("setKeys", { animation: "a", target: "skin", keys: [{ time: 0, value: "armor" }, { time: 1, value: "gold" }] });
    const other = new DocumentStore(createDocument("other"));
    other.apply("addBone", { name: "head" });
    other.apply("addSkin", { name: "armor" });
    other.apply("importData", { document: s.doc, animations: ["a"] });
    const imported = other.doc.animations[0].timelines.find((t) => t.target === "skin")!;
    // "gold" isn't in the other project: its key is dropped; "armor" maps by name.
    expect(imported.keys.map((k) => k.value)).toEqual([other.doc.skeleton.skins.find((k) => k.name === "armor")!.id]);

    const gold = skinId("gold");
    s.apply("deleteSkin", { skin: "gold" });
    expect(s.doc.animations[0].timelines[0].keys.map((k) => k.value)).toEqual([skinId("armor"), null]);
    (s.doc.animations[0].timelines[0].keys[1] as { value: string | null }).value = gold;
    expect(validate(s.doc).some((i) => i.message.includes(`skin ${gold} missing`))).toBe(true);
    s.apply("removeBrokenKeys", {});
    expect(s.doc.animations[0].timelines[0].keys).toHaveLength(1);
  });
});

describe("attachment fades", () => {
  it("fades the old attachment out under the new one", () => {
    const { s } = rig();
    s.apply("setKeys", { animation: "a", target: "slot", id: "eyes", property: "attachment", keys: [{ time: 0, value: "eyes" }, { time: 1, value: "shut", fade: 0.4 }] });
    const sk = new Skeleton(s.doc);
    const img = (n: string) => s.doc.images.find((i) => i.name === n)!.id;
    const eyes = (t: number) => pose(sk, s, t).slice(1);
    expect(eyes(0.9)).toEqual([[img("eyes"), 1]]);
    // p = 0.25: old at full, new at 0.5.
    expect(eyes(1.1)).toEqual([
      [img("eyes"), 1],
      [img("shut"), 0.5],
    ]);
    // p = 0.75: old at 0.5, new at full.
    expect(eyes(1.3)).toEqual([
      [img("eyes"), 0.5],
      [img("shut"), 1],
    ]);
    expect(eyes(1.5)).toEqual([[img("shut"), 1]]);
    // The slot's own colour is untouched.
    expect(sk.slots[1].color[3]).toBeCloseTo(128 / 255);
  });

  it("fades from what the slot shows on a first key, and to nothing", () => {
    const { s } = rig();
    s.apply("setKeys", { animation: "a", target: "slot", id: "eyes", property: "attachment", keys: [{ time: 0.5, value: "shut", fade: 0.5 }, { time: 1.5, value: null, fade: 0.2 }] });
    const sk = new Skeleton(s.doc);
    const img = (n: string) => s.doc.images.find((i) => i.name === n)!.id;
    const eyes = (t: number) => pose(sk, s, t).slice(1);
    // Before a first key with a fade, the setup attachment stays.
    expect(eyes(0.2)).toEqual([[img("eyes"), 1]]);
    expect(eyes(0.625)).toEqual([
      [img("eyes"), 1],
      [img("shut"), 0.5],
    ]);
    // With nothing on the other side, the fade is linear.
    expect(eyes(1.55)).toEqual([[img("shut"), 0.75]]);
    expect(eyes(1.8)).toEqual([]);
  });

  it("fades in from nothing linearly", () => {
    const { s } = rig();
    s.apply("setKeys", { animation: "a", target: "slot", id: "eyes", property: "attachment", keys: [{ time: 0, value: null }, { time: 1, value: "shut", fade: 0.4 }] });
    const sk = new Skeleton(s.doc);
    const img = (n: string) => s.doc.images.find((i) => i.name === n)!.id;
    const eyes = (t: number) => pose(sk, s, t).slice(1);
    expect(eyes(0.5)).toEqual([]);
    expect(eyes(1.1)).toEqual([[img("shut"), 0.25]]);
    expect(eyes(1.3)).toEqual([[img("shut"), 0.75]]);
    expect(eyes(1.5)).toEqual([[img("shut"), 1]]);
  });

  it("ends when a state machine script sets the slot's attachment", () => {
    const { s } = rig();
    s.apply("setKeys", { animation: "a", target: "slot", id: "eyes", property: "attachment", keys: [{ time: 0, value: "eyes" }, { time: 1, value: "shut", fade: 0.4 }] });
    s.apply("createStateMachine", { name: "sm" });
    s.apply("addState", { stateMachine: "sm", animation: "a" });
    s.apply("addScript", { name: "blink", code: `let t = 0; function onUpdate(dt){ t += dt; if (t > 1.15) ob.slot("eyes", { attachment: "shut" }); }` });
    s.apply("attachScript", { stateMachine: "sm", script: "blink" });
    const inst = new OpenBoneInstance(s.doc, { scriptHost: trustedFunctionHost });
    const sm = inst.useStateMachine();
    sm.on("error", (e) => {
      throw e;
    });
    const img = (n: string) => s.doc.images.find((i) => i.name === n)!.id;
    const eyes = () => inst.skeleton.drawList().slice(1).map((d) => (d.attachment.type === "region" ? d.attachment.image : ""));
    sm.advance(0);
    for (let i = 0; i < 66; i++) sm.advance(1 / 60); // 1.1 s: keyed fade, both drawn
    expect(eyes()).toEqual([img("eyes"), img("shut")]);
    for (let i = 0; i < 6; i++) sm.advance(1 / 60); // 1.2 s: the script's switch ends it
    expect(eyes()).toEqual([img("shut")]);
    expect(inst.skeleton.slots[1].fadeProgress).toBe(1);
  });

  it("only goes on attachment keys", () => {
    const { s } = rig();
    expect(() => s.apply("setKeys", { animation: "a", target: "bone", id: "head", property: "x", keys: [{ time: 0, value: 1, fade: 0.2 }] })).toThrow(/fade/);
    s.apply("setKeys", { animation: "a", target: "slot", id: "eyes", property: "attachment", keys: [{ time: 0, value: "shut", fade: 0 }] });
    expect("fade" in s.doc.animations[0].timelines[0].keys[0]).toBe(false);
    (s.doc.animations[0].timelines[0].keys[0] as { fade?: number }).fade = -1;
    expect(validate(s.doc).some((i) => i.message.includes("fade"))).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { Skeleton } from "../../runtime/src/index.ts";
import { FIXTURES } from "../../../conformance/fixtures.ts";
import { findSkin, getAttachment, slotAttachments, validate } from "../src/index.ts";
import { DocumentStore as Store } from "../src/store.ts";

const doc = () => FIXTURES.skinSets();
const id = (d: ReturnType<typeof doc>, name: string) => (d.skeleton.skins.find((s) => s.name === name) ?? d.skeleton.skinSets!.find((s) => s.name === name))!.id;
const slot = (d: ReturnType<typeof doc>, name: string) => d.skeleton.slots.find((s) => s.name === name)!.id;
const imageOf = (a: unknown) => (a as { image?: string } | null)?.image;

describe("skin sets", () => {
  it("combine their skins, a later skin winning", () => {
    const d = doc();
    const img = (n: string) => d.images.find((i) => i.name === n)!.id;
    const outfit = findSkin(d, "outfit")!;
    expect(imageOf(outfit.attachments[slot(d, "head")].head)).toBe(img("helmet"));
    expect(imageOf(outfit.attachments[slot(d, "cloak")].cloak)).toBe(img("cloak-red"));
    const parade = findSkin(d, "parade")!;
    expect(imageOf(parade.attachments[slot(d, "head")].head)).toBe(img("crown"));
    expect(parade.bones).toEqual([d.skeleton.bones.find((b) => b.name === "plume")!.id]);
    expect(imageOf(getAttachment(d, slot(d, "head"), "head", id(d, "parade")))).toBe(img("crown"));
    const list = slotAttachments(d, slot(d, "head"), id(d, "parade"));
    expect(list.find((x) => x.name === "head")!.skin.name).toBe("gold");
    expect(validate(d).filter((i) => i.level === "error")).toEqual([]);
  });

  it("set in the runtime by name, with the skin bones of every skin active", () => {
    const d = doc();
    const sk = new Skeleton(d);
    const plume = sk.findBone("plume")!;
    sk.setSkin("coat");
    expect(plume.active).toBe(false);
    sk.setSkin("outfit");
    expect(plume.active).toBe(true);
    sk.setToSetupPose();
    sk.updateWorldTransform();
    const head = sk.findSlot("head")!;
    expect(imageOf(sk.getAttachment(head))).toBe(d.images.find((i) => i.name === "helmet")!.id);
  });

  it("ops: add, rename, change, delete; deleting a skin drops it from sets; names are unique", () => {
    const s = new Store(doc());
    expect(() => s.apply("addSkinSet", { name: "hat", skins: ["coat"] })).toThrow(/skin named/);
    expect(() => s.apply("addSkinSet", { name: "x", skins: ["default"] })).toThrow(/default skin/);
    s.apply("updateSkinSet", { skinSet: "outfit", name: "kit", skins: ["coat", "hat"] });
    expect(s.doc.skeleton.skinSets![0]).toMatchObject({ name: "kit", skins: [id(s.doc, "coat"), id(s.doc, "hat")] });
    s.apply("deleteSkin", { skin: "gold" });
    expect(s.doc.skeleton.skinSets!.find((x) => x.name === "parade")!.skins).toEqual([id(s.doc, "hat")]);
    s.apply("deleteSkin", { skin: "hat" });
    // parade only had hat left: gone, and its skin key went back to the game's skin.
    expect(s.doc.skeleton.skinSets!.map((x) => x.name)).toEqual(["kit"]);
    const keys = s.doc.animations[0].timelines.find((t) => t.target === "skin")!.keys.map((k) => k.value);
    expect(keys).toEqual([id(s.doc, "kit"), null, null, null]);
    s.apply("deleteSkinSet", { skinSet: "kit" });
    expect(s.doc.skeleton.skinSets).toBeUndefined();
  });

  it("skin keys to a set need runtimes that know skin sets", async () => {
    const { featuresUsed } = await import("../src/requirements.ts");
    expect(featuresUsed(doc())).toContain("skinSets");
  });
});

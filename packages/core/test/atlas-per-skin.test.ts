import { describe, expect, it } from "vitest";
import { DocumentStore, atlasPagesForSkins, createDocument, layoutAtlas, layoutAtlasFit, skinImageGroups, textureAssets, validate } from "../src/index.ts";

/** Body on the default skin, a shared hat in two skins, and a helmet / crown each only in one skin. */
function rig() {
  const s = new DocumentStore(createDocument("skins"));
  s.apply("addBone", { name: "b" });
  for (const name of ["body", "hat", "helmet", "crown", "unused"]) s.apply("addImage", { name, src: `data:,${name}`, width: 40, height: 30 });
  s.apply("addSlot", { name: "body", bone: "b" });
  s.apply("addRegion", { slot: "body", image: "body" });
  s.apply("addSlot", { name: "head", bone: "b" });
  for (const k of ["knight", "royal"]) s.apply("addSkin", { name: k });
  s.apply("addRegion", { slot: "head", image: "helmet", name: "head", skin: "knight" });
  s.apply("addRegion", { slot: "head", image: "crown", name: "head", skin: "royal" });
  s.apply("addRegion", { slot: "head", image: "hat", name: "hat", skin: "knight" });
  s.apply("addRegion", { slot: "head", image: "hat", name: "hat", skin: "royal" });
  const id = (kind: "images" | "skins", name: string) =>
    kind === "images" ? s.doc.images.find((i) => i.name === name)!.id : s.doc.skeleton.skins.find((k) => k.name === name)!.id;
  return { s, id };
}

describe("atlas per skin", () => {
  it("puts an image on a skin's pages only when that skin alone uses it", () => {
    const { s, id } = rig();
    const g = skinImageGroups(s.doc);
    expect(g.get(id("images", "body"))).toBeNull();
    expect(g.get(id("images", "hat"))).toBeNull();
    expect(g.get(id("images", "unused"))).toBeNull();
    expect(g.get(id("images", "helmet"))).toBe(id("skins", "knight"));
    expect(g.get(id("images", "crown"))).toBe(id("skins", "royal"));
  });

  it("packs each group on pages of its own and finds the pages a skin needs", () => {
    const { s, id } = rig();
    const images = s.doc.images.map((i) => ({ id: i.id, width: i.width, height: i.height }));
    const atlas = layoutAtlas(images, { groups: skinImageGroups(s.doc) });
    expect(atlas.perSkin).toBe(true);
    expect(atlas.pages.map((p) => p.skin ?? null)).toEqual([null, id("skins", "knight"), id("skins", "royal")]);
    expect(new Set(atlas.pages.map((p) => p.id)).size).toBe(3);
    const pageOf = (img: string) => atlas.pages.find((p) => p.id === atlas.regions.find((r) => r.image === id("images", img))!.page)!;
    expect(pageOf("helmet").skin).toBe(id("skins", "knight"));
    expect(pageOf("body").skin).toBeUndefined();
    // The white block stays on the shared page.
    expect(atlas.white!.page).toBe(atlas.pages[0].id);
    // Without groups nothing changes.
    expect(layoutAtlas(images).pages.every((p) => p.skin === undefined)).toBe(true);

    s.apply("setAtlas", { atlas: { ...atlas, pages: atlas.pages.map((p) => ({ ...p, src: "data:,page", ...(p.skin ? { skin: s.doc.skeleton.skins.find((k) => k.id === p.skin)!.name } : {}) })) } });
    expect(s.doc.atlas!.pages[1].skin).toBe(id("skins", "knight"));
    expect(s.doc.atlas!.perSkin).toBe(true);
    const ids = (pages: { id: string }[]) => pages.map((p) => p.id);
    expect(ids(atlasPagesForSkins(s.doc, ["knight"]))).toEqual(["atlas_page0", "atlas_page1"]);
    expect(ids(atlasPagesForSkins(s.doc, [id("skins", "royal"), null]))).toEqual(["atlas_page0", "atlas_page2"]);
    expect(ids(atlasPagesForSkins(s.doc, [null]))).toEqual(["atlas_page0"]);
    expect(ids(atlasPagesForSkins(s.doc, ["default"]))).toEqual(["atlas_page0"]);
    expect(textureAssets(s.doc, ["royal"]).filter((t) => t.id.startsWith("atlas_page")).map((t) => t.id)).toEqual(["atlas_page0", "atlas_page2"]);
    expect(textureAssets(s.doc).filter((t) => t.id.startsWith("atlas_page"))).toHaveLength(3);

    // Deleting a skin shares its pages; a page naming a missing skin is flagged.
    s.apply("deleteSkin", { skin: "royal" });
    expect(s.doc.atlas!.pages[2].skin).toBeUndefined();
    expect(validate(s.doc).filter((p) => p.path.startsWith("atlas"))).toEqual([]);
    s.doc.atlas!.pages[1].skin = "nope";
    expect(validate(s.doc).some((p) => p.path === "atlas.pages[1]" && /skin nope missing/.test(p.message))).toBe(true);
  });

  it("auto scale fits one page per group", () => {
    const { s } = rig();
    const images = s.doc.images.map((i) => ({ id: i.id, width: i.width * 20, height: i.height * 20 }));
    const { atlas, scale } = layoutAtlasFit(images, { groups: skinImageGroups(s.doc), maxWidth: 1024, maxHeight: 1024 });
    expect(scale).toBeLessThan(1);
    expect(atlas.pages).toHaveLength(3);
  });
});

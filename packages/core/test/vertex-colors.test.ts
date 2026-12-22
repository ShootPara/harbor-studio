import { describe, expect, it } from "vitest";
import { DocumentStore, createDocument, getAttachment, validate } from "../src/index.ts";
import type { MeshAttachment } from "../src/index.ts";

/** Two meshes on a two-bone arm: "skin" (4×1 grid, 10 vertices along x 0..200) and "cap" (1×1 grid). */
function rig() {
  const s = new DocumentStore(createDocument("vc"));
  s.apply("addBone", { name: "a", length: 100 });
  s.apply("addBone", { name: "b", parent: "a", x: 100, length: 100 });
  s.apply("addImage", { name: "img", src: "data:,", width: 200, height: 40 });
  s.apply("addImage", { name: "dot", src: "data:,", width: 20, height: 20 });
  s.apply("addSlot", { bone: "a", name: "skin" });
  s.apply("addSlot", { bone: "b", name: "cap" });
  s.apply("addMesh", { slot: "skin", image: "img", x: 100, cols: 4, rows: 1 });
  s.apply("addMesh", { slot: "cap", image: "dot", x: 100, cols: 1, rows: 1 });
  const slotId = (name: string) => s.doc.skeleton.slots.find((x) => x.name === name)!.id;
  const mesh = (slot = "skin", name = "img") => getAttachment(s.doc, slotId(slot), name) as MeshAttachment;
  return { s, mesh, slotId };
}

describe("vertex colours", () => {
  it("colours some or all vertices, and clears them", () => {
    const { s, mesh } = rig();
    const n = mesh().vertices.length / 2;
    s.apply("setVertexColors", { slot: "skin", attachment: "img", vertices: [0, 2], color: "#FF0000" });
    expect(mesh().colors).toHaveLength(n);
    expect(mesh().colors![0]).toBe("#ff0000");
    expect(mesh().colors![1]).toBe("#ffffff");
    s.apply("setVertexColors", { slot: "skin", attachment: "img", color: "#00ff0080" });
    expect(new Set(mesh().colors)).toEqual(new Set(["#00ff0080"]));
    s.apply("setVertexColors", { slot: "skin", attachment: "img", clear: true });
    expect(mesh().colors).toBeUndefined();
  });

  it("fills a gradient between two setup-pose world points", () => {
    const { s, mesh } = rig();
    s.apply("setVertexColors", { slot: "skin", attachment: "img", gradient: { from: { x: 0, y: 0 }, to: { x: 200, y: 0 }, colors: ["#000000", "#ffffff"] } });
    const m = mesh();
    for (let v = 0; v < m.vertices.length / 2; v++) {
      const t = Math.min(1, Math.max(0, m.vertices[v * 2] / 200));
      const g = parseInt(m.colors![v].slice(1, 3), 16) / 255;
      expect(g).toBeCloseTo(t, 1);
    }
  });

  it("keeps one colour per vertex when the vertex count changes, and rejects a wrong count", () => {
    const { s, mesh } = rig();
    s.apply("setVertexColors", { slot: "skin", attachment: "img", gradient: { from: { x: 0, y: 0 }, to: { x: 200, y: 0 }, colors: ["#ff0000", "#0000ff"] } });
    const m = mesh();
    // Drop the last vertex: the others keep their colours.
    const vertices = m.vertices.slice(0, -2);
    const uvs = m.uvs.slice(0, -2);
    s.apply("updateAttachment", { slot: "skin", attachment: "img", props: { vertices, uvs } });
    expect(mesh().colors).toHaveLength(vertices.length / 2);
    expect(mesh().colors!.slice(0, 3)).toEqual(m.colors!.slice(0, 3));
    expect(() => s.apply("updateAttachment", { slot: "skin", attachment: "img", props: { colors: ["#ffffff"] } })).toThrow(/one hex colour per vertex/);
    s.apply("updateAttachment", { slot: "skin", attachment: "img", props: { colors: null } });
    expect(mesh().colors).toBeUndefined();
  });

  it("linked meshes inherit the parent's vertex colours", () => {
    const { s, mesh, slotId } = rig();
    s.apply("addSkin", { name: "alt" });
    s.apply("addLinkedMesh", { slot: "skin", skin: "alt", name: "img", image: "img", parent: "img", parentSkin: "default" });
    s.apply("setVertexColors", { slot: "skin", attachment: "img", color: "#123456" });
    const alt = s.doc.skeleton.skins.find((k) => k.name === "alt")!;
    const linked = alt.attachments[slotId("skin")].img as MeshAttachment;
    expect(linked.colors).toEqual(mesh().colors);
    expect(() => s.apply("setVertexColors", { slot: "skin", attachment: "img", skin: "alt", color: "#ffffff" })).toThrow(/linked mesh/);
  });

  it("a wrong number of colours is a validation warning", () => {
    const { s, mesh } = rig();
    mesh().colors = ["#ffffff"];
    const issue = validate(s.doc).find((i) => i.message.includes("vertex colours"));
    expect(issue?.level).toBe("warning");
  });
});

describe("weight ops on several meshes", () => {
  it("binds, smooths and prunes several meshes in one step (one undo)", () => {
    const { s, mesh } = rig();
    s.apply("autoWeights", { slot: "skin", attachment: "img", bones: ["a", "b"], more: [{ slot: "cap", attachment: "dot" }] });
    expect(mesh().weights).toHaveLength(mesh().vertices.length / 2);
    expect(mesh("cap", "dot").weights).toHaveLength(4);
    const r = s.apply("smoothWeights", { slot: "skin", attachment: "img", strength: 1, more: [{ slot: "cap", attachment: "dot" }] }) as { meshes: number };
    expect(r.meshes).toBe(2);
    s.apply("pruneWeights", { slot: "skin", attachment: "img", maxInfluences: 1, more: [{ slot: "cap", attachment: "dot" }] });
    for (const m of [mesh(), mesh("cap", "dot")]) for (const inf of m.weights!) expect(inf).toHaveLength(1);
    // Each op is a single history entry: undoing the prune restores both meshes.
    s.undo();
    expect(mesh("cap", "dot").weights!.some((inf) => inf.length > 1)).toBe(true);
    expect(mesh().weights!.some((inf) => inf.length > 1)).toBe(true);
  });
});

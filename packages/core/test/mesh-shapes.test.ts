import { describe, expect, it } from "vitest";
import { DocumentStore, createDocument, ellipseMesh, stripMesh, validate } from "../src/index.ts";

const area = (v: number[], t: number[]) => {
  let s = 0;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i], t[i + 1], t[i + 2]];
    s += Math.abs((v[b * 2] - v[a * 2]) * (v[c * 2 + 1] - v[a * 2 + 1]) - (v[c * 2] - v[a * 2]) * (v[b * 2 + 1] - v[a * 2 + 1])) / 2;
  }
  return s;
};

describe("mesh shapes", () => {
  it("an ellipse covers its polygon, hull first, uvs over the image", () => {
    const m = ellipseMesh(200, 100, 24, 3, 10, 0);
    expect(m.hull).toBe(24);
    // 24 edge + 16 + 8 inner ring vertices + the centre.
    expect(m.vertices.length / 2).toBe(24 + 16 + 8 + 1);
    // Every vertex index used, the triangles fill the 24-gon (area of a regular polygon inscribed in the ellipse).
    expect(new Set(m.triangles).size).toBe(m.vertices.length / 2);
    const polygon = 0.5 * 24 * Math.sin((2 * Math.PI) / 24) * 100 * 50;
    expect(area(m.vertices, m.triangles)).toBeCloseTo(polygon, 3);
    // uv (0.5, 0) is the top of the image: the first hull vertex, at the top of the ellipse.
    expect([m.uvs[0], m.uvs[1]]).toEqual([0.5, 0]);
    expect(m.vertices[0]).toBeCloseTo(10, 9);
    expect(m.vertices[1]).toBeCloseTo(50, 9);
  });

  it("a strip runs along the longer side", () => {
    const wide = stripMesh(300, 40, 6);
    expect(wide.vertices.length / 2).toBe(14);
    expect(wide.triangles.length / 3).toBe(12);
    const tall = stripMesh(40, 300, 6);
    const ys = new Set<number>();
    for (let i = 1; i < tall.vertices.length; i += 2) ys.add(Math.round(tall.vertices[i]));
    expect(ys.size).toBe(7);
  });

  it("addMesh takes a shape", () => {
    const s = new DocumentStore(createDocument("shapes"));
    s.apply("addImage", { name: "tail", width: 300, height: 40, src: "data:," });
    s.apply("addBone", { name: "b" });
    s.apply("addSlot", { name: "tail", bone: "b" });
    s.apply("addMesh", { slot: "tail", image: "tail", shape: "strip", segments: 10 });
    s.apply("addSlot", { name: "ball", bone: "b" });
    s.apply("addMesh", { slot: "ball", image: "tail", shape: "ellipse", segments: 12, rings: 1 });
    const att = (slot: string) => {
      const id = s.doc.skeleton.slots.find((x) => x.name === slot)!.id;
      return Object.values(s.doc.skeleton.skins[0].attachments[id])[0] as { vertices: number[]; hull: number };
    };
    expect(att("tail").vertices.length / 2).toBe(22);
    expect(att("ball").hull).toBe(12);
    expect(att("ball").vertices.length / 2).toBe(13);
    expect(validate(s.doc).filter((p) => p.level === "error")).toEqual([]);
  });
});

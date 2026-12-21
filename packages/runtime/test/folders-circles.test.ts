import { DocumentStore, createDocument, deserialize, parseDocument, serialize, serializeBinary, validate } from "@openbone/core";
import { describe, expect, it } from "vitest";
import { OpenBoneInstance } from "../src/index.ts";

/** Five slots; "a", "b", "c" in the folder "grp". */
function rig() {
  const s = new DocumentStore(createDocument("f"));
  s.apply("addBone", { name: "bone" });
  for (const n of ["a", "x", "b", "c", "y"]) {
    s.apply("addSlot", { name: n, bone: "bone" });
    s.apply("addShape", { slot: n, shape: "rect", width: 10, height: 10 });
  }
  s.apply("setFolder", { kind: "slot", items: ["a", "b", "c"], folder: "grp" });
  s.apply("createAnimation", { name: "anim", duration: 1 });
  return s;
}
const order = (inst: OpenBoneInstance) => inst.skeleton.drawOrder.map((s) => s.data.name).join(",");

describe("draw order folders", () => {
  it("reorder only the folder's slots among the places they hold", () => {
    const s = rig();
    s.apply("setKeys", { animation: "anim", target: "drawOrder", id: "grp", keys: [{ time: 0, value: ["b", "a", "c"] }, { time: 0.5, value: ["c", "a"] }] });
    const tl = s.doc.animations[0].timelines[0];
    expect(tl).toMatchObject({ target: "drawOrder", id: "grp", slots: s.doc.skeleton.slots.filter((x) => x.folder === "grp").map((x) => x.id) });
    const inst = new OpenBoneInstance(s.doc);
    inst.play("anim");
    inst.advance(0);
    expect(order(inst)).toBe("b,x,a,c,y");
    inst.advance(0.6);
    // A partial key: "b" keeps its setup place in the folder (the second); "c" and "a" fill the others in order.
    expect(order(inst)).toBe("c,x,b,a,y");
  });

  it("apply after the skeleton-wide draw order, whatever the timeline order", () => {
    const s = rig();
    s.apply("setKeys", { animation: "anim", target: "drawOrder", id: "grp", keys: [{ time: 0, value: ["c", "b", "a"] }] });
    s.apply("setKeys", { animation: "anim", target: "drawOrder", keys: [{ time: 0, value: ["y", "a", "x", "b", "c"] }] });
    const inst = new OpenBoneInstance(s.doc);
    inst.play("anim");
    inst.advance(0);
    // Skeleton-wide: y,a,x,b,c; the folder's places are 1, 3, 4 and take c, b, a.
    expect(order(inst)).toBe("y,c,x,b,a");
  });

  it("keep their slots in step with edits, and check keys", () => {
    const s = rig();
    expect(() => s.apply("setKeys", { animation: "anim", target: "drawOrder", id: "grp", keys: [{ time: 0, value: ["a", "x"] }] })).toThrow(/x are not in it/);
    expect(() => s.apply("setKeys", { animation: "anim", target: "drawOrder", id: "nothing", keys: [{ time: 0, value: ["a"] }] })).toThrow(/at least 2 slots/);
    s.apply("setKeys", { animation: "anim", target: "drawOrder", id: "pair", slots: ["x", "y"], keys: [{ time: 0, value: ["y", "x"] }] });
    s.apply("setKeys", { animation: "anim", target: "drawOrder", id: "grp", keys: [{ time: 0, value: ["c", "b", "a"] }] });
    expect(validate(s.doc).filter((p) => p.level === "error")).toEqual([]);
    s.apply("deleteSlot", { slot: "c" });
    const grp = s.doc.animations[0].timelines.find((t) => t.id === "grp")!;
    expect("slots" in grp && grp.slots).toHaveLength(2);
    expect(grp.keys[0].value).toHaveLength(2);
    s.apply("deleteSlot", { slot: "y" });
    // A folder left with one slot has nothing to order.
    expect(s.doc.animations[0].timelines.some((t) => t.id === "pair")).toBe(false);
  });

  it("survive JSON and binary", () => {
    const s = rig();
    s.apply("setKeys", { animation: "anim", target: "drawOrder", id: "grp", keys: [{ time: 0, value: ["c", "b", "a"] }] });
    s.apply("addSlot", { name: "hit", bone: "bone" });
    s.apply("addBoundingBox", { slot: "hit", activate: true, x: 3, y: 4, radius: 5 });
    for (const back of [deserialize(serialize(s.doc)), parseDocument(serializeBinary(s.doc))]) {
      expect(back.animations[0].timelines).toEqual(s.doc.animations[0].timelines);
      expect(back.skeleton.skins[0].attachments[s.doc.skeleton.slots.at(-1)!.id]).toEqual(s.doc.skeleton.skins[0].attachments[s.doc.skeleton.slots.at(-1)!.id]);
    }
  });
});

describe("bounding circles", () => {
  function circles(big = true) {
    const s = new DocumentStore(createDocument("c"));
    s.apply("addBone", { name: "big", x: 100, scaleX: 2, scaleY: 0.5, rotation: 30 });
    s.apply("addBone", { name: "small", x: -100 });
    s.apply("addSlot", { name: "big", bone: "big" });
    if (big) s.apply("addBoundingBox", { slot: "big", activate: true, x: 10, radius: 20 });
    s.apply("addSlot", { name: "small", bone: "small" });
    s.apply("addBoundingBox", { slot: "small", activate: true, radius: 5 });
    s.apply("addSlot", { name: "poly", bone: "small" });
    s.apply("addBoundingBox", { slot: "poly", activate: true, x: 30, width: 10, height: 10 });
    return s;
  }

  it("place the centre through the bone and scale the radius by √|det|", () => {
    const inst = new OpenBoneInstance(circles().doc);
    inst.advance(0);
    const b = inst.boundingBoxes();
    const big = b.boxes[0];
    const c30 = Math.cos(Math.PI / 6);
    expect(big.circle![0]).toBeCloseTo(100 + 20 * c30, 6);
    expect(big.circle![1]).toBeCloseTo(10, 6);
    expect(big.circle![2]).toBeCloseTo(20, 6); // √(2 × 0.5) = 1
    expect(big.vertices).toHaveLength(0);
    expect([big.minX, big.maxX]).toEqual([big.circle![0] - 20, big.circle![0] + 20]);
  });

  it("answer point, segment and overlap queries exactly", () => {
    const inst = new OpenBoneInstance(circles().doc);
    inst.advance(0);
    const b = inst.boundingBoxes();
    const small = b.boxes[1];
    expect(b.containsPoint(-100, 4.99)).toBe(small);
    // Inside the circle's box but outside the circle.
    expect(b.containsPoint(-96, 4)).toBeNull();
    expect(b.intersectsSegment(-120, 4.9, -80, 4.9)).toBe(small);
    expect(b.intersectsSegment(-120, 5.1, -80, 5.1)).toBeNull();
    // A segment ending inside counts; one pointing away doesn't.
    expect(b.intersectsSegment(-100, 0, -100, 30)).toBe(small);
    expect(b.intersectsSegment(-100, 6, -100, 30)).toBeNull();
    // Overlaps with another skeleton (small circle at -100 r 5, polygon x -75..-65): circle-circle, circle-polygon.
    const pair = (dx: number) => {
      const mine = new OpenBoneInstance(circles(false).doc);
      const other = new OpenBoneInstance(circles(false).doc);
      other.skeleton.x = dx;
      mine.advance(0);
      other.advance(0);
      const r = mine.boundingBoxes().intersectsBounds(other.boundingBoxes());
      return r && r.map((x) => x.slot.data.name).join("-");
    };
    expect(pair(9.9)).toBe("small-small"); // 9.9 apart, radii 5 + 5
    expect(pair(10.1)).toBeNull();
    expect(pair(-29.9)).toBe("small-poly"); // the centre inside their polygon
    expect(pair(-20)).toBe("small-poly"); // their polygon's edge exactly one radius away
    expect(pair(-19.9)).toBeNull();
    expect(pair(-41)).toBeNull();
    // Mine big circle against theirs.
    const a = new OpenBoneInstance(circles().doc);
    const o = new OpenBoneInstance(circles().doc);
    o.skeleton.x = 39;
    a.advance(0);
    o.advance(0);
    expect(a.boundingBoxes().intersectsBounds(o.boundingBoxes())?.map((x) => x.slot.data.name)).toEqual(["big", "big"]);
  });

  it("hit-test listeners with the exact circle", () => {
    const s = circles();
    const inst = new OpenBoneInstance(s.doc);
    inst.advance(0);
    const slot = inst.skeleton.slots.find((x) => x.data.name === "small")!;
    expect(inst.skeleton.hitTest(slot, -100, 4.9)).toBe(true);
    expect(inst.skeleton.hitTest(slot, -96.5, 3.6)).toBe(false);
    expect(inst.skeleton.hitPolygon(slot)).toHaveLength(64);
  });

  it("turn back into polygons and validate", () => {
    const s = circles();
    expect(validate(s.doc)).toEqual([]);
    s.apply("updateAttachment", { slot: "small", attachment: "hitcircle", props: { circle: { radius: 8 } } });
    expect(s.doc.skeleton.skins[0].attachments[s.doc.skeleton.slots[1].id].hitcircle).toMatchObject({ circle: { x: 0, y: 0, radius: 8 } });
    expect(() => s.apply("updateAttachment", { slot: "small", attachment: "hitcircle", props: { circle: { radius: 0 } } })).toThrow(/radius/);
    s.apply("updateAttachment", { slot: "small", attachment: "hitcircle", props: { circle: null, vertices: [0, 0, 10, 0, 0, 10] } });
    expect(s.doc.skeleton.skins[0].attachments[s.doc.skeleton.slots[1].id].hitcircle).not.toHaveProperty("circle");
  });
});

import { describe, expect, it } from "vitest";
import { type Box, alignDeltas } from "../src/align.ts";

const pt = (x: number, y: number): Box => ({ minX: x, minY: y, maxX: x, maxY: y });
const box = (minX: number, minY: number, maxX: number, maxY: number): Box => ({ minX, minY, maxX, maxY });
const moved = (bs: Box[], d: [number, number][]) => bs.map((b, i) => box(b.minX + d[i][0], b.minY + d[i][1], b.maxX + d[i][0], b.maxY + d[i][1]));

describe("alignDeltas", () => {
  const boxes = [box(0, 0, 10, 10), box(30, 5, 50, 45), box(-20, 20, -5, 30)];

  it("lines up left, right and centre edges", () => {
    expect(moved(boxes, alignDeltas(boxes, "left")).map((b) => b.minX)).toEqual([-20, -20, -20]);
    expect(moved(boxes, alignDeltas(boxes, "right")).map((b) => b.maxX)).toEqual([50, 50, 50]);
    expect(moved(boxes, alignDeltas(boxes, "centerX")).map((b) => (b.minX + b.maxX) / 2)).toEqual([15, 15, 15]);
    // Only x moves.
    for (const d of alignDeltas(boxes, "left")) expect(d[1]).toBe(0);
  });

  it("lines up top (max y, y up), bottom and middle", () => {
    expect(moved(boxes, alignDeltas(boxes, "top")).map((b) => b.maxY)).toEqual([45, 45, 45]);
    expect(moved(boxes, alignDeltas(boxes, "bottom")).map((b) => b.minY)).toEqual([0, 0, 0]);
    expect(moved(boxes, alignDeltas(boxes, "centerY")).map((b) => (b.minY + b.maxY) / 2)).toEqual([22.5, 22.5, 22.5]);
  });

  it("spaces centres evenly between the outermost two, keeping their order", () => {
    const pts = [pt(0, 0), pt(100, 3), pt(10, 7), pt(90, 1)];
    const d = alignDeltas(pts, "distributeX");
    const xs = moved(pts, d).map((b) => b.minX);
    expect(xs[0]).toBe(0);
    expect(xs[1]).toBe(100);
    expect(xs[2]).toBeCloseTo(100 / 3);
    expect(xs[3]).toBeCloseTo(200 / 3);
    for (const [, dy] of d) expect(dy).toBe(0);
    const ys = moved(pts, alignDeltas(pts, "distributeY")).map((b) => b.minY);
    // y order 0 (a), 1 (d), 3 (b), 7 (c): a and c stay, d and b take the thirds.
    [0, 14 / 3, 7, 7 / 3].forEach((v, i) => expect(ys[i]).toBeCloseTo(v));
  });

  it("leaves a single item where it is", () => {
    expect(alignDeltas([box(1, 2, 3, 4)], "left")).toEqual([[0, 0]]);
  });
});

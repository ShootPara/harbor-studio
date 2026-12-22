import { describe, expect, it } from "vitest";
import { autoWeightsAt } from "../src/index.ts";

// Two bones along x: a from (0,0) to (10,0), b from (100,0) to (110,0).
const bones = [
  { id: "a", ax: 0, ay: 0, ex: 10, ey: 0 },
  { id: "b", ax: 100, ay: 0, ex: 110, ey: 0 },
];

describe("auto weights reach (maxDistance)", () => {
  it("without a limit every nearest bone shares the weight", () => {
    const w = autoWeightsAt(20, 0, bones, 2, 2);
    expect(w.map((x) => x.id)).toEqual(["a", "b"]);
    expect(w[0].weight + w[1].weight).toBeCloseTo(1, 9);
    expect(w[1].weight).toBeGreaterThan(0);
  });

  it("drops bones farther than the reach, keeping the nearest", () => {
    const w = autoWeightsAt(20, 0, bones, 2, 2, 30);
    expect(w).toEqual([{ id: "a", weight: 1 }]);
    // Midway, both are within reach: shared.
    const mid = autoWeightsAt(55, 0, bones, 2, 2, 50);
    expect(mid.map((x) => x.id).sort()).toEqual(["a", "b"]);
  });

  it("a point out of every bone's reach stays bound to its nearest bone", () => {
    expect(autoWeightsAt(300, 0, bones, 2, 2, 5)).toEqual([{ id: "b", weight: 1 }]);
  });
});

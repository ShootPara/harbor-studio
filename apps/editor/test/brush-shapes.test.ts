import { describe, expect, it } from "vitest";
import { BRUSH_SHAPES, falloff } from "../src/mesh-edit.ts";

describe("brush falloff shapes", () => {
  it("every shape is full at the centre and nothing at or past the edge", () => {
    for (const { value } of BRUSH_SHAPES) {
      expect(falloff(value, 0)).toBe(1);
      expect(falloff(value, 1)).toBe(0);
      expect(falloff(value, 1.5)).toBe(0);
    }
  });
  it("shapes differ in between, in the expected order", () => {
    const at = (s: Parameters<typeof falloff>[0]) => falloff(s, 0.5);
    expect(at("constant")).toBe(1);
    expect(at("dome")).toBeCloseTo(0.75);
    expect(at("linear")).toBeCloseTo(0.5);
    expect(at("smooth")).toBeCloseTo(0.5625);
    expect(at("sharp")).toBeCloseTo(0.25);
  });
});

import { describe, expect, it } from "vitest";
import { type Frame, FrameAccumulator, blendFrames, motionBlurOffsets, motionBlurSettings } from "../src/index.ts";

const px = (...rgba: number[]): Frame => ({ width: 1, height: 1, data: new Uint8ClampedArray(rgba) });

describe("motion blur", () => {
  it("clamps its settings and turns off without samples or shutter", () => {
    expect(motionBlurSettings(undefined)).toBeNull();
    expect(motionBlurSettings({})).toEqual({ samples: 8, shutter: 0.5 });
    expect(motionBlurSettings({ samples: 1 })).toBeNull();
    expect(motionBlurSettings({ shutter: 0 })).toBeNull();
    expect(motionBlurSettings({ samples: 500, shutter: 3 })).toEqual({ samples: 64, shutter: 1 });
  });

  it("spreads samples over the shutter, ending at the frame", () => {
    const four = motionBlurOffsets(10, { samples: 4, shutter: 1 });
    [-0.075, -0.05, -0.025].forEach((x, i) => expect(four[i]).toBeCloseTo(x, 12));
    expect(Object.is(four[3], 0)).toBe(true);
    const o = motionBlurOffsets(30, { samples: 2, shutter: 0.5 });
    expect(o[0]).toBeCloseTo(-1 / 120, 12);
    expect(o[1]).toBe(0);
  });

  it("averages colour by coverage, so transparent samples fade without darkening", () => {
    // Opaque red over transparent black: half alpha, still pure red.
    expect([...blendFrames([px(255, 0, 0, 255), px(0, 0, 0, 0)]).data]).toEqual([255, 0, 0, 128]);
    // Two opaque colours mix evenly.
    expect([...blendFrames([px(255, 0, 0, 255), px(0, 0, 255, 255)]).data]).toEqual([128, 0, 128, 255]);
    // Alpha weights the colour.
    expect([...blendFrames([px(255, 0, 0, 255), px(0, 0, 255, 85)]).data]).toEqual([191, 0, 64, 170]);
    expect([...blendFrames([px(0, 0, 0, 0)]).data]).toEqual([0, 0, 0, 0]);
    expect(() => new FrameAccumulator(2, 1).add(px(1, 1, 1, 1))).toThrow(/differ in size/);
  });
});

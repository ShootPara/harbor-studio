import type { Frame } from "./bytes.ts";

/**
 * Motion blur for image and video exports: each output frame is the average of several renders spread over the time
 * the shutter is open, ending at the frame's own time (so the sharpest edge is where the frame is).
 */
export interface MotionBlur {
  /** Renders averaged per frame, 2..64 (more is smoother and slower). Default 8. */
  samples?: number;
  /** How long the shutter stays open, as a fraction of one frame (0..1; 0.5 is a film camera's 180° shutter). Default 0.5. */
  shutter?: number;
}

/** Clamped settings, or null when blur is off (fewer than 2 samples or no shutter). */
export function motionBlurSettings(b: MotionBlur | null | undefined): { samples: number; shutter: number } | null {
  if (!b) return null;
  const samples = Math.round(Math.min(64, Math.max(1, b.samples ?? 8)));
  const shutter = Math.min(1, Math.max(0, b.shutter ?? 0.5));
  return samples < 2 || shutter <= 0 ? null : { samples, shutter };
}

/**
 * Time offsets (seconds, ≤ 0) of a frame's samples, oldest first; the last is 0. With `samples` n and the shutter open
 * for `shutter / fps` seconds, they are spread evenly over that span.
 */
export function motionBlurOffsets(fps: number, b: { samples: number; shutter: number }): number[] {
  const span = b.shutter / fps;
  return Array.from({ length: b.samples }, (_, k) => span * ((k + 1) / b.samples - 1));
}

/**
 * Average frames of the same size, weighting colour by alpha so transparent samples don't darken the edges: a pixel
 * half covered in the samples comes out at half alpha with the colour of the samples that cover it.
 */
export class FrameAccumulator {
  private sum: Float64Array;
  private count = 0;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.sum = new Float64Array(width * height * 4);
  }
  add(f: Frame) {
    if (f.width !== this.width || f.height !== this.height) throw new Error("Motion blur: frames differ in size");
    const s = this.sum;
    const d = f.data;
    for (let i = 0; i < s.length; i += 4) {
      const a = d[i + 3];
      if (a === 0) continue;
      s[i] += d[i] * a;
      s[i + 1] += d[i + 1] * a;
      s[i + 2] += d[i + 2] * a;
      s[i + 3] += a;
    }
    this.count++;
  }
  /** The average of the frames added so far. */
  result(): Frame {
    const s = this.sum;
    const out = new Uint8ClampedArray(s.length);
    const n = Math.max(1, this.count);
    for (let i = 0; i < s.length; i += 4) {
      const a = s[i + 3];
      if (a === 0) continue;
      out[i] = Math.round(s[i] / a);
      out[i + 1] = Math.round(s[i + 1] / a);
      out[i + 2] = Math.round(s[i + 2] / a);
      out[i + 3] = Math.round(a / n);
    }
    return { width: this.width, height: this.height, data: out };
  }
}

/** Average a list of frames (see FrameAccumulator). */
export function blendFrames(frames: readonly Frame[]): Frame {
  if (!frames.length) throw new Error("Motion blur: no frames");
  const acc = new FrameAccumulator(frames[0].width, frames[0].height);
  for (const f of frames) acc.add(f);
  return acc.result();
}

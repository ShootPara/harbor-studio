import type { Batch } from "@openbone/engine-kit";
import * as Phaser from "phaser";

/** Major version of the Phaser this module was loaded with (3 or 4). */
export const PHASER_MAJOR = Number.parseInt(String((Phaser as { VERSION?: string }).VERSION ?? "3"), 10) || 3;

/** What the WebGL paths need from an OpenBone game object. */
export interface RenderSource {
  alpha: number;
  /** Batches drawn in the last WebGL frame. */
  batches: number;
  /** The batches for the current pose. */
  currentBatches(): Batch[];
  /** Drops text textures the rasteriser no longer uses (call once per frame, before drawing). */
  beginTextFrame(): void;
  /** The WebGL texture to bind for a batch (the renderer's white texture when there is none). */
  glTextureOf(b: Batch, renderer: unknown, pixelsPerUnit: number): unknown;
}

/** The parts of a WebGL renderer both majors have and the blend helper uses. */
interface BlendRenderer {
  gl: WebGLRenderingContext;
  blendModes: unknown[];
  addBlendMode(func: number[], equation: number): number;
  __openboneAdd?: number;
}

/**
 * Phaser blend mode index for each OpenBone blend mode (additive is registered as ONE, ONE like render-webgl).
 * The index is read from `blendModes` rather than taken from `addBlendMode`, whose return value is off by one in
 * Phaser 4.0.
 */
export function blendModes(renderer: unknown): Record<string, number> {
  const r = renderer as BlendRenderer;
  if (r.__openboneAdd === undefined) {
    r.addBlendMode([r.gl.ONE, r.gl.ONE], r.gl.FUNC_ADD);
    r.__openboneAdd = r.blendModes.length - 1;
  }
  return { normal: Phaser.BlendModes.NORMAL, additive: r.__openboneAdd, multiply: Phaser.BlendModes.MULTIPLY, screen: Phaser.BlendModes.SCREEN };
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Straight 0..1 rgb as Phaser's 0xRRGGBB. */
export const packRgb = (r: number, g: number, b: number) =>
  (Math.round(clamp01(r) * 255) << 16) | (Math.round(clamp01(g) * 255) << 8) | Math.round(clamp01(b) * 255);
/** Straight 0..1 rgba as Phaser's packed 0xAARRGGBB vertex colour. */
export const packTint = (r: number, g: number, b: number, a: number) => Phaser.Renderer.WebGL.Utils.getTintAppendFloatAlpha(packRgb(r, g, b), clamp01(a));
/** A dark colour as a packed vertex colour with alpha 255 (the shaders read alpha 0 as "no dark colour"). */
export const packDark = (r: number, g: number, b: number) => (0xff000000 | packRgb(r, g, b)) >>> 0;

/** A 2D affine matrix as Phaser's TransformMatrix stores it. */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/** Skeleton space (y up) → the object's local space (y down) → the matrix's space, rounded when asked. */
export function projector(calc: Affine, round: boolean) {
  return (x: number, y: number): [number, number] => {
    const tx = x * calc.a - y * calc.c + calc.e;
    const ty = x * calc.b - y * calc.d + calc.f;
    return round ? [Math.round(tx), Math.round(ty)] : [tx, ty];
  };
}

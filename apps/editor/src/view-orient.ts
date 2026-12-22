import { createSignal } from "solid-js";

/**
 * Viewport rotation and mirroring, a check for the artist only (nothing in the document changes). The viewport draws
 * as usual in an upright "view space"; every `setTransform` on its canvas is pre-multiplied by `orientation`, and
 * pointer positions are mapped back with `unorient`, so tools work the same however the view is turned.
 */

/** Degrees, clockwise on screen, 0..360. */
export const [viewRotation, setViewRotation] = createSignal(0);
export const [viewFlipped, setViewFlipped] = createSignal(false);
export const viewTurned = () => viewRotation() !== 0 || viewFlipped();

export const ROTATE_STEP = 15;
export function rotateView(deg: number) {
  setViewRotation((r) => (((Math.round(r + deg) % 360) + 360) % 360));
}
export function resetViewOrientation() {
  setViewRotation(0);
  setViewFlipped(false);
}

/** Canvas matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Mat = readonly [number, number, number, number, number, number];

/** Upright view space → screen, turning about (cx, cy): rotation after the mirror (flip is left ↔ right on screen). */
export function orientation(cx: number, cy: number, deg = viewRotation(), flip = viewFlipped()): Mat {
  const t = (deg * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const f = flip ? -1 : 1;
  const a = cos * f;
  const b = sin * f;
  const c = -sin;
  const d = cos;
  return [a, b, c, d, cx - (a * cx + c * cy), cy - (b * cx + d * cy)];
}

export function multiply(p: Mat, t: Mat): Mat {
  return [
    p[0] * t[0] + p[2] * t[1],
    p[1] * t[0] + p[3] * t[1],
    p[0] * t[2] + p[2] * t[3],
    p[1] * t[2] + p[3] * t[3],
    p[0] * t[4] + p[2] * t[5] + p[4],
    p[1] * t[4] + p[3] * t[5] + p[5],
  ];
}

/** Screen point → upright view space. */
export function unorient(m: Mat, x: number, y: number): [number, number] {
  const det = m[0] * m[3] - m[1] * m[2];
  const dx = x - m[4];
  const dy = y - m[5];
  return [(m[3] * dx - m[2] * dy) / det, (m[0] * dy - m[1] * dx) / det];
}

const pres = new WeakMap<CanvasRenderingContext2D, { pre: Mat | null }>();

/**
 * Make every later `setTransform` on `ctx` go through `pre` (device px), or straight through with null. The first
 * call wraps the context's `setTransform`; `save`/`restore` and `transform` keep working since they act on the
 * resulting matrix.
 */
export function setPreTransform(ctx: CanvasRenderingContext2D, pre: Mat | null) {
  let state = pres.get(ctx);
  if (!state) {
    state = { pre: null };
    pres.set(ctx, state);
    const s = state;
    const original = ctx.setTransform.bind(ctx) as (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    ctx.setTransform = ((...args: unknown[]) => {
      let m: Mat;
      if (typeof args[0] === "number") m = args as unknown as Mat;
      else if (args[0]) {
        const x = DOMMatrix.fromMatrix(args[0] as DOMMatrix2DInit);
        m = [x.a, x.b, x.c, x.d, x.e, x.f];
      } else m = [1, 0, 0, 1, 0, 0];
      const r = s.pre ? multiply(s.pre, m) : m;
      original(r[0], r[1], r[2], r[3], r[4], r[5]);
    }) as CanvasRenderingContext2D["setTransform"];
  }
  state.pre = pre;
}

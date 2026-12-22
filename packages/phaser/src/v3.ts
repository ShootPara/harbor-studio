/**
 * Phaser 3 WebGL path: OpenBone's batches streamed into Phaser's MultiPipeline, with a MultiPipeline subclass for
 * the two-colour tint. Phaser 4 has no pipelines; see v4.ts.
 */
import type { ClipRegion } from "@openbone/runtime";
import * as Phaser from "phaser";
import { type Affine, type RenderSource, blendModes, packDark, packTint, projector } from "./common.ts";

/** Pipeline key of the two-colour tint pipeline (registered on the renderer the first time a dark batch is drawn). */
export const DARK_PIPELINE = "OpenBoneTwoColorPipeline";

const DARK_VERT = `
#define SHADER_NAME OPENBONE_TWO_COLOR_VS
precision mediump float;
uniform mat4 uProjectionMatrix;
uniform vec2 uResolution;
attribute vec2 inPosition;
attribute vec2 inTexCoord;
attribute float inTexId;
attribute float inTintEffect;
attribute vec4 inTint;
attribute vec4 inDark;
varying vec2 outTexCoord;
varying float outTexId;
varying float outTintEffect;
varying vec4 outTint;
varying vec4 outDark;
void main() {
  gl_Position = uProjectionMatrix * vec4(inPosition, 1.0, 1.0);
  outTexCoord = inTexCoord;
  outTexId = inTexId;
  outTint = inTint;
  outTintEffect = inTintEffect;
  outDark = inDark;
}`;

// Same texture selection as Phaser's MultiPipeline (%count% / %forloop%), then render-webgl's two-colour tint on the
// premultiplied texel: rgb = dark × (a - rgb) + light × rgb, all × light alpha. Colours are packed like Phaser's
// tint (0xRRGGBB little-endian), hence .bgr.
const DARK_FRAG = `
#define SHADER_NAME OPENBONE_TWO_COLOR_FS
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uMainSampler[%count%];
varying vec2 outTexCoord;
varying float outTexId;
varying float outTintEffect;
varying vec4 outTint;
varying vec4 outDark;
void main() {
  vec4 texture;
  %forloop%
  float a = outTint.a;
  gl_FragColor = vec4((outDark.bgr * (texture.a - texture.rgb) + outTint.bgr * texture.rgb) * a, texture.a * a);
}`;

/** The parts of Phaser 3's MultiPipeline used here. */
export interface MultiPipelineLike {
  flush(): unknown;
  setTexture2D(texture?: unknown): number;
  shouldFlush(amount?: number): boolean;
  batchVert(x: number, y: number, u: number, v: number, unit: number, tintEffect: number | boolean, tint: number): void;
}

/** Phaser 3's MultiPipeline with a second packed colour per vertex (the dark colour). */
export interface TwoColorPipeline extends MultiPipelineLike {
  /** Like batchVert (tint effect 0), plus the dark colour packed as 0xRRGGBB. */
  batchDarkVert(x: number, y: number, u: number, v: number, unit: number, tint: number, dark: number): void;
}

/** MultiPipeline's internals that batchDarkVert writes to. */
interface MultiPipelineInternals extends MultiPipelineLike {
  vertexViewF32: Float32Array;
  vertexViewU32: Uint32Array;
  vertexCount: number;
  currentShader: { vertexComponentCount: number };
  currentBatch: { start: number; count: number } | null;
}

/** The parts of Phaser 3's WebGLRenderer used here (typed locally so this file also compiles against Phaser 4). */
interface V3Renderer {
  gl: WebGLRenderingContext;
  game: Phaser.Game;
  whiteTexture: unknown;
  setBlendMode(mode: number): unknown;
  pipelines: {
    has(key: string): boolean;
    get(key: string): unknown;
    add(key: string, pipeline: unknown): unknown;
    set(pipeline: unknown, gameObject?: unknown): unknown;
    preBatch(gameObject: unknown): unknown;
    postBatch(gameObject: unknown): unknown;
  };
}

type MultiPipelineClass = new (config: object) => MultiPipelineInternals;
let TwoColorPipelineClass: (new (game: Phaser.Game) => TwoColorPipeline) | null = null;

/** The pipeline class, defined on first use (so importing this module does not need Phaser's WebGL renderer). */
function twoColorPipelineClass() {
  const WebGL = Phaser.Renderer.WebGL as unknown as { Pipelines: { MultiPipeline: MultiPipelineClass }; UNSIGNED_BYTE: unknown };
  return (TwoColorPipelineClass ??= class extends WebGL.Pipelines.MultiPipeline implements TwoColorPipeline {
    constructor(game: Phaser.Game) {
      super({
        game,
        name: DARK_PIPELINE,
        vertShader: DARK_VERT,
        fragShader: DARK_FRAG,
        attributes: [
          { name: "inPosition", size: 2 },
          { name: "inTexCoord", size: 2 },
          { name: "inTexId" },
          { name: "inTintEffect" },
          { name: "inTint", size: 4, type: WebGL.UNSIGNED_BYTE, normalized: true },
          { name: "inDark", size: 4, type: WebGL.UNSIGNED_BYTE, normalized: true },
        ],
      });
    }
    batchDarkVert(x: number, y: number, u: number, v: number, unit: number, tint: number, dark: number) {
      const f32 = this.vertexViewF32;
      const u32 = this.vertexViewU32;
      let o = this.vertexCount * this.currentShader.vertexComponentCount - 1;
      f32[++o] = x;
      f32[++o] = y;
      f32[++o] = u;
      f32[++o] = v;
      f32[++o] = unit;
      f32[++o] = 0;
      u32[++o] = tint;
      u32[++o] = dark;
      this.vertexCount++;
      const batch = this.currentBatch!; // set by setTexture2D before any vertex
      batch.count = this.vertexCount - batch.start;
    }
  });
}

/** The renderer's two-colour pipeline, added the first time it is needed (Phaser 3 only). */
export function twoColorPipeline(renderer: unknown): TwoColorPipeline {
  const pm = (renderer as V3Renderer).pipelines;
  if (pm.has(DARK_PIPELINE)) return pm.get(DARK_PIPELINE) as TwoColorPipeline;
  return pm.add(DARK_PIPELINE, new (twoColorPipelineClass())((renderer as V3Renderer).game)) as TwoColorPipeline;
}

/** Draw an OpenBone object with Phaser 3's WebGL renderer. */
export function renderWebGL3(
  renderer: unknown,
  src: RenderSource & Phaser.GameObjects.GameObject & { pipeline?: unknown },
  camera: Phaser.Cameras.Scene2D.Camera,
  parentMatrix?: Phaser.GameObjects.Components.TransformMatrix,
) {
  const r = renderer as V3Renderer;
  camera.addToRenderList(src);
  const plain = r.pipelines.set(src.pipeline, src) as MultiPipelineLike;
  let pipeline = plain;
  const calc: Affine = Phaser.GameObjects.GetCalcMatrix(src, camera, parentMatrix).calc;
  const gl = r.gl;
  const modes = blendModes(r);
  const alpha = camera.alpha * src.alpha;
  const pos = projector(calc, camera.roundPixels);
  const ppu = Math.sqrt(Math.abs(calc.a * calc.d - calc.b * calc.c));
  const batches = src.currentBatches();
  src.beginTextFrame();
  pipeline.flush();
  r.pipelines.preBatch(src);
  // Dark batches go through the two-colour pipeline; switching flushes the other one.
  const use = (p: MultiPipelineLike) => {
    if (p !== pipeline) pipeline = r.pipelines.set(p, src) as MultiPipelineLike;
  };
  let clip: ClipRegion | undefined;
  const vert = (x: number, y: number, u: number, v: number, unit: number, cr: number, cg: number, cb: number, ca: number) => {
    const [tx, ty] = pos(x, y);
    pipeline.batchVert(tx, ty, u, v, unit, 0, packTint(cr, cg, cb, ca * alpha));
  };
  for (const b of batches) {
    if (b.clip !== clip) {
      use(plain);
      pipeline.flush();
      clip = b.clip;
      if (clip) {
        gl.enable(gl.STENCIL_TEST);
        gl.clearStencil(0);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.stencilMask(0xff);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        gl.colorMask(false, false, false, false);
        const unit = pipeline.setTexture2D(r.whiteTexture);
        const p = clip.polygon;
        for (const i of clip.indices) vert(p[i * 2], p[i * 2 + 1], 1, 1, unit, 1, 1, 1, 1);
        pipeline.flush();
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.EQUAL, clip.inverse ? 0 : 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      } else gl.disable(gl.STENCIL_TEST);
    }
    const dark = b.dark;
    const two = dark ? twoColorPipeline(r) : null;
    use(two ?? plain);
    r.setBlendMode(modes[b.blend] ?? Phaser.BlendModes.NORMAL);
    const tex = src.glTextureOf(b, r, ppu);
    let unit = pipeline.setTexture2D(tex);
    const { vertices: p, uvs, colors: c, indices } = b;
    for (let k = 0; k < indices.length; k += 3) {
      if (pipeline.shouldFlush(3)) {
        pipeline.flush();
        unit = pipeline.setTexture2D(tex);
      }
      for (let j = 0; j < 3; j++) {
        const i = indices[k + j];
        if (two) {
          const [tx, ty] = pos(p[i * 2], p[i * 2 + 1]);
          const t = packTint(c[i * 4], c[i * 4 + 1], c[i * 4 + 2], c[i * 4 + 3] * alpha);
          two.batchDarkVert(tx, ty, uvs[i * 2], uvs[i * 2 + 1], unit, t, packDark(dark![i * 3], dark![i * 3 + 1], dark![i * 3 + 2]));
        } else vert(p[i * 2], p[i * 2 + 1], uvs[i * 2], uvs[i * 2 + 1], unit, c[i * 4], c[i * 4 + 1], c[i * 4 + 2], c[i * 4 + 3]);
      }
    }
  }
  use(plain);
  pipeline.flush();
  if (clip) gl.disable(gl.STENCIL_TEST);
  r.setBlendMode(Phaser.BlendModes.NORMAL);
  src.batches = batches.length;
  r.pipelines.postBatch(src);
}

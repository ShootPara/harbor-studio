/**
 * The few parts of Phaser 4 the OpenBone plugin touches, enough to run it in Node (vi.mock("phaser")). Shapes follow
 * Phaser 4.3's source: GameObject adds `renderWebGL` as its first render step, BatchHandler sizes its vertex buffer
 * from the layout and asks the subclass for the index buffer, and nodes batch until the manager finishes them.
 */
import * as V3 from "./phaser-stub.ts";

export const VERSION = "4.3.0";

class GameObject {
  active = true;
  _renderSteps: unknown[] | null = null;
  constructor(
    public scene: unknown,
    public type: string,
  ) {
    const self = this as unknown as { addRenderStep?: (fn: unknown) => void; renderWebGL: unknown };
    self.addRenderStep?.(self.renderWebGL);
  }
  destroy() {}
}

type StepFn = (renderer: unknown, obj: unknown, ctx: unknown, parent: unknown, step: number, list: unknown[], index: number) => void;
const RenderSteps = {
  _renderSteps: null,
  renderWebGLStep(renderer: unknown, gameObject: { _renderSteps: StepFn[] }, ctx: unknown, parentMatrix?: unknown, renderStep = 0) {
    // Called without `this`, like Phaser.
    const fn = gameObject._renderSteps[renderStep];
    fn?.(renderer, gameObject, ctx, parentMatrix, renderStep, [gameObject], 0);
  },
  addRenderStep(this: { _renderSteps: unknown[] | null }, fn: unknown) {
    (this._renderSteps ??= []).push(fn);
    return this;
  },
};

// Phaser 4 has no Pipeline component; it has RenderSteps.
const { Pipeline: _pipeline, ...components } = V3.GameObjects.Components;
const Components = { ...components, RenderSteps };

export const Loader = V3.Loader;
export const GameObjects = { GameObject, Components, GetCalcMatrix: V3.GameObjects.GetCalcMatrix };
export const BlendModes = V3.BlendModes;

const SIZES: Record<string, number> = { FLOAT: 4, UNSIGNED_BYTE: 1 };

/** BatchHandlerQuad: vertex storage, texture units and batching, without GL. */
class BatchHandlerQuad {
  name: string;
  config: { verticesPerInstance: number; indicesPerInstance: number; vertexBufferLayout: { layout: { name: string; size?: number; type?: string }[] }; shaderAdditions: { name: string; tags?: string[] }[] };
  instanceCount = 0;
  instancesPerBatch = 50; // small, so tests cross a batch boundary
  floatsPerInstance: number;
  indices: Uint16Array;
  vertexBufferLayout: { buffer: { viewF32: Float32Array; viewU32: Uint32Array } };
  currentBatchEntry = { start: 0, count: 0, unit: 0, texture: [] as unknown[] };
  batchEntries: (typeof this.currentBatchEntry)[] = [];
  _renderOptionsChanged = false;
  renderOptions = { multiTexturing: false, lighting: false, smoothPixelArt: false, alphaStrategy: "keep" as unknown };
  constructor(
    public manager: { onRun(node: BatchHandlerQuad, ctx: unknown): void; setCurrentBatchNode(node: unknown, ctx: unknown): void },
    config: BatchHandlerQuad["config"] & { name: string },
  ) {
    this.name = config.name;
    this.config = config;
    // Like WebGLVertexBufferLayoutWrapper: each attribute takes size × its type's bytes, padded to 4 bytes.
    const bytes = config.vertexBufferLayout.layout.reduce((n, a) => n + Math.ceil(((a.size ?? 1) * SIZES[a.type ?? "FLOAT"]) / 4) * 4, 0);
    this.floatsPerInstance = (bytes / 4) * config.verticesPerInstance;
    const buf = new ArrayBuffer(this.floatsPerInstance * 4 * this.instancesPerBatch);
    this.vertexBufferLayout = { buffer: { viewF32: new Float32Array(buf), viewU32: new Uint32Array(buf) } };
    this.indices = new Uint16Array((this as unknown as { _generateElementIndices(n: number): ArrayBuffer })._generateElementIndices(this.instancesPerBatch));
  }
  updateRenderOptions(o: { multiTexturing: boolean; lighting: boolean; smoothPixelArt: boolean; alphaStrategy: unknown }) {
    const r = this.renderOptions;
    this._renderOptionsChanged = o.multiTexturing !== r.multiTexturing || o.lighting !== r.lighting || o.smoothPixelArt !== r.smoothPixelArt || o.alphaStrategy !== r.alphaStrategy;
    if (this._renderOptionsChanged) Object.assign(r, o);
  }
  updateShaderConfig() {}
  batchTextures(glTexture: unknown) {
    const e = this.currentBatchEntry;
    const i = e.texture.indexOf(glTexture);
    if (i >= 0) return i;
    if (e.texture.length === 8) {
      this.batchEntries.push(e);
      this.currentBatchEntry = { start: this.instanceCount, count: 0, unit: 0, texture: [] };
    }
    this.currentBatchEntry.texture.push(glTexture);
    return this.currentBatchEntry.texture.length - 1;
  }
  run(ctx: unknown) {
    if (this.instanceCount === 0) return;
    if (this.currentBatchEntry.count) this.batchEntries.push(this.currentBatchEntry);
    this.manager.onRun(this, ctx);
    this.instanceCount = 0;
    this.batchEntries = [];
    this.currentBatchEntry = { start: 0, count: 0, unit: 0, texture: [] };
  }
}

const ShaderAdditionMakers = {
  MakeGetTexCoordOut: () => ({ name: "TexCoordOut", tags: ["TEXCOORD"] }),
  MakeDefineTexCount: (n: number) => ({ name: `${n}TexCount`, tags: ["TexCount"] }),
  MakeGetTexture: (n = 1) => ({ name: `GetTexture${n}`, tags: ["TEXTURE"] }),
};

export const Renderer = {
  WebGL: {
    Utils: V3.Renderer.WebGL.Utils,
    RenderNodes: { BatchHandlerQuad },
    ShaderAdditionMakers,
  },
  Canvas: V3.Renderer.Canvas,
};
export const Plugins = V3.Plugins;

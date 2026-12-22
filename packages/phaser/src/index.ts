import { type OpenBoneDocument, parseDocument, premultipliedTextures, textureSamplings } from "@openbone/core";
import {
  type Batch,
  type DriverOptions,
  type InputValue,
  OpenBoneDriver,
  TextRasterizer,
  buildBatches,
  folderOf,
  particleDotCanvas,
  resolveAssetUrl,
  textureRequests,
} from "@openbone/engine-kit";
import { CanvasRenderer, straightAlphaCopy } from "@openbone/render-canvas";
import { PARTICLE_DOT_TEXTURE, type ScriptHost, loadDocumentFonts } from "@openbone/runtime";
import * as Phaser from "phaser";
import { PHASER_MAJOR, type RenderSource } from "./common.ts";
import { renderWebGL3 } from "./v3.ts";
import { type DrawingContextLike, renderWebGL4 } from "./v4.ts";

export type { DriverOptions, InputValue } from "@openbone/engine-kit";

/** What `this.load.openbone(key, url)` leaves in the cache. */
export interface OpenBoneCacheEntry {
  doc: OpenBoneDocument;
  baseUrl: string;
  /** Phaser texture key per image / atlas page id. */
  textureKeys: Map<string, string>;
  /** Shared script sandbox, created while loading when the document has scripts. */
  scriptHost?: ScriptHost;
}

export interface OpenBoneFileConfig {
  /** Base URL for relative image and audio paths (default: the document's folder). */
  baseUrl?: string;
  /** Map an image path from the document to the URL to load. */
  resolveImageUrl?: (src: string) => string;
  /** Atlas per skin: load only the pages these skins need (names or ids; null = the shared pages). Default: every page. */
  skins?: readonly (string | null)[];
  /** Load the QuickJS sandbox for documents with scripts (default true). */
  scripts?: boolean;
  xhrSettings?: Phaser.Types.Loader.XHRSettingsObject;
}

/** Cache name used for loaded documents (`this.cache.custom.openbone`). */
export const CACHE_KEY = "openbone";

/** Texture key Phaser stores an image or atlas page under. */
export const textureKey = (fileKey: string, id: string) => `openbone:${fileKey}:${id}`;

/** Loader file type: fetches a .obone / .obonb document, then queues its images (or atlas pages) as Phaser textures. */
export class OpenBoneFile extends Phaser.Loader.File {
  private opts: OpenBoneFileConfig;

  constructor(loader: Phaser.Loader.LoaderPlugin, key: string, url: string, opts: OpenBoneFileConfig = {}) {
    super(loader, {
      type: "openbone",
      cache: loader.cacheManager.custom[CACHE_KEY] ?? loader.cacheManager.addCustom(CACHE_KEY),
      extension: "obone",
      responseType: "arraybuffer",
      key,
      url,
      xhrSettings: opts.xhrSettings,
    } as Phaser.Types.Loader.FileConfig);
    this.opts = opts;
  }

  override onProcess() {
    this.state = Phaser.Loader.FILE_PROCESSING;
    void this.process();
  }

  private async process() {
    try {
      const doc = parseDocument(new Uint8Array(this.xhrLoader!.response as ArrayBuffer));
      const baseUrl = this.opts.baseUrl ?? folderOf(this.src);
      const textureKeys = new Map<string, string>();
      const textures = this.loader.textureManager;
      for (const req of textureRequests(doc, baseUrl, this.opts.resolveImageUrl, this.opts.skins)) {
        const key = textureKey(this.key, req.id);
        textureKeys.set(req.id, key);
        // Queued while the loader runs: it finishes only after these images too.
        if (!textures.exists(key)) this.loader.image(key, req.url);
      }
      // The document's own fonts, before the file counts as loaded, so text draws with them from the first frame.
      await loadDocumentFonts(doc, (f) => resolveAssetUrl(f.src, baseUrl));
      let scriptHost: ScriptHost | undefined;
      if (this.opts.scripts !== false && doc.scripts.length) {
        const { createQuickJsHost } = await import("@openbone/scripting");
        scriptHost = await createQuickJsHost();
      }
      this.data = { doc, baseUrl, textureKeys, scriptHost } satisfies OpenBoneCacheEntry;
      this.onProcessComplete();
    } catch (e) {
      console.error(`OpenBone: could not read ${this.src}`, e);
      this.onProcessError();
    }
  }
}

export interface OpenBoneObjectOptions extends DriverOptions {
  /** Route the scene's pointer events to the state machine's listeners (default true). */
  interactive?: boolean;
}

export { DARK_PIPELINE, type MultiPipelineLike, type TwoColorPipeline, twoColorPipeline } from "./v3.ts";
export { type DrawingContextLike, type OpenBoneBatchHandler, RENDER_NODE, openBoneBatchHandler, openBoneBatchHandlerClass } from "./v4.ts";
export { PHASER_MAJOR };

/** Phaser's component mixins (runtime objects; the typings only describe them as interfaces). */
const Components = Phaser.GameObjects.Components as unknown as Record<string, Record<string, unknown>>;

/**
 * Copy Phaser components onto a class prototype, like Phaser.Class.mixin (which the ESM build does not export):
 * `{ get, set }` objects become accessors, everything else is copied.
 */
function mixin(ctor: { prototype: object }, mixins: Record<string, unknown>[]) {
  for (const m of mixins)
    for (const k of Object.keys(m)) {
      const v = m[k] as { get?: unknown; set?: unknown } | undefined;
      if (v && typeof v === "object" && (typeof v.get === "function" || typeof v.set === "function"))
        Object.defineProperty(ctor.prototype, k, { enumerable: true, configurable: true, ...(v as PropertyDescriptor) });
      else (ctor.prototype as Record<string, unknown>)[k] = v;
    }
}

/**
 * An OpenBone document as a Phaser GameObject (Phaser 3.60+ and Phaser 4). The skeleton origin sits at the object's
 * x/y; skeleton units are pixels at scale 1 (y down, like Phaser). WebGL: render-webgl's batches go through Phaser's
 * MultiPipeline on Phaser 3 and through the `OpenBoneBatchHandler` render node on Phaser 4 (clipping masks use the
 * stencil buffer). Canvas: drawn by @openbone/render-canvas.
 */
export class OpenBoneGameObject extends Phaser.GameObjects.GameObject implements RenderSource {
  readonly driver: OpenBoneDriver;
  readonly entry: OpenBoneCacheEntry;
  private text = new TextRasterizer();
  private textTextures = new Map<string, { key: string; version: number }>();
  private canvasRenderer: CanvasRenderer | null = null;
  /** Texture keys already turned from premultiplied to straight alpha (shared by every object of a game). */
  private static straightened = new WeakMap<object, Set<string>>();
  private pma: Set<string> | null = null;
  /** Texture keys whose filter mode was already set from the atlas metadata. */
  private static filtered = new WeakMap<object, Set<string>>();

  /**
   * Phaser only has one filter mode per texture (nearest or linear, for both minifying and magnifying) and no
   * per-texture wrap or mipmap setting: an atlas asking for nearest magnification gets NEAREST, everything else
   * stays LINEAR, and wrap / mipmaps are left to Phaser (clamped, no mipmaps unless the game config enables them).
   */
  private applyFilter(id: string, key: string) {
    const textures = this.scene.sys.textures;
    let done = OpenBoneGameObject.filtered.get(textures);
    if (!done) OpenBoneGameObject.filtered.set(textures, (done = new Set()));
    if (done.has(key)) return;
    done.add(key);
    const s = textureSamplings(this.entry.doc).get(id);
    if (s?.mag === "nearest") textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
  }

  /**
   * Phaser key of an image / atlas page id. Premultiplied atlas pages are replaced once by straight-alpha copies:
   * Phaser premultiplies textures on upload and its canvas renderer expects straight alpha.
   */
  textureKeyOf(id: string): string | undefined {
    const key = this.straightKeyOf(id);
    if (key && this.scene.sys.textures.exists(key)) this.applyFilter(id, key);
    return key;
  }

  private straightKeyOf(id: string): string | undefined {
    const key = this.entry.textureKeys.get(id);
    const textures = this.scene.sys.textures;
    this.pma ??= premultipliedTextures(this.entry.doc);
    if (!key || !this.pma.has(id) || !textures.exists(key)) return key;
    let done = OpenBoneGameObject.straightened.get(textures);
    if (!done) OpenBoneGameObject.straightened.set(textures, (done = new Set()));
    if (!done.has(key)) {
      done.add(key);
      const c = straightAlphaCopy(textures.get(key).getSourceImage() as CanvasImageSource, (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h }) as never);
      if (c) {
        textures.remove(key);
        textures.addCanvas(key, c as HTMLCanvasElement);
        OpenBoneGameObject.filtered.get(textures)?.delete(key);
      }
    }
    return key;
  }
  private static uid = 0;
  private readonly uid = ++OpenBoneGameObject.uid;
  private unbindPointer: (() => void) | null = null;
  /** True while paused: time stands still (the pose is still drawn). */
  paused = false;
  /** Batches drawn in the last WebGL frame. */
  batches = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, entry: OpenBoneCacheEntry, opts: OpenBoneObjectOptions = {}) {
    super(scene, "OpenBone");
    this.entry = entry;
    const sound = scene.sound as Partial<Phaser.Sound.WebAudioSoundManager>;
    this.driver = OpenBoneDriver.createSync(entry.doc, entry.baseUrl, {
      audioContext: sound.context,
      ...opts,
      scripts: opts.scripts ?? entry.scriptHost ?? "none",
    });
    this.setPosition(x, y);
    // Phaser 3's Pipeline component; Phaser 4 draws through render steps instead.
    (this as { initPipeline?: () => void }).initPipeline?.();
    const d = entry.doc;
    this.setSize(d.width, d.height);
    if (opts.interactive !== false && d.stateMachines.length) this.bindPointer();
  }

  // ---- runtime API ----
  get instance() {
    return this.driver.instance;
  }
  get skeleton() {
    return this.driver.skeleton;
  }
  get stateMachine() {
    return this.driver.stateMachine;
  }
  get speed() {
    return this.driver.speed;
  }
  set speed(v: number) {
    this.driver.speed = v;
  }
  setInput(name: string, value: InputValue) {
    this.driver.setInput(name, value);
    return this;
  }
  getInput(name: string) {
    return this.driver.getInput(name);
  }
  fire(name: string) {
    this.driver.fire(name);
    return this;
  }
  setText(slot: string, text: string | null) {
    this.driver.setText(slot, text);
    return this;
  }
  setSkin(name: string | null) {
    this.driver.setSkin(name);
    return this;
  }
  play(animation: string, loop = true) {
    this.driver.play(animation, loop);
    return this;
  }
  useStateMachine(name?: string) {
    return this.driver.useStateMachine(name);
  }
  /** Listen to "event", "stateChange" or "audio" from the runtime; returns an unsubscribe function. */
  onOpenBone: OpenBoneDriver["on"] = (name, fn) => this.driver.on(name, fn);
  pause() {
    this.paused = true;
    this.driver.pause();
    return this;
  }
  resume() {
    this.paused = false;
    this.driver.resume();
    return this;
  }

  /** Phaser world coordinates (e.g. `camera.getWorldPoint(pointer.x, pointer.y)`) to skeleton space (y up). */
  worldToSkeleton(x: number, y: number): [number, number] {
    const p = this.getWorldTransformMatrix().applyInverse(x, y);
    return [p.x, -p.y];
  }

  /** Skeleton space (y up) to Phaser world coordinates. */
  skeletonToWorld(x: number, y: number): { x: number; y: number } {
    const p = this.getWorldTransformMatrix().transformPoint(x, -y);
    return { x: p.x, y: p.y };
  }

  /** The active bounding boxes (skeleton space): `obj.boundingBoxes().containsPoint(...obj.worldToSkeleton(wx, wy))`. */
  boundingBoxes() {
    return this.driver.boundingBoxes();
  }

  /** The artboard rectangle in the object's local space (y down). */
  get artboard() {
    const d = this.entry.doc;
    return { x: -d.originX, y: -d.originY, width: d.width, height: d.height };
  }

  // ---- Phaser lifecycle ----
  override addedToScene() {
    this.scene.sys.updateList.add(this);
  }
  override removedFromScene() {
    this.scene.sys.updateList.remove(this);
  }
  preUpdate(_time: number, delta: number) {
    if (!this.paused) this.driver.advance(delta / 1000);
  }

  override destroy(fromScene?: boolean) {
    this.unbindPointer?.();
    this.driver.dispose();
    for (const t of this.textTextures.values()) this.scene?.textures.remove(t.key);
    super.destroy(fromScene);
  }

  /** Scene pointer → skeleton space; only points over the artboard reach the state machine. */
  private bindPointer() {
    const input = this.scene.input;
    const send = (type: "down" | "up" | "move") => (pointer: Phaser.Input.Pointer) => {
      if (!this.active || !this.visible) return;
      const cam = pointer.camera ?? this.scene.cameras.main;
      const world = cam.getWorldPoint(pointer.x, pointer.y);
      const p = this.getWorldTransformMatrix().applyInverse(world.x, world.y);
      const a = this.artboard;
      const inside = p.x >= a.x && p.y >= a.y && p.x <= a.x + a.width && p.y <= a.y + a.height;
      if (!inside) return type === "move" ? this.driver.pointerLeave() : undefined;
      this.driver.pointer(type, p.x, -p.y);
    };
    const down = send("down");
    const up = send("up");
    const move = send("move");
    input.on("pointerdown", down);
    input.on("pointerup", up);
    input.on("pointermove", move);
    this.unbindPointer = () => {
      input.off("pointerdown", down);
      input.off("pointerup", up);
      input.off("pointermove", move);
    };
  }

  // ---- WebGL ----
  /** @internal The WebGL texture for a batch (text and particle textures are made here). */
  glTextureOf(b: Batch, renderer: unknown, pixelsPerUnit: number): unknown {
    const white = (renderer as { whiteTexture: unknown }).whiteTexture;
    const textures = this.scene.sys.textures;
    if (b.text) {
      const r = this.text.get(b.text.id, b.text.draw, pixelsPerUnit);
      if (!r) return white;
      let e = this.textTextures.get(b.text.id);
      if (!e || e.version !== r.version) {
        const key = `openbone:text:${this.uid}:${b.text.id}`;
        if (textures.exists(key)) textures.remove(key);
        textures.addCanvas(key, r.canvas as HTMLCanvasElement);
        e = { key, version: r.version };
        this.textTextures.set(b.text.id, e);
      }
      return textures.get(e.key).source[0].glTexture ?? white;
    }
    if (!b.texture) return white;
    if (b.texture === PARTICLE_DOT_TEXTURE) {
      const key = "openbone:particle-dot";
      if (!textures.exists(key)) {
        const c = particleDotCanvas();
        if (!c) return white;
        textures.addCanvas(key, c as HTMLCanvasElement);
      }
      return textures.get(key).source[0].glTexture ?? white;
    }
    const key = this.textureKeyOf(b.texture);
    return (key && textures.exists(key) && textures.get(key).source[0].glTexture) || white;
  }

  /** The batches for the current pose (exactly render-webgl's). */
  currentBatches(): Batch[] {
    const textures = this.scene.sys.textures;
    return buildBatches(this.driver.instance.drawList(), {
      hasTexture: (id) => {
        if (id === PARTICLE_DOT_TEXTURE) return true;
        const key = this.textureKeyOf(id);
        return !!key && textures.exists(key);
      },
    });
  }

  /** @internal Drops the text textures the rasteriser stopped using. */
  beginTextFrame() {
    const textures = this.scene.sys.textures;
    for (const id of this.text.nextFrame()) {
      const t = this.textTextures.get(id);
      if (t && textures.exists(t.key)) textures.remove(t.key);
      this.textTextures.delete(id);
    }
  }

  /**
   * WebGL rendering. Phaser 3 calls it as `(renderer, src, camera, parentMatrix)`; Phaser 4 runs it as a render step,
   * `(renderer, src, drawingContext, parentMatrix, ...)`, without `this`.
   */
  renderWebGL(
    renderer: Phaser.Renderer.WebGL.WebGLRenderer,
    src: OpenBoneGameObject,
    cameraOrContext: Phaser.Cameras.Scene2D.Camera | DrawingContextLike,
    parentMatrix?: Phaser.GameObjects.Components.TransformMatrix,
  ) {
    if (PHASER_MAJOR >= 4) renderWebGL4(renderer, src, cameraOrContext as DrawingContextLike, parentMatrix);
    else renderWebGL3(renderer, src, cameraOrContext as Phaser.Cameras.Scene2D.Camera, parentMatrix);
  }

  // ---- Canvas ----
  renderCanvas(renderer: Phaser.Renderer.Canvas.CanvasRenderer, src: OpenBoneGameObject, camera: Phaser.Cameras.Scene2D.Camera, parentMatrix?: Phaser.GameObjects.Components.TransformMatrix) {
    camera.addToRenderList(src);
    const ctx = renderer.currentContext;
    ctx.save();
    if (!Phaser.Renderer.Canvas.SetTransform(renderer, ctx, src, camera, parentMatrix)) {
      ctx.restore();
      return;
    }
    // render-canvas sets absolute transforms; compose them with the object's so it draws in local space.
    const base = ctx.getTransform();
    const local = new Proxy(ctx, {
      get(t, k) {
        if (k === "setTransform")
          return (a: number, b: number, c: number, d: number, e: number, f: number) => t.setTransform(base.multiply(new DOMMatrix([a, b, c, d, e, f])));
        if (k === "resetTransform") return () => t.setTransform(base);
        const v = Reflect.get(t, k, t);
        return typeof v === "function" ? v.bind(t) : v;
      },
      set: (t, k, v) => Reflect.set(t, k, v, t),
    });
    const textures = src.scene.sys.textures;
    if (!src.canvasRenderer) {
      src.canvasRenderer = new CanvasRenderer(local, (id) => {
        const key = src.textureKeyOf(id);
        return key && textures.exists(key) ? (textures.get(key).getSourceImage() as CanvasImageSource) : null;
      });
      // textureKeyOf already hands out straight-alpha copies of premultiplied pages.
      src.canvasRenderer.convertPremultiplied = false;
    }
    src.canvasRenderer.ctx = local;
    const d = src.entry.doc;
    src.canvasRenderer.render(src.driver.skeleton, { view: { x: -d.originX, y: -d.originY, zoom: 1 }, clear: false });
    ctx.restore();
  }
}

// Pipeline is Phaser 3's (its type is left out so the typings also hold with Phaser 4); RenderSteps is Phaser 4's.
export interface OpenBoneGameObject
  extends Phaser.GameObjects.Components.Alpha,
    Phaser.GameObjects.Components.BlendMode,
    Phaser.GameObjects.Components.ComputedSize,
    Phaser.GameObjects.Components.Depth,
    Phaser.GameObjects.Components.ScrollFactor,
    Phaser.GameObjects.Components.Transform,
    Phaser.GameObjects.Components.Visible {}

mixin(
  OpenBoneGameObject,
  [
    "Alpha",
    // The object's own blend mode is what Phaser sets before rendering it; slots then set theirs per batch.
    "BlendMode",
    "ComputedSize",
    "Depth",
    "Pipeline",
    "RenderSteps",
    "ScrollFactor",
    "Transform",
    "Visible",
  ].flatMap((name) => (Components[name] ? [Components[name]] : [])),
);

/**
 * Scene plugin. Registers `this.load.openbone(key, url, config?)` and `this.add.openbone(x, y, key, options?)`.
 *
 * ```ts
 * new Phaser.Game({ plugins: { scene: [{ key: "OpenBonePlugin", plugin: OpenBonePlugin, mapping: "openbone" }] } });
 * ```
 */
export class OpenBonePlugin extends Phaser.Plugins.ScenePlugin {
  constructor(scene: Phaser.Scene, pluginManager: Phaser.Plugins.PluginManager, pluginKey: string) {
    super(scene, pluginManager, pluginKey);
    pluginManager.registerFileType(
      "openbone",
      function (this: Phaser.Loader.LoaderPlugin, key: string, url: string, config?: OpenBoneFileConfig) {
        this.addFile(new OpenBoneFile(this, key, url, config));
        return this;
      },
      scene,
    );
    pluginManager.registerGameObject("openbone", function (this: Phaser.GameObjects.GameObjectFactory, x: number, y: number, key: string, opts?: OpenBoneObjectOptions) {
      const entry = this.scene.cache.custom[CACHE_KEY]?.get(key) as OpenBoneCacheEntry | undefined;
      if (!entry) throw new Error(`OpenBone: "${key}" is not loaded (this.load.openbone("${key}", url) in preload)`);
      return this.displayList.add(new OpenBoneGameObject(this.scene, x, y, entry, opts));
    });
  }

  /** The cached document for a key loaded with `this.load.openbone`. */
  get(key: string): OpenBoneCacheEntry | undefined {
    return this.game.cache.custom[CACHE_KEY]?.get(key);
  }
}

declare global {
  namespace Phaser.Loader {
    interface LoaderPlugin {
      /** Load an OpenBone document (.obone / .obonb) and its images. Needs OpenBonePlugin. */
      openbone(key: string, url: string, config?: OpenBoneFileConfig): this;
    }
  }
  namespace Phaser.GameObjects {
    interface GameObjectFactory {
      /** Add an OpenBone object (loaded with `this.load.openbone`). Needs OpenBonePlugin. */
      openbone(x: number, y: number, key: string, options?: OpenBoneObjectOptions): OpenBoneGameObject;
    }
  }
}

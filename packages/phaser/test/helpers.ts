/** Test helpers shared by the Phaser 3 and Phaser 4 suites (each mocks "phaser" with its own stub first). */
import type { GeometryCase } from "../../engine-kit/test/reference.ts";
import { caseDoc } from "../../engine-kit/test/reference.ts";

type Module = typeof import("../src/index.ts");
type Entry = import("../src/index.ts").OpenBoneCacheEntry;

/** A scene whose texture manager has every texture of the entry (and canvases added at render time). */
export function fakeScene(entry: Entry) {
  const keys = new Set(entry.textureKeys.values());
  const tex = (key: string) => ({ source: [{ glTexture: { key } }], getSourceImage: () => ({}) });
  const textures = { exists: (k: string) => keys.has(k), get: tex, addCanvas: (k: string) => keys.add(k), remove: (k: string) => keys.delete(k) };
  const handlers = new Map<string, (p: unknown) => void>();
  return {
    sys: { textures, updateList: { add() {}, remove() {} } },
    textures,
    sound: {},
    input: { on: (n: string, f: (p: unknown) => void) => handlers.set(n, f), off: (n: string) => handlers.delete(n) },
    cameras: { main: { getWorldPoint: (x: number, y: number) => ({ x, y }) } },
    handlers,
  };
}

/** Phaser's packed 0xAARRGGBB colour as straight 0..1 r, g, b, a. */
export const unpack = (c: number) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, (c >>> 24) / 255];

/** An OpenBone object for a geometry case, advanced 0.6 s. */
export function makeObject(mod: Module, c: Pick<GeometryCase, "file" | "doc" | "atlas" | "setup">) {
  const doc = caseDoc(c);
  const textureKeys = new Map([...(doc.atlas?.pages ?? []), ...doc.images].map((t) => [t.id, mod.textureKey("k", t.id)] as const));
  const entry: Entry = { doc, baseUrl: "", textureKeys };
  const scene = fakeScene(entry);
  const obj = new mod.OpenBoneGameObject(scene as never, 0, 0, entry, { audio: false });
  c.setup?.(obj.instance);
  for (let i = 0; i < 12; i++) obj.preUpdate(0, 50);
  return { obj, scene };
}

/** Scene pointer events reach the state machine in skeleton space (the same on both majors). */
export function pointerEvents(mod: Module) {
  const { obj, scene } = makeObject(mod, { file: "knight.obone" });
  obj.setPosition(400, 530);
  const seen: [string, number, number][] = [];
  obj.stateMachine!.pointer = (t, x, y) => void seen.push([t, x, y]);
  scene.handlers.get("pointerdown")!({ x: 410, y: 500 });
  scene.handlers.get("pointermove")!({ x: 5000, y: 500 }); // outside the artboard: leave
  return seen;
}

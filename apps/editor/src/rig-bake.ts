import { type OpenBoneDocument, animationDuration, textureAssets } from "@openbone/core";
import { CanvasRenderer } from "@openbone/render-canvas";
import { Skeleton, seekAnimation } from "@openbone/runtime";
import { bundledDocument } from "./storage.ts";

// The saved rig stays editable at source resolution. These small, loopable PNGs
// travel with it so playback and headless renders use the very same pixels.
const limit = 32 * 1024 * 1024;
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function bakeRig(source: OpenBoneDocument, animationId: string | null, skin: string | null,
  fps: number, progress: (n: number, total: number) => void) {
  const { doc, missing } = await bundledDocument(source);
  if (missing.length) throw Error("Locate missing rig assets before baking, including " + missing[0]);
  const artwork = textureAssets(doc);
  for (const item of [...artwork, ...(doc.audio?.assets ?? []), ...(doc.fonts ?? [])]) {
    if (item.src && !item.src.startsWith("data:")) throw Error("Embed the external file " + item.name + " before baking.");
  }
  const textures = new Map<string, HTMLImageElement>();
  for (const image of artwork) {
    const img = new Image();
    img.src = image.src;
    try {
      await img.decode();
    } catch {
      throw Error("Could not decode the texture " + image.name);
    }
    textures.set(image.id, img);
  }
  const rig = new Skeleton(doc);
  if (skin) rig.setSkin(skin);
  const anim = animationId ? doc.animations.find((a) => a.id === animationId) ?? null : null;
  const duration = anim ? Math.min(2, animationDuration(anim)) : 0;
  const count = Math.max(1, Math.round(duration * fps));
  // Keep one rectangle over the entire cycle, so moving a bone does not make
  // the rest of the drawing shift or resize in the episode.
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity;
  for (let i = 0; i < count; i++) {
    seekAnimation(rig, anim, i / fps);
    const b = rig.bounds();
    left = Math.min(left, b.minX);
    right = Math.max(right, b.maxX);
    top = Math.max(top, b.maxY);
    bottom = Math.min(bottom, b.minY);
    if (i % 12 === 11) await pause();
  }
  const width = right - left, height = top - bottom;
  if (!Number.isFinite(width + height) || width <= 0 || height <= 0) {
    throw Error("No visible artwork. Add a shape or import a drawing, then make its attachment visible.");
  }
  // Limit the long side and total decoded pixels of a high-fps bake.
  const scale = Math.min(1, 768 / Math.max(width, height), Math.sqrt(36e6 / (width * height * count)));
  const view = { x: 2 - (doc.originX + left) * scale, y: 2 - (doc.originY - top) * scale, zoom: scale };
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale) + 4;
  canvas.height = Math.ceil(height * scale) + 4;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const renderer = new CanvasRenderer(ctx, (id) => textures.get(id) ?? null);
  const frames: string[] = [];
  let bytes = 0, visible = false;
  for (let i = 0; i < count; i++) {
    seekAnimation(rig, anim, i / fps);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    renderer.render(rig, { view, clear: false });
    if (!visible) {
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let a = 3; a < rgba.length; a += 4) if (rgba[a]) { visible = true; break; }
    }
    const png = canvas.toDataURL("image/png");
    bytes += png.length;
    if (bytes > limit) throw Error("These frames exceed 32 MiB. Shorten the animation or choose Setup to bake one pose.");
    frames.push(png);
    progress(i + 1, count);
    if (i % 4 === 3) await pause();
  }
  if (!visible) throw Error("All frames are transparent. Check the active skin and visible attachments.");
  // Registration in source pixels lets the stage maintain the same origin
  // across wide swings and multiple bakes with different bounding boxes.
  const rigRegistration = { x:left - 2/scale, y:-top - 2/scale, scale, sourceHeight:doc.height };
  return { rigDoc: doc, rigAnimation: anim?.id ?? null, rigSkin: skin, frames, rigRegistration };
}

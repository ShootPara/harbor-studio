import { createSignal } from "solid-js";

/**
 * Colour picker eyedropper. Where the browser has the EyeDropper API (Chromium, the Windows app) it picks a colour from
 * anywhere on screen. Elsewhere (the macOS and Linux apps, Firefox, Safari) it picks from the editor itself: the next
 * click on the viewport or any other canvas reads that pixel. Escape, or a click anywhere else, cancels.
 */
const [picking, setPicking] = createSignal(false);
export { picking };

type NativeEyeDropper = { open(): Promise<{ sRGBHex: string }> };
const native = () => (globalThis as { EyeDropper?: new () => NativeEyeDropper }).EyeDropper;

const hex2 = (n: number) => n.toString(16).padStart(2, "0");

/** The colour of canvas pixel under a pointer event, as #rrggbb, or null when it can't be read. */
function canvasPixel(canvas: HTMLCanvasElement, e: PointerEvent): string | null {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * canvas.width);
  const y = Math.floor(((e.clientY - r.top) / r.height) * canvas.height);
  if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return null;
  try {
    // A canvas that already has a 2D context returns it; a WebGL one returns null, so copy that pixel to a 1×1 canvas.
    let ctx = canvas.getContext("2d");
    let at = [x, y];
    if (!ctx) {
      const one = document.createElement("canvas");
      one.width = one.height = 1;
      ctx = one.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(canvas, x, y, 1, 1, 0, 0, 1, 1);
      at = [0, 0];
    }
    const [cr, cg, cb] = ctx.getImageData(at[0], at[1], 1, 1).data;
    return `#${hex2(cr)}${hex2(cg)}${hex2(cb)}`;
  } catch {
    return null; // a canvas tainted by a cross-origin image
  }
}

/** Pick a colour: resolves to #rrggbb, or null when cancelled. */
export function pickColor(): Promise<string | null> {
  const Native = native();
  if (Native) {
    return new Native()
      .open()
      .then((r) => r.sRGBHex.slice(0, 7).toLowerCase())
      .catch(() => null);
  }
  if (picking()) return Promise.resolve(null);
  setPicking(true);
  document.body.classList.add("eyedropper");
  return new Promise((resolve) => {
    const done = (v: string | null) => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      document.body.classList.remove("eyedropper");
      setPicking(false);
      resolve(v);
    };
    const down = (e: PointerEvent) => {
      // Take the click so the viewport doesn't also select or drag what is under it.
      e.preventDefault();
      e.stopPropagation();
      done(e.target instanceof HTMLCanvasElement ? canvasPixel(e.target, e) : null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      done(null);
    };
    // Registered after the current click has finished, so the button press that started picking isn't taken.
    setTimeout(() => {
      window.addEventListener("pointerdown", down, true);
      window.addEventListener("keydown", key, true);
    });
  });
}

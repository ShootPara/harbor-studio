import { For, Show, createSignal } from "solid-js";
import { setupVertices } from "../mesh-edit.ts";
import { type GradientDirection, bindSelected, colorVertices, editableMeshes, gradientVertices, pruneSelected, selectedMeshes, selectedRegions, smoothSelected, traceSelected } from "../multi-mesh.ts";
import { autoReach, doc, meshSel, setAutoReach, tool } from "../state.ts";
import { ColorField, Section } from "./fields.tsx";

/**
 * Vertex colours for the selected mesh(es): a solid colour (for the selected vertices in the Mesh tool, else every
 * vertex), a gradient across all selected meshes, or clear.
 */
export function VertexColorTools() {
  const [from, setFrom] = createSignal("#ffffff");
  const [to, setTo] = createSignal("#808080");
  const [dir, setDir] = createSignal<GradientDirection>("down");
  const meshes = () => (doc(), editableMeshes());
  const primary = () => meshes()[0];
  // Vertex selection only counts in the Mesh tool, where it is shown.
  const verts = () => (tool() === "mesh" ? meshSel() : []);
  const shown = () => {
    const p = primary();
    const v = verts()[0] ?? 0;
    return p?.att.colors?.[v] ?? "#ffffff";
  };
  const anyColored = () => meshes().some((p) => p.att.colors);
  const target = () => (verts().length ? `${verts().length} selected vertices` : meshes().length > 1 ? `every vertex of ${meshes().length} meshes` : "every vertex");
  const world = (p: ReturnType<typeof editableMeshes>[number]) => setupVertices({ slotId: p.slotId, slotBone: p.slotBone, name: p.att.name, att: p.att });
  return (
    <Show when={meshes().length}>
      <div class="field col vertex-colors">
        <span title="A colour per vertex, multiplied with the image and blended smoothly across each triangle: gradients and soft shading without extra images">Vertex colours</span>
        <ColorField label="Colour" value={shown()} onCommit={(v) => colorVertices(v, verts())} />
        <div class="hint">Applies to {target()}.</div>
        <div class="gradient-row">
          <ColorField label="Gradient" value={from()} onCommit={setFrom} />
          <ColorField label="to" value={to()} onCommit={setTo} />
          <select value={dir()} onChange={(e) => setDir(e.currentTarget.value as GradientDirection)} title="Direction of the gradient">
            <option value="down">Top → bottom</option>
            <option value="up">Bottom → top</option>
            <option value="right">Left → right</option>
            <option value="left">Right → left</option>
          </select>
          <button title={meshes().length > 1 ? "One gradient across all the selected meshes" : "Fill the mesh with this gradient"} onClick={() => gradientVertices(from(), to(), dir(), world)}>
            Apply
          </button>
        </div>
        <button disabled={!anyColored()} onClick={() => colorVertices(null)}>
          Clear vertex colours
        </button>
      </div>
    </Show>
  );
}

/** Actions for several selected parts at once: trace their images, bind, smooth and prune their meshes, colour them. */
/** Auto weights reach: bones farther than this from a vertex don't weight it (0 or empty = no limit). */
export function AutoReachField() {
  return (
    <label class="field" title="Auto weights: bones farther than this (skeleton units) from a vertex don't weight it; its nearest bone always does. Empty = no limit">
      <span>Reach</span>
      <input
        type="number"
        min="0"
        step="5"
        placeholder="no limit"
        value={autoReach() || ""}
        onChange={(e) => {
          const v = Number(e.currentTarget.value);
          setAutoReach(Number.isFinite(v) && v > 0 ? v : 0);
        }}
      />
    </label>
  );
}

export function MultiMeshTools() {
  const [bones, setBones] = createSignal<string[]>([]);
  const meshes = () => (doc(), selectedMeshes());
  const editable = () => (doc(), editableMeshes());
  const regions = () => (doc(), selectedRegions());
  const weighted = () => editable().filter((p) => p.att.weights?.length).length;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : w.endsWith("sh") ? "es" : "s"}`;
  return (
    <Show when={meshes().length + regions().length > 0}>
      <Section title={`Meshes · ${[meshes().length && plural(meshes().length, "mesh"), regions().length && plural(regions().length, "image")].filter(Boolean).join(", ")}`}>
        <div class="hint">These act on every selected part at once, as one step you can undo.</div>
        <Show when={regions().length}>
          <button title="Turn each selected image into a mesh that hugs its visible pixels" onClick={() => void traceSelected()}>
            Trace {plural(regions().length, "image")} into meshes…
          </button>
        </Show>
        <Show when={editable().length}>
          <div class="field col">
            <span>Bind to bones</span>
            <select multiple size={5} onChange={(e) => setBones(Array.from(e.currentTarget.selectedOptions).map((o) => o.value))}>
              <For each={doc().skeleton.bones}>{(b) => <option value={b.id}>{b.name}</option>}</For>
            </select>
          </div>
          <button disabled={!bones().length} title="Weight every selected mesh to its nearest chosen bones" onClick={() => bindSelected(bones())}>
            Auto weights ({plural(editable().length, "mesh")})
          </button>
          <AutoReachField />
          <div class="row">
            <button disabled={!weighted()} title="Blend each vertex's weights toward its neighbours', on every selected bound mesh" onClick={() => smoothSelected()}>
              Smooth weights
            </button>
            <button disabled={!weighted()} title="Drop influences under 5% and keep at most 4 per vertex, on every selected bound mesh" onClick={() => pruneSelected()}>
              Prune weights
            </button>
          </div>
          <div class="hint">The Weights tool paints all the selected meshes together.</div>
          <VertexColorTools />
        </Show>
      </Section>
    </Show>
  );
}

import { DocumentStore, type OpenBoneDocument, type SavedHistory, animationDuration, createDocument, deserialize, encodeHistory, restoreHistory, serialize } from "@openbone/core";
import { del, get, set } from "idb-keyval";
import { Show, createSignal } from "solid-js";
import { render } from "solid-js/web";
import { App } from "./App.tsx";
import { api } from "./connect.js";
import { askConfirm, DialogHost } from "./dialogs.tsx";
import { imageSize, resolveImageUrl } from "./images.ts";
import { bakeRig } from "./rig-bake.ts";
import { pose, cutoutAt, registerActions } from "../../../production/visual.mjs";
import { currentAnimation, fileName, loadDocument, mode, setActiveSkinId, setAnimationId, setMode, setModified, setPlaying, shownSkinId, store, toast } from "./state.ts";
import { projectAssetDir, projectFilePath, restoreDesktopAssets } from "./storage.ts";
import "./styles.css";
import "./rig.css";

type Actor = {
  rigRevision?: number;
  rigView?: string;
  cutout?: {view:string} & Record<string,{src:string;x:number;y:number;tipX:number;tipY:number}>;
  views?: Record<string,string|{src?:string}>;
  clips?:unknown[];
  id: string; name: string; kind: string; src?: string; locked?: boolean; view?: string;
  rigDoc?: OpenBoneDocument; rigAnimation?: string | null; rigSkin?: string | null;
};
type Shot = { id: string; name: string; actors: Actor[] };
type Project = { id: string; fps: number; shots: Shot[] };
type Target = { projectId: string; shotId: string; actorId?: string; revision: number; frame: number };
type Session = { project: Project; shot: Shot; actor?: Actor; target: Target };
type Draft = {
  json: string; name: string; history?: SavedHistory; revision: number; dir: string | null; path: string | null;
  animation: string | null; skin: string | null;
};

const [session, setSession] = createSignal<Session>();
const [loading, setLoading] = createSignal(true);
const [error, setError] = createSignal("");
const [progress, setProgress] = createSignal("");
const [dirty, setDirty] = createSignal(false);
const animation = () => mode() === "animate" ? currentAnimation() : null;
const back = () => { location.href = "/"; };
const message = (e: unknown) => e instanceof Error ? e.message : String(e);
let draftKey = "";
let timer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> | undefined;

function saveDraft() {
  clearTimeout(timer);
  timer = undefined;
  if (!dirty() || !draftKey) return;
  let history;
  try { history = encodeHistory(store); } catch { /* The artwork is still recoverable. */ }
  const draft: Draft = {
    json: serialize(store.doc, false), name: fileName(), history, revision: session()!.target.revision,
    dir: projectAssetDir(), path: projectFilePath(), animation: animation()?.id ?? null, skin: shownSkinId() ?? null,
  };
  saving = set(draftKey, draft).catch(() => {
    toast("The local rig draft could not be saved. Save a copy using Menu → Save as.", "error");
  });
}

async function removeDraft() {
  clearTimeout(timer);
  timer = undefined;
  setDirty(false);
  await saving;
  await del(draftKey).catch(() => {});
}

async function leave() {
  if (dirty()) {
    if (!await askConfirm({
      title: "Discard changes to this rig?", message: "These changes have not been applied to the shot. Any file saved with Save as will be kept.",
      danger: true, confirmLabel: "Discard changes", cancelLabel: "Keep editing",
    })) return;
    await removeDraft();
  }
  back();
}

async function fromImage(actor: Actor, fps: number, facing:string) {
  const view = actor.views?.[facing];
  const cutout = cutoutAt(actor,facing);
  const base = (typeof view === "string" ? view : view?.src) ?? actor.src!;
  const { width, height } = await imageSize(base);
  const name = actor.name;
  const rig = new DocumentStore(createDocument(name, { fps, width, height, originX: width / 2, originY: height }));
  const bone = rig.doc.skeleton.bones[0].id;
  // Cutout files share a full canvas. Place their own bone origins at the
  // artist's registration and counter-translate each sprite back to rest.
  for (const role of ["rearArm", "rearLeg", "leg", "body", "head", "arm"]) {
    const body = role === "body";
    const part = body ? undefined : cutout?.[role];
    if (!body && !part) continue;
    const x = part ? (part.x - 320) * height / 640 : 0;
    const y = part ? (640 - part.y) * height / 640 : 0;
    const title = body ? name : name + " " + role;
    const parent = part ? (rig.apply("addBone", {
      parent: bone, name: role, x, y, length: Math.max(12, height * .06),
    }) as { id: string }).id : bone;
    const img = rig.apply("addImage", { name:title, src:part?.src ?? base, width, height }) as { id: string };
    const slot = rig.apply("addSlot", { bone:parent, name:title }) as { id: string };
    rig.apply("addRegion", { slot:slot.id, image:img.id, name:title, x:-x, y:height/2-y });
  }
  return rig.doc;
}

async function start() {
  const target: Target | null = JSON.parse(sessionStorage.getItem("rigTarget") || "null");
  if (!target?.projectId) throw Error("Open a shot in Studio and choose the rig editor.");
  const { project, revision } = await api<{ project: Project; revision: number }>("get", { projectId: target.projectId });
  if (target.revision !== revision) throw Error("The episode changed. Reopen the rig editor from the current shot.");
  const shot = project.shots.find((s) => s.id === target.shotId);
  if (!shot) throw Error("The selected shot is no longer available.");
  const selected = shot.actors.find((a) => a.id === target.actorId);
  if (target.actorId && !selected) throw Error("The selected actor is no longer in this shot.");
  const actor = selected && (selected.rigDoc || selected.kind === "rig" || (selected.src && selected.kind !== "tavi")) ? selected : undefined;
  if (actor?.locked) throw Error("Unlock this actor before editing its rig.");
  // Before a first bake, two views of the same drawing can have different
  // layer counts and joints. Never offer the front draft on the profile rig.
  const facing=actor?.rigView ?? (actor ? pose(actor,target.frame,project.fps).view : "front");
  const scope=["harbor.rig",project.id,shot.id,actor?.id??null];
  if(actor?.kind==="image" && facing!==(actor.cutout?.view??actor.view))scope.push(facing);
  draftKey = JSON.stringify(scope);
  const draft = await get<Draft>(draftKey).catch(() => undefined);
  const restore = draft && await askConfirm({
    title: "Recover unsaved rig work?",
    message: "A draft of " + draft.name + " from revision " + draft.revision + " is available for this shot. The current episode revision is " + revision + ".",
    confirmLabel: "Recover draft", cancelLabel: "Open current version",
  });
  if (restore) {
    const doc = deserialize(draft.json);
    const restored = await restoreDesktopAssets(doc, draft);
    loadDocument(doc, draft.name);
    restored();
    restoreHistory(store, draft.history);
    setModified(true);
    setDirty(true);
  } else if (actor?.rigDoc) {
    loadDocument(deserialize(JSON.stringify(actor.rigDoc)));
  } else if (actor?.src) {
    loadDocument(await fromImage(actor, project.fps, facing));
  } else {
    loadDocument(createDocument("New rig", { fps: project.fps }));
  }
  const selectedAnimation = restore ? draft.animation : actor?.rigAnimation;
  setActiveSkinId((restore ? draft.skin : actor?.rigSkin) ?? null);
  if (selectedAnimation && store.doc.animations.some((a) => a.id === selectedAnimation)) {
    setAnimationId(selectedAnimation);
    setMode("animate");
  }
  setSession({ project, shot, actor, target });
  store.subscribe(() => {
    setDirty(true);
    clearTimeout(timer);
    timer = setTimeout(saveDraft, 500);
  });
  const flush = () => { if (timer !== undefined) saveDraft(); };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
}

async function useInShot() {
  const s = session();
  if (!s || progress()) return;
  const { project, shot, actor, target } = s;
  try {
    if (actor?.cutout && actor.kind==="image" && !await askConfirm({
      title: "Switch this cutout to baked playback?",
      message: "The active view will use this rig instead of cutout controls. Other views retain their layer bindings. Undo in Studio restores this cutout.",
      confirmLabel:"Use baked rig",cancelLabel:"Keep editing",
    })) return;
    setPlaying(false);
    setProgress("Preparing rig…");
    const baked = await bakeRig(store.doc, animation()?.id ?? null, shownSkinId() ?? null, project.fps,
      (n, total) => setProgress("Rendering " + n + " / " + total));
    const updated = registerActions({
      ...(actor ?? { id: crypto.randomUUID(), name: baked.rigDoc.name, x: 960, y: 930, scale: 1, rotation: 0,
        view: "front", keys: [], clips: [], cels: [], attach: [] }),
      ...(actor?.kind === "prop" ? { height: 180 } : {}),
      kind: "rig", rigRevision: (actor?.rigRevision ?? 0) + 1, rigView: actor?.rigView ?? (actor ? pose(actor,target.frame,project.fps).view : "front"), ...baked,
    },project.fps);
    const actors = actor ? shot.actors.map((a) => a === actor ? updated : a) : [...shot.actors, updated];
    const next = { ...project, shots: project.shots.map((item) => item === shot ? { ...item, actors } : item) };
    setProgress("Saving to shot…");
    const result = await api<{ revision: number }>("edit", {
      project: next, expectedRevision: target.revision, projectId: project.id, label: "Bake rig", requestId: crypto.randomUUID(),
    });
    await removeDraft();
    sessionStorage.setItem("rigTarget", JSON.stringify({ ...target, revision: result.revision, actorId: updated.id }));
    back();
  } catch (e) {
    setProgress("");
    toast(message(e) + " Your work remains open. You can also save an .obone file.", "error");
  }
}

function RigEditor() {
  let revision!:HTMLInputElement;
  async function replaceLayers(){
    const file=revision.files?.[0];
    revision.value="";
    if(!file)return;
    try{
      const {reviewPsd}=await import("./psd-review.ts");
      await reviewPsd(file,store,shownSkinId()??null,resolveImageUrl);
    }catch(e){toast(message(e),"error")}
  }
  const cycle = () => {
    const a = animation();
    if (!a) return "Setup pose";
    const duration = animationDuration(a);
    return a.name + " · " + (duration > 2 ? "first 2 s" : duration.toFixed(2) + " s") + " loop";
  };
  return (
    <div class="rig-workspace">
      <nav class="rig-nav" aria-label="Rig editor">
        <button type="button" onClick={leave} disabled={!!progress()}>← Back to Studio</button>
        <strong>Rig editor</strong>
        <button type="button" onClick={()=>void askConfirm({
          title:"From registered artwork to a motion loop",
          message:"Setup • Start from detached layers in Build cutout, or import a PSD. Select a bone and rotate to check its pivot. Animate • Create an animation, place the playhead and pose the bones. Preview the first two seconds. Use in shot saves the editable rig and its loop. A single flat image turns as one piece.",
          confirmLabel:"Continue",cancelLabel:"Close",
        })}>Rig guide</button>
        <Show when={session()}>{(s) => <>
          <input type="file" ref={revision} hidden accept=".psd,image/vnd.adobe.photoshop" onChange={replaceLayers} />
          <button type="button" onClick={()=>revision.click()} disabled={!!progress()} title="Compare PSD layers and update selected artwork in this rig">Update PSD</button>
          <span class="rig-path">{s().shot.name} / {s().actor?.name ?? "Add new actor"}{dirty() && " •"}</span>
          <span class="rig-cycle" title="Setup bakes one pose. Animate bakes a loop of up to two seconds.">{cycle()}</span>
          <button type="button" class="primary" onClick={useInShot} disabled={!!progress()}>{progress() || "Use in shot"}</button>
        </>}</Show>
      </nav>
      <Show when={session()} fallback={<><DialogHost /><p class="rig-message" role="status">{loading() ? "Opening rig…" : error()}</p></>}>
        <div class="rig-body" inert={!!progress() || undefined}><App /></div>
      </Show>
    </div>
  );
}

render(() => <RigEditor />, document.getElementById("root")!);
void start().catch((e) => setError(message(e))).finally(() => setLoading(false));

if (import.meta.env.DEV) {
  import("./panels/Viewport.tsx").then((v) => {
    (window as unknown as Record<string, unknown>).__openbone = { store, sm: v.smInstance };
  });
}

import { type OpenBoneDocument, parseDocument } from "@openbone/core";
import { askForm } from "./dialogs.tsx";
import { apply, doc, toast } from "./state.ts";
import { offerAssetFolderIfMissing } from "./storage.ts";

/**
 * Put a whole skeleton in a slot: pick another project, choose what it plays, and merge it in as a nested skeleton
 * (its parts get the name as a prefix). One undo step.
 */
export function pickNestedSkeleton(slotId: string) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".obone,.obonb,.json,application/json,application/octet-stream";
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) void nestFile(slotId, f);
  };
  input.click();
}

async function nestFile(slotId: string, f: File) {
  let child: OpenBoneDocument;
  try {
    child = parseDocument(new Uint8Array(await f.arrayBuffer()));
  } catch (e) {
    return toast(`“${f.name}” is not an OpenBone project: ${(e as Error).message}`, "error");
  }
  const taken = new Set((doc().skeleton.nested ?? []).map((n) => n.name));
  let name = f.name.replace(/\.(obone|obonb|json)$/i, "").replace(/[^\w-]+/g, "-") || "nested";
  for (let i = 2; taken.has(name); i++) name = `${name.replace(/-\d+$/, "")}-${i}`;
  const skins = child.skeleton.skins.filter((s) => s.name !== "default");
  const r = await askForm({
    title: `Nest “${f.name}” in this slot`,
    message: "Its bones, parts and animations are added under this slot's bone, named with the prefix below. It plays on its own clock, and shows while this slot shows an attachment.",
    fields: [
      { key: "name", label: "Name", type: "text", value: name, required: true, validate: (v) => (taken.has(v.trim()) ? "Already used" : null) },
      {
        key: "animation",
        label: "Plays",
        type: "choice",
        compact: child.animations.length > 4,
        value: child.animations[0]?.name ?? "",
        options: [...child.animations.map((a) => ({ value: a.name, label: a.name })), { value: "", label: "Nothing (setup pose)" }],
      },
      ...(skins.length
        ? [{ key: "skin", label: "Skin", type: "choice" as const, value: "", options: [{ value: "", label: "Default" }, ...skins.map((s) => ({ value: s.name, label: s.name }))] }]
        : []),
      { key: "scale", label: "Scale", type: "text", value: "1", validate: (v) => (Number(v) > 0 ? null : "A number above 0") },
    ],
    confirmLabel: "Nest",
  });
  if (!r) return;
  const res = apply("addNestedSkeleton", {
    document: child,
    name: r.name.trim(),
    slot: slotId,
    animation: r.animation || null,
    ...(r.skin ? { skin: r.skin } : {}),
    scale: Number(r.scale),
  }) as { slots?: number; animations?: number } | undefined;
  if (!res) return;
  toast(`Nested “${r.name.trim()}”: ${res.slots} parts, ${res.animations} animations`, "info");
  void offerAssetFolderIfMissing(doc());
}

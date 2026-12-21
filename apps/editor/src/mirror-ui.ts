import { animationDuration, mirrorPartners } from "@openbone/core";
import { askForm } from "./dialogs.tsx";
import { apply, doc, time, toast } from "./state.ts";

/**
 * Mirror the pose at the playhead or the whole animation by bone names (armL ↔ armR, left_leg ↔ right_leg,
 * frontHand ↔ backHand): asks which sides go where and whether to reflect the motion. One undo step.
 */
export async function mirrorAsk(animationId: string) {
  const anim = doc().animations.find((a) => a.id === animationId);
  if (!anim) return;
  const pairs = mirrorPartners(doc()).size / 2;
  if (!pairs) return toast("No bones to mirror: name them by side (armL / armR, left_arm / right_arm, frontLeg / backLeg)", "error");
  const half = Math.round((animationDuration(anim) / 2) * 1000) / 1000;
  const r = await askForm({
    title: `Mirror “${anim.name}”`,
    message: `${pairs} pair${pairs === 1 ? "" : "s"} of bones found by name. Each bone takes its partner's change from the setup pose.`,
    fields: [
      {
        key: "scope",
        label: "What",
        type: "choice",
        value: "pose",
        options: [
          { value: "pose", label: `The pose at ${Math.round(time() * 1000) / 1000} s`, description: "Keys at the playhead" },
          { value: "all", label: "The whole animation", description: "Every bone key, and the attachment and colour keys of slots named by side" },
        ],
      },
      {
        key: "sides",
        label: "Sides",
        type: "choice",
        value: "swap",
        options: [
          { value: "swap", label: "Swap left and right" },
          { value: "leftToRight", label: "Copy left onto right", description: "Left = left, L, front or near" },
          { value: "rightToLeft", label: "Copy right onto left" },
        ],
      },
      {
        key: "flip",
        label: "View",
        type: "choice",
        value: "front",
        options: [
          { value: "front", label: "Front view: reflect", description: "Turns and moves go the other way (raise the other arm)" },
          { value: "side", label: "Side view: copy as is", description: "The far leg does what the near leg did" },
        ],
      },
      { key: "offset", label: "Shift copied keys (s, whole animation)", type: "text", value: "0", validate: (v) => (Number.isFinite(Number(v)) ? null : "A number"), placeholder: `${half} for half a walk cycle` },
    ],
    confirmLabel: "Mirror",
  });
  if (!r) return;
  const res = apply("mirrorKeys", {
    animation: anim.id,
    sides: r.sides,
    flip: r.flip === "front",
    ...(r.scope === "pose" ? { time: Math.round(time() * 1000) / 1000 } : { offset: Number(r.offset) || 0 }),
  }) as { bones?: number; keys?: number; timelines?: number } | undefined;
  if (res) toast(r.scope === "pose" ? `Mirrored the pose (${res.keys ?? 0} key${res.keys === 1 ? "" : "s"})` : `Mirrored ${res.bones} bone${res.bones === 1 ? "" : "s"}`, "info");
}

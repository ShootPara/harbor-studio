import { DocumentStore, createDocument, evalCurve } from "@openbone/core";
import { describe, expect, it } from "vitest";
import { AnimationState, OpenBoneInstance, Skeleton } from "../src/index.ts";

/** Three poses of one bone (x = -100, 0, +100, rotation 0/90/180), and a state machine that can jump between them. */
function poses(curve?: [number, number, number, number]) {
  const s = new DocumentStore(createDocument("poses"));
  s.apply("addBone", { name: "b", length: 50 });
  s.apply("addBone", { name: "only-a" });
  const pose = (name: string, x: number, r: number) => {
    s.apply("createAnimation", { name, duration: 1 });
    s.apply("setKeys", { animation: name, target: "bone", id: "b", property: "x", keys: [{ time: 0, value: x }] });
    s.apply("setKeys", { animation: name, target: "bone", id: "b", property: "rotation", keys: [{ time: 0, value: r }] });
  };
  pose("a", -100, 0);
  s.apply("setKeys", { animation: "a", target: "bone", id: "only-a", property: "y", keys: [{ time: 0, value: 50 }] });
  pose("b", 0, 90);
  pose("c", 100, 180);
  s.apply("createStateMachine", { name: "sm" });
  s.apply("addInput", { stateMachine: "sm", name: "to", type: "number", default: 0 });
  for (const n of ["a", "b", "c"]) s.apply("addState", { stateMachine: "sm", name: n, animation: n });
  ["a", "b", "c"].forEach((n, i) =>
    s.apply("addTransition", { stateMachine: "sm", from: "@any", to: n, duration: 1, ...(curve ? { curve } : {}), conditions: [{ input: "to", op: "==", value: i }] }),
  );
  return s.doc;
}

const bone = (sk: Skeleton, name: string) => sk.bones.find((b) => b.data.name === name)!;

describe("cross-fade chains: interrupting a fade keeps the older one fading out", () => {
  it("AnimationState: a → b interrupted half-way by c doesn't jump", () => {
    const sk = new Skeleton(poses());
    const st = new AnimationState(sk);
    const pose = () => {
      sk.setToSetupPose();
      st.apply();
      return { x: bone(sk, "b").x, y: bone(sk, "only-a").y };
    };
    st.setAnimation(0, "a", true, 0);
    st.update(0.1);
    st.setAnimation(0, "b", true, 1);
    st.update(0.5); // a → b half-way: x = -50, only-a's y half-way back to setup
    const before = pose();
    expect(before.x).toBeCloseTo(-50, 6);
    expect(before.y).toBeCloseTo(25, 6);
    st.setAnimation(0, "c", true, 1);
    const after = pose(); // c's weight is 0: nothing moves
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    st.update(0.25); // c at 0.25, a → b at 0.75: x = 0.75·(0.75·0 + 0.25·-100) + 0.25·100 = 6.25
    expect(pose().x).toBeCloseTo(6.25, 6);
    // only-a's y: a's share is 0.75 · 0.25 = 0.1875 of 50
    expect(pose().y).toBeCloseTo(9.375, 6);
    st.update(1); // c's fade is over and the chain is gone
    expect(pose().x).toBeCloseTo(100, 6);
    expect(pose().y).toBe(0);
    expect(st.tracks[0]!.mixingFrom).toBeNull();
  });

  it("an uninterrupted fade is the plain cross-fade it always was", () => {
    const sk = new Skeleton(poses());
    const st = new AnimationState(sk);
    st.setAnimation(0, "a", true, 0);
    st.update(0.1);
    st.setAnimation(0, "c", true, 1);
    st.update(0.3);
    sk.setToSetupPose();
    st.apply();
    expect(bone(sk, "b").x).toBeCloseTo(-100 + 200 * 0.3, 6);
    expect(bone(sk, "b").rotation).toBeCloseTo(180 * 0.3, 6);
  });

  it("a state machine interrupted mid-fade moves smoothly", () => {
    const inst = new OpenBoneInstance(poses());
    const sm = inst.useStateMachine("sm");
    const dt = 1 / 120;
    inst.advance(dt);
    sm.setInput("to", 1);
    for (let i = 0; i < 60; i++) inst.advance(dt); // half-way a → b
    sm.setInput("to", 2);
    let prev = bone(inst.skeleton, "b").x;
    let maxJump = 0;
    for (let i = 0; i < 180; i++) {
      inst.advance(dt);
      const x = bone(inst.skeleton, "b").x;
      maxJump = Math.max(maxJump, Math.abs(x - prev));
      prev = x;
    }
    // 200 px over a 1 s fade is under 2 px a step; a pop back to b's pose would be ~50 px.
    expect(maxJump).toBeLessThan(2.5);
    expect(prev).toBeCloseTo(100, 6);
  });
});

describe("eased cross-fades", () => {
  const EASE: [number, number, number, number] = [0.42, 0, 0.58, 1];

  it("AnimationState: the fade weight follows the curve", () => {
    const sk = new Skeleton(poses());
    const st = new AnimationState(sk);
    st.setAnimation(0, "a", true, 0);
    st.update(0.1);
    const e = st.setAnimation(0, "c", true, 1, EASE);
    expect(e.mixCurve).toEqual(EASE);
    st.update(0.25);
    sk.setToSetupPose();
    st.apply();
    expect(bone(sk, "b").x).toBeCloseTo(-100 + 200 * evalCurve(EASE, 0.25), 6);
  });

  it("a transition's curve eases the state machine's fade", () => {
    const inst = new OpenBoneInstance(poses(EASE));
    const sm = inst.useStateMachine("sm");
    inst.advance(0);
    sm.setInput("to", 2);
    inst.advance(0); // take the transition
    inst.advance(0.25);
    expect(bone(inst.skeleton, "b").x).toBeCloseTo(-100 + 200 * evalCurve(EASE, 0.25), 6);
  });

  it("an overshooting curve is clamped to the two poses", () => {
    const sk = new Skeleton(poses());
    const st = new AnimationState(sk);
    st.setAnimation(0, "a", true, 0);
    st.update(0.1);
    st.setAnimation(0, "c", true, 1, [0.34, 1.56, 0.64, 1]); // backOut
    st.update(0.6);
    sk.setToSetupPose();
    st.apply();
    expect(bone(sk, "b").x).toBeLessThanOrEqual(100 + 1e-9);
  });
});

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DocumentStore, createDocument, deserialize } from "@openbone/core";
import { describe, expect, it } from "vitest";
import { OpenBoneInstance, type PlaybackState, trustedFunctionHost } from "../src/index.ts";

const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../conformance/fixtures");
const load = (name: string) => deserialize(fs.readFileSync(path.join(fixtures, `${name}.obone`), "utf8"));
const frame = (inst: OpenBoneInstance) => JSON.stringify(inst.drawList().map((d) => [d.slot.data.id, Array.from(d.vertices), d.color, d.colors && Array.from(d.colors)]));
const roundTrip = (s: PlaybackState) => JSON.parse(JSON.stringify(s)) as PlaybackState;

/** Run `a` for `before` steps, restore its snapshot into `b`, then check both draw the same for `after` steps. */
function sameAfterRestore(a: OpenBoneInstance, b: OpenBoneInstance, before: number, after: number, each?: (i: number, inst: OpenBoneInstance) => void) {
  a.advance(0);
  for (let i = 0; i < before; i++) {
    each?.(i, a);
    a.advance(1 / 60);
  }
  b.restoreState(roundTrip(a.saveState()));
  expect(frame(b)).toBe(frame(a));
  for (let i = before; i < before + after; i++) {
    each?.(i, a);
    each?.(i, b);
    a.advance(1 / 60);
    b.advance(1 / 60);
    expect(frame(b), `step ${i + 1}`).toBe(frame(a));
  }
}

describe("playback state", () => {
  it("restores animations mid-fade, with a queue, exactly", () => {
    const doc = load("mixing");
    const a = new OpenBoneInstance(doc);
    const names = doc.animations.map((x) => x.name);
    a.play(names[0]);
    a.advance(0);
    for (let i = 0; i < 20; i++) a.advance(1 / 60);
    a.animationState.setAnimation(0, names[1], true, 0.5);
    a.animationState.addAnimation(0, names[0], false, 0.3);
    for (let i = 0; i < 10; i++) a.advance(1 / 60);
    const st = a.saveState();
    expect(st.animationState!.tracks[0]!.mixingFrom).not.toBeNull();
    expect(st.animationState!.queue).toHaveLength(1);
    sameAfterRestore(a, new OpenBoneInstance(doc), 0, 60);
  });

  it("restores physics exactly, and keeps placement", () => {
    const doc = load("dynamics");
    const a = new OpenBoneInstance(doc);
    a.skeleton.x = 30;
    a.skeleton.scaleX = -1;
    a.play(doc.animations[0].name);
    const b = new OpenBoneInstance(doc);
    sameAfterRestore(a, b, 37, 90);
    expect(b.skeleton.x).toBe(30);
    expect(b.skeleton.scaleX).toBe(-1);
    expect(Object.keys(a.saveState().skeleton.physics)).toHaveLength(3);
  });

  it("restores a state machine mid-transition with its inputs", () => {
    const doc = load("layers");
    const a = new OpenBoneInstance(doc);
    const sm = a.useStateMachine();
    const input = sm.data.inputs[0];
    sameAfterRestore(a, new OpenBoneInstance(doc), 30, 90, (i, inst) => {
      if (i === 25 && input) inst.stateMachine!.setInput(input.name, input.type === "number" ? 1 : input.type === "bool" ? !input.default : "x");
    });
    const st = a.saveState();
    expect(st.stateMachine!.id).toBe(sm.data.id);
    expect(st.animationState).toBeUndefined();
  });

  it("restores skin keys and fades, and particles with their random sequence", () => {
    for (const name of ["skinsAndFades", "rigging", "mapping"]) {
      const doc = load(name);
      const a = new OpenBoneInstance(doc);
      if (doc.stateMachines.length) a.useStateMachine();
      else a.play(doc.animations[0].name);
      sameAfterRestore(a, new OpenBoneInstance(doc), 50, 60);
    }
    // Particles: a looping emitter with random spread.
    const s = new DocumentStore(createDocument("sparks"));
    s.apply("addBone", { name: "b" });
    s.apply("addSlot", { name: "fx", bone: "b" });
    s.apply("addParticles", { slot: "fx", rate: 40, life: [0.5, 1.2], speed: [50, 120], spread: 90, maxParticles: 80 });
    s.apply("createAnimation", { name: "a", duration: 2 });
    s.apply("setKeys", { animation: "a", target: "bone", id: "b", property: "x", keys: [{ time: 0, value: 0 }, { time: 2, value: 100 }] });
    const a = new OpenBoneInstance(s.doc);
    a.play("a");
    const b = new OpenBoneInstance(s.doc);
    sameAfterRestore(a, b, 45, 60);
    const em = a.saveState().skeleton.particles.emitters;
    expect(Object.values(em)[0].particles.length).toBeGreaterThan(5);
  });

  it("clones an instance at the same point", () => {
    const doc = load("easedMix");
    const a = new OpenBoneInstance(doc);
    a.useStateMachine();
    a.advance(0);
    for (let i = 0; i < 40; i++) a.advance(1 / 60);
    const b = a.clone();
    expect(b).not.toBe(a);
    expect(b.stateMachine).not.toBe(a.stateMachine);
    for (let i = 0; i < 30; i++) {
      a.advance(1 / 60);
      b.advance(1 / 60);
      expect(frame(b)).toBe(frame(a));
    }
  });

  it("starts scripts again on restore", () => {
    const s = new DocumentStore(createDocument("s"));
    s.apply("addBone", { name: "b" });
    s.apply("createAnimation", { name: "a", duration: 1 });
    s.apply("createStateMachine", { name: "sm" });
    s.apply("addState", { stateMachine: "sm", animation: "a" });
    s.apply("addScript", { name: "count", code: `let starts = 0; function onStart(){ starts++; ob.log("start", starts); }` });
    s.apply("attachScript", { stateMachine: "sm", script: "count" });
    const a = new OpenBoneInstance(s.doc, { scriptHost: trustedFunctionHost });
    a.useStateMachine();
    a.advance(0.1);
    const b = new OpenBoneInstance(s.doc, { scriptHost: trustedFunctionHost });
    const logs: unknown[][] = [];
    b.useStateMachine().on("log", (l) => logs.push(l));
    b.restoreState(a.saveState());
    // The listener was on the machine restore reused, so the restart is seen.
    expect(logs).toEqual([["start", 1]]);
  });

  it("checks what it is given", () => {
    const doc = load("layers");
    const a = new OpenBoneInstance(doc);
    a.useStateMachine();
    a.advance(0.1);
    const st = a.saveState();
    expect(st.format).toBe("openbone-playback");
    expect(st.version).toBe(1);
    const b = new OpenBoneInstance(doc);
    expect(() => b.restoreState({} as PlaybackState)).toThrow(/Not an OpenBone playback state/);
    expect(() => b.restoreState({ ...st, version: 2 } as unknown as PlaybackState)).toThrow(/version 2 needs a newer runtime/);
    expect(() => b.useStateMachine().restoreState({ ...st.stateMachine!, id: "nope" })).toThrow(/not "/);
    // An animation snapshot stops a running state machine.
    const c = new OpenBoneInstance(doc);
    c.play(doc.animations[0].name);
    c.advance(0.2);
    b.restoreState(c.saveState());
    expect(b.stateMachine).toBeNull();
  });
});

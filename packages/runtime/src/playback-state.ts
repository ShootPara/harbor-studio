import type { Curve, Id, InputValue } from "@openbone/core";

/**
 * A snapshot of everything that moves while an instance plays: the animation tracks or the state machine, physics,
 * particles and the skeleton's skin and placement. Plain JSON, the same in every runtime, so a snapshot saved by one
 * runtime restores in another (runtime spec §13). Restoring it and advancing gives exactly the frames the original
 * would have given.
 *
 * Not in it: the document (restore into an instance of the same document), sounds (the host owns its playing sounds;
 * nothing is replayed on restore) and the private variables of scripts (scripts start again: `onStart` runs).
 */
export interface PlaybackState {
  format: "openbone-playback";
  version: 1;
  skeleton: SkeletonState;
  /** Present when the instance played animations (no state machine). */
  animationState?: AnimationStateState;
  /** Present when the instance ran a state machine. */
  stateMachine?: StateMachineState;
}

/** One physics particle: x, y, vx, vy, px, py. */
export type PhysicsParticleState = [number, number, number, number, number, number];

export interface SkeletonState {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  /** Skin id (null = none). */
  skin: Id | null;
  /** A skin key set the skin; `skinBeforeKeys` comes back at the next setup pose. */
  keyedSkin: boolean;
  skinBeforeKeys: Id | null;
  clock: number;
  /** Time passed to update() and not yet used by physics / particles (0 right after a frame). */
  pendingDt: number;
  particlePending: number;
  /** Text overrides by slot id (setText). */
  texts: Record<Id, string>;
  /** Physics constraint id → its simulation. */
  physics: Record<Id, { origin: PhysicsParticleState; tip: PhysicsParticleState; lastO: [number, number]; lastT: [number, number]; time: number; steps: number }>;
  particles: {
    steps: number;
    frac: number;
    /** Slot id → its emitter. */
    emitters: Record<Id, EmitterState>;
    /** Slot id → particles requested by emitParticles and not spawned yet. */
    bursts: Record<Id, number>;
  };
  /** Nested skeletons, in `skeleton.nested` order: clock and the animation playing. Absent when there are none. */
  nested?: { time: number; animation: Id | null }[];
}

/** One particle: x, y, vx, vy, age, life, size0, size1, rot0, rot1, spin. */
export type ParticleState = [number, number, number, number, number, number, number, number, number, number, number];

export interface EmitterState {
  /** Name of the particles attachment the emitter simulates (looked up on the slot like any attachment name). */
  attachment: string;
  cycle: number;
  steps: number;
  pending: number;
  acc: number;
  wasEmitting: boolean;
  /** The random generator's 32-bit state. */
  rng: number;
  /** Bone position at the previous step, null before the first. */
  lastX: number | null;
  lastY: number | null;
  particles: ParticleState[];
}

export interface TrackEntryState {
  /** Animation id. */
  animation: Id;
  loop: boolean;
  time: number;
  prevTime: number;
  speed: number;
  alpha: number;
  mixTime: number;
  mixDuration: number;
  mixCurve: Curve;
  completedLoops: number;
  /** Set (true) when the entry adds its pose on top of the tracks below; absent otherwise. */
  additive?: boolean;
  /** The entry this one fades in over, if a fade is running. */
  mixingFrom: TrackEntryState | null;
}

export interface AnimationStateState {
  defaultMix: number;
  defaultMixCurve: Curve;
  tracks: (TrackEntryState | null)[];
  queue: { track: number; entry: TrackEntryState; delay: number; mix: number }[];
}

export interface FadeState {
  /** State id; null for the layer's exit. */
  state: Id | null;
  time: number;
  prevTime: number;
  mixTime: number;
  mixDuration: number;
  curve: Curve;
}

export interface StateMachineState {
  /** State machine id. */
  id: Id;
  started: boolean;
  elapsed: number;
  /** Input id → value. */
  inputs: Record<Id, InputValue>;
  /** Triggers fired since the last advance (input ids). */
  fired: Id[];
  /** Per layer, in the machine's order. */
  layers: { id: Id; exited: boolean; fades: FadeState[] }[];
  pointer: { x: number; y: number; down: boolean };
  /** Listener ids the pointer is over (enter / exit) and pressed on (click). */
  hovered: Id[];
  pressed: Id[];
  /** Script overrides by bone / slot id, and emitters switched by listeners and states. */
  boneOverrides: Record<Id, Partial<Record<"x" | "y" | "rotation" | "scaleX" | "scaleY" | "shearX" | "shearY", number>>>;
  slotOverrides: Record<Id, { color?: string; attachment?: string | null }>;
  emitterOverrides: Record<Id, boolean>;
}

export const PLAYBACK_FORMAT = "openbone-playback";

/** Throw a clear error for something that isn't a version 1 snapshot. */
export function checkPlaybackState(s: unknown): asserts s is PlaybackState {
  const o = s as Partial<PlaybackState> | null;
  if (!o || o.format !== PLAYBACK_FORMAT || !o.skeleton) throw new Error("Not an OpenBone playback state");
  if (o.version !== 1) throw new Error(`Playback state version ${o.version} needs a newer runtime (this one reads version 1)`);
}

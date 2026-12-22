package com.openbone.runtime;

import com.openbone.runtime.data.AnimationData;
import com.openbone.runtime.data.Curve;
import java.util.concurrent.atomic.AtomicInteger;

/** An animation playing on a track of an {@link AnimationState}. */
public final class TrackEntry {
  private static final AtomicInteger COUNTER = new AtomicInteger();
  /** Owner id for the sounds this entry starts. */
  public final String uid = "entry_" + COUNTER.incrementAndGet();
  public final AnimationData animation;
  public final boolean loop;
  /** Total elapsed time (seconds, unwrapped). */
  public double time;
  public double prevTime = -1e-6;
  public double speed = 1, alpha = 1;
  /** The entry this one is fading in over (which may itself still be fading in over an older one). */
  public TrackEntry mixingFrom;
  public double mixTime, mixDuration;
  /** How the fade-in weight eases over {@link #mixDuration}: linear or a bezier, like key curves. */
  public Curve mixCurve = Curve.LINEAR;
  public double completedLoops;
  /**
   * Add this entry's change from the setup pose on top of the tracks below instead of replacing their pose: bone x, y,
   * rotation, scale and shear add (times {@link #alpha}); other keys (colours, attachments, constraint values) blend in
   * by {@link #alpha} as on any track. A fade on the track mixes the additive poses of its entries; this entry's flag
   * decides for the whole fade.
   */
  public boolean additive;

  public TrackEntry(AnimationData animation, boolean loop) {
    this.animation = animation;
    this.loop = loop;
  }

  public double duration() {
    return animation.duration();
  }

  public double localTime() {
    return Animations.localTime(animation, time, loop);
  }

  public boolean isComplete() {
    return !loop && time >= duration();
  }

  /** The eased fade-in weight, 0..1 (1 once the fade is over or when there is none). */
  public double mixWeight() {
    if (mixingFrom == null) return 1;
    double md = mixDuration == 0 || Double.isNaN(mixDuration) ? 1 : mixDuration;
    // Clamped: an overshooting curve (backOut) mustn't push the mix past either pose.
    return Math.min(1, Math.max(0, (mixCurve != null ? mixCurve : Curve.LINEAR).apply(Math.min(1, mixTime / md))));
  }
}

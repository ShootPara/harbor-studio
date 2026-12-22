package com.openbone.runtime;

import com.openbone.runtime.data.AnimationData;
import java.util.List;

/** One cross-fade that is fading in over an older pose: what it plays and its (eased) weight, 0..1. */
public final class MixLink {
  public final List<AnimationData> animations;
  public final double weight;

  public MixLink(List<AnimationData> animations, double weight) {
    this.animations = animations;
    this.weight = weight;
  }
}

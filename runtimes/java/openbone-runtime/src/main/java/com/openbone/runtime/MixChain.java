package com.openbone.runtime;

import java.util.List;

/**
 * Where an animation sits in a chain of cross-fades (a fade interrupted by another fade keeps fading out instead of
 * popping). {@link #newer}: the fades started after this one, newest first. {@link #weight}: this one's own eased
 * fade-in weight (1 when it isn't fading in).
 *
 * <p>Every blending value ends up a weighted mix of the chain and the pose underneath. Going from the newest fade to the
 * oldest, a fade that keys the value takes {@code remaining * weight} of it, and every fade (keying it or not) leaves
 * {@code remaining * (1 - weight)} for the older ones, so values a newer fade doesn't key ease towards the pose
 * underneath. Applied oldest first, each animation lerps by its share over what is left. With one fade this is
 * {@link MixOut}.
 */
public final class MixChain {
  public final List<MixLink> newer;
  public final double weight;

  public MixChain(List<MixLink> newer, double weight) {
    this.newer = newer;
    this.weight = weight;
  }
}

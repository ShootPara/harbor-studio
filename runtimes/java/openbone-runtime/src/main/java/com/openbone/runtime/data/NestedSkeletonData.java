package com.openbone.runtime.data;

import java.util.ArrayList;
import java.util.List;

/**
 * A nested skeleton: a whole skeleton put in a slot (a character holding an animated prop). Its bones, slots,
 * constraints and animations are ordinary parts of the document; this record says which they are and what plays on
 * them. Shown while the host {@link #slot} has an attachment; otherwise its bones are inactive and its constraints
 * skipped. Each frame its animation is applied at its clock (starting at {@link #offset}, advanced by dt × speed).
 */
public class NestedSkeletonData {
  public String id = "", name = "";
  /** Host slot id. */
  public String slot = "";
  /** Root bone id (its parent is a bone of the outer skeleton). */
  public String root = "";
  public final List<String> bones = new ArrayList<>();
  public final List<String> slots = new ArrayList<>();
  public final List<String> constraints = new ArrayList<>();
  public final List<String> animations = new ArrayList<>();
  /** The animation it plays (one of {@link #animations}), or null to hold its setup pose. */
  public String animation;
  public boolean loop = true;
  public double speed = 1;
  public double offset = 0;
}

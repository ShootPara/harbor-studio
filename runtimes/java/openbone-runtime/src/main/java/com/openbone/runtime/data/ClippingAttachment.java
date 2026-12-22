package com.openbone.runtime.data;

public class ClippingAttachment extends Attachment {
  public double[] vertices = new double[0];
  /** Slot id the mask ends at (inclusive), or null for never. */
  public String end;
  /** Draw the clipped slots only outside the outline instead of inside it. */
  public boolean inverse;

  public ClippingAttachment() {
    super("clipping");
  }
}

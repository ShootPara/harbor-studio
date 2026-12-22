package com.openbone.runtime.data;

/**
 * One timeline key. {@code value} is a Double (numbers), String (colours, attachment names, inherit modes), Boolean
 * (switches), null, double[] (deform offsets) or String[] (draw order slot ids).
 */
public class Key {
  public double time;
  public Object value;
  public Curve curve = Curve.LINEAR;
  /** Attachment keys: seconds over which the attachment shown before the key fades into this one (0 = none). */
  public double fade;
}

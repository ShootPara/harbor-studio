package com.openbone.runtime.data;

public class BoundingBoxAttachment extends Attachment {
  /** Flat {@code [x0, y0, ...]} polygon in slot-bone local space (or unused when weighted). */
  public double[] vertices = new double[0];
  /** Optional per-vertex bone influences (same layout as mesh weights), or null. */
  public MeshAttachment.VertexWeight[][] weights;
  /** A bounding circle instead of the polygon (slot-bone local centre and radius), or null. */
  public Circle circle;

  /** Centre and radius of a bounding circle in slot-bone local space. */
  public static final class Circle {
    public final double x, y, radius;

    public Circle(double x, double y, double radius) {
      this.x = x;
      this.y = y;
      this.radius = radius;
    }
  }

  public BoundingBoxAttachment() {
    super("boundingBox");
  }
}

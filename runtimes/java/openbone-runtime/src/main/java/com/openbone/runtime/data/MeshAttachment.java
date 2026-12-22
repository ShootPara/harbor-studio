package com.openbone.runtime.data;

public class MeshAttachment extends Attachment {
  public String image, color = "#ffffffff";
  public double[] uvs, vertices;
  public int[] triangles;
  /** Per vertex: its bone influences, or null for an unweighted mesh. */
  public VertexWeight[][] weights;
  public int hull;
  /**
   * Vertex colours (hex, one per vertex), multiplied with the image, {@link #color} and the slot tint; null when unset.
   * Ignored unless there is exactly one per vertex.
   */
  public String[] colors;
  /** Linked mesh info, or null. */
  public Linked linked;

  private String[] parsedFrom;
  private double[] parsed;

  public MeshAttachment() {
    super("mesh");
  }

  /** {@link #colors} parsed to RGBA (4 per vertex, float32 like the reference), cached per array; null when unset. */
  public double[] parsedColors() {
    if (colors == null) return null;
    if (parsedFrom != colors) {
      double[] p = new double[colors.length * 4];
      for (int i = 0; i < colors.length; i++) {
        double[] c = com.openbone.runtime.MathUtil.parseHex(colors[i] != null ? colors[i] : "#ffffff");
        for (int k = 0; k < 4; k++) p[i * 4 + k] = (float) c[k];
      }
      parsed = p;
      parsedFrom = colors;
    }
    return parsed;
  }

  public static class VertexWeight {
    public String bone;
    public double x, y, weight;
  }

  public static class Linked {
    public String mesh, slot, skin;
    public boolean deform;
  }
}

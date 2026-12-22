package com.openbone.runtime;

import com.openbone.runtime.data.Curve;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Playback state (runtime/playback-state.ts, docs/runtime-spec.md §13): a snapshot of everything that moves while an
 * instance plays (the animation tracks or the state machine, physics, particles, skin and placement) as plain JSON, the
 * same in every runtime. Snapshots are {@code Map<String,Object>} trees as {@link Json#parse} returns them; use
 * {@link Json#stringify} / {@link Json#parse} to store or send them.
 */
public final class PlaybackState {
  private PlaybackState() {}

  public static final String FORMAT = "openbone-playback";
  public static final int VERSION = 1;

  /** Throw a clear error for something that isn't a version 1 snapshot. */
  public static void check(Object s) {
    Map<String, Object> o = map(s);
    Object f = o.get("format"), sk = o.get("skeleton");
    if (!FORMAT.equals(f) || !JsNum.truthy(sk)) throw new IllegalArgumentException("Not an OpenBone playback state");
    Object v = o.get("version");
    if (!(v instanceof Number && ((Number) v).doubleValue() == VERSION))
      throw new IllegalArgumentException("Playback state version " + JsNum.str(v) + " needs a newer runtime (this one reads version 1)");
  }

  /** Parse snapshot JSON text into a map. */
  @SuppressWarnings("unchecked")
  public static Map<String, Object> parse(String json) {
    Object v;
    try {
      v = Json.parse(json);
    } catch (RuntimeException e) {
      throw new IllegalArgumentException("Not an OpenBone playback state (invalid JSON)", e);
    }
    if (!(v instanceof Map)) throw new IllegalArgumentException("Not an OpenBone playback state");
    return (Map<String, Object>) v;
  }

  // ---------------- Reading helpers (lenient, like the C++ port) ----------------

  @SuppressWarnings("unchecked")
  static Map<String, Object> map(Object v) {
    return v instanceof Map ? (Map<String, Object>) v : Collections.emptyMap();
  }

  @SuppressWarnings("unchecked")
  static List<Object> list(Object v) {
    if (v instanceof List) return (List<Object>) v;
    if (v instanceof double[]) {
      List<Object> out = new ArrayList<>();
      for (double d : (double[]) v) out.add(d);
      return out;
    }
    return Collections.emptyList();
  }

  static double num(Object v) {
    return v instanceof Number ? ((Number) v).doubleValue() : 0;
  }

  static double num(Map<String, Object> o, String k, double def) {
    Object v = o.get(k);
    return v instanceof Number ? ((Number) v).doubleValue() : def;
  }

  static boolean bool(Map<String, Object> o, String k) {
    return Boolean.TRUE.equals(o.get(k));
  }

  static String str(Map<String, Object> o, String k) {
    Object v = o.get(k);
    return v instanceof String ? (String) v : null;
  }

  /** A JSON number as a uint32 (ToUint32: truncated, modulo 2^32). */
  static long uint32(double v) {
    if (!Double.isFinite(v)) return 0;
    double m = (v < 0 ? Math.ceil(v) : Math.floor(v)) % 4294967296.0;
    if (m < 0) m += 4294967296.0;
    return (long) m;
  }

  /** A curve as JSON: "linear", "stepped" or [x1, y1, x2, y2]. */
  static Object curveJson(Curve c) {
    if (c == null || c.kind == 0) return "linear";
    if (c.kind == 1) return "stepped";
    return new double[] {c.bezier[0], c.bezier[1], c.bezier[2], c.bezier[3]};
  }

  static Curve curveFrom(Object v) {
    if ("stepped".equals(v)) return Curve.STEPPED;
    List<Object> a = list(v);
    if (a.size() >= 4) return Curve.bezier(num(a.get(0)), num(a.get(1)), num(a.get(2)), num(a.get(3)));
    return Curve.LINEAR;
  }
}

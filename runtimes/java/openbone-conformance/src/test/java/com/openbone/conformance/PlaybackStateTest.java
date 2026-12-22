package com.openbone.conformance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.openbone.runtime.Bone;
import com.openbone.runtime.DrawItem;
import com.openbone.runtime.Json;
import com.openbone.runtime.OpenBoneInstance;
import com.openbone.runtime.ScriptHost;
import com.openbone.runtime.data.AtlasData;
import com.openbone.runtime.data.DocumentLoader;
import com.openbone.runtime.data.OpenBoneDocument;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;

/** Playback state save / restore / clone (spec §13) and atlas pages per skin (spec §8.7). */
class PlaybackStateTest {
  private static final double DT = 1.0 / 60;

  private static OpenBoneDocument load(String path) throws IOException {
    return DocumentLoader.load(Files.readAllBytes(ConformanceTest.repo().resolve(path)));
  }

  /** Bone world matrices and the draw list, at full precision. */
  private static String frame(OpenBoneInstance inst) {
    StringBuilder b = new StringBuilder();
    for (Bone bone : inst.skeleton.bones)
      b.append(bone.world.a).append(',').append(bone.world.b).append(',').append(bone.world.c).append(',').append(bone.world.d).append(',')
          .append(bone.world.x).append(',').append(bone.world.y).append(';');
    for (DrawItem d : inst.drawList()) {
      b.append('\n').append(d.slot.data.name).append('/').append(d.attachment.name).append(' ').append(d.texture == null ? null : d.texture.id)
          .append(Arrays.toString(d.vertices)).append(Arrays.toString(d.uvs)).append(Arrays.toString(d.indices)).append(Arrays.toString(d.color));
      if (d.colors != null) b.append(Arrays.toString(d.colors));
    }
    return b.toString();
  }

  /** Run {@code start} + n frames, restore a snapshot (and a clone) and check the next m frames match the original's. */
  private static void continuesExactly(OpenBoneDocument doc, ScriptHost host, Consumer<OpenBoneInstance> start, int n, int m) {
    OpenBoneInstance a = new OpenBoneInstance(doc, host);
    start.accept(a);
    a.advance(0);
    for (int i = 0; i < n; i++) a.advance(DT);
    String saved = a.saveStateJson();
    OpenBoneInstance b = new OpenBoneInstance(doc, host);
    b.restoreState(saved);
    OpenBoneInstance c = a.clone();
    assertEquals(frame(a), frame(b), "restored pose");
    assertEquals(frame(a), frame(c), "cloned pose");
    for (int i = 0; i < m; i++) {
      a.advance(DT);
      b.advance(DT);
      c.advance(DT);
      String want = frame(a);
      assertEquals(want, frame(b), "restored frame " + i);
      assertEquals(want, frame(c), "cloned frame " + i);
    }
    a.dispose();
    b.dispose();
    c.dispose();
  }

  @Test
  void animationWithPhysicsAndParticlesContinuesExactly() throws IOException {
    OpenBoneDocument doc = load("conformance/fixtures/dynamics.obone");
    continuesExactly(doc, null, inst -> inst.play(doc.animations.get(0).name, true), 45, 90);
  }

  @Test
  void stateMachineContinuesExactly() throws IOException {
    OpenBoneDocument doc = load("examples/windswept.obone");
    ScriptHost host = ConformanceTest.scriptHost();
    continuesExactly(doc, host, inst -> {
      inst.useStateMachine("scene");
      inst.stateMachine.fire("gust");
      inst.stateMachine.setInput("musicOff", true);
    }, 40, 90);
  }

  @Test
  @SuppressWarnings("unchecked")
  void jsonRoundTripsAndRngIsUnsigned() throws IOException {
    OpenBoneDocument doc = load("examples/windswept.obone");
    OpenBoneInstance a = new OpenBoneInstance(doc, ConformanceTest.scriptHost());
    a.useStateMachine("scene");
    for (int i = 0; i < 120; i++) a.advance(DT);
    String json = a.saveStateJson();
    OpenBoneInstance b = new OpenBoneInstance(doc, ConformanceTest.scriptHost());
    b.restoreState((Map<String, Object>) Json.parse(json));
    assertEquals(Json.parse(json), Json.parse(b.saveStateJson()));
    assertFalse(json.contains("NaN") || json.contains("Infinity"));
    Map<String, Object> st = (Map<String, Object>) Json.parse(json);
    Map<String, Object> particles = (Map<String, Object>) ((Map<String, Object>) st.get("skeleton")).get("particles");
    Map<String, Object> emitters = (Map<String, Object>) particles.get("emitters");
    assertFalse(emitters.isEmpty(), "windswept has emitters");
    for (Object e : emitters.values()) {
      double rng = ((Number) ((Map<String, Object>) e).get("rng")).doubleValue();
      assertTrue(rng >= 0 && rng < 4294967296.0 && rng == Math.floor(rng), "rng " + rng);
    }
    assertNotNull(st.get("stateMachine"));
    assertNull(st.get("animationState"));
    // An animation snapshot stops the state machine.
    OpenBoneInstance c = new OpenBoneInstance(doc);
    c.play(doc.animations.get(0).name, true);
    c.advance(0.5);
    b.restoreState(c.saveState());
    assertNull(b.stateMachine);
    assertEquals(frame(c), frame(b));
  }

  @Test
  void rejectsOtherFormatsAndNewerVersions() throws IOException {
    OpenBoneDocument doc = load("conformance/fixtures/dynamics.obone");
    OpenBoneInstance inst = new OpenBoneInstance(doc);
    Map<String, Object> st = inst.saveState();
    st.put("version", 2);
    IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> inst.restoreState(st));
    assertTrue(e.getMessage().contains("newer runtime"), e.getMessage());
    assertEquals("Playback state version 2 needs a newer runtime (this one reads version 1)", e.getMessage());
    st.put("version", 1);
    st.remove("format");
    e = assertThrows(IllegalArgumentException.class, () -> inst.restoreState(st));
    assertEquals("Not an OpenBone playback state", e.getMessage());
    e = assertThrows(IllegalArgumentException.class, () -> inst.restoreState("{\"format\":\"openbone-playback\",\"version\":1}"));
    assertEquals("Not an OpenBone playback state", e.getMessage());
    // A state machine snapshot of another machine is refused by the machine itself.
    OpenBoneDocument ws = load("examples/windswept.obone");
    OpenBoneInstance w = new OpenBoneInstance(ws);
    Map<String, Object> sm = w.useStateMachine("scene").saveState();
    sm.put("id", "nope");
    e = assertThrows(IllegalArgumentException.class, () -> w.stateMachine.restoreState(sm));
    assertTrue(e.getMessage().startsWith("Playback state is for state machine \"nope\""), e.getMessage());
  }

  @Test
  @SuppressWarnings("unchecked")
  void atlasPagesForSkins() throws IOException {
    Map<String, Object> tree = (Map<String, Object>) Json.parse(new String(Files.readAllBytes(ConformanceTest.repo().resolve("conformance/fixtures/skinsAndFades.obone")), "UTF-8"));
    List<Object> pages = new ArrayList<>();
    pages.add(page("p_shared", null));
    pages.add(page("p_knight", "skin_6b7in6r"));
    pages.add(page("p_royal", "skin_2dmbq6s"));
    Map<String, Object> atlas = new LinkedHashMap<>();
    atlas.put("pages", pages);
    atlas.put("regions", new ArrayList<>());
    atlas.put("perSkin", true);
    tree.put("atlas", atlas);
    OpenBoneDocument doc = DocumentLoader.fromTree(tree);
    assertTrue(doc.atlas.perSkin);
    assertNull(doc.atlas.pages.get(0).skin);
    assertEquals("skin_6b7in6r", doc.atlas.pages.get(1).skin);
    assertEquals(Arrays.asList("p_shared", "p_knight"), ids(doc.atlasPagesForSkins("knight")));
    assertEquals(Arrays.asList("p_shared", "p_royal"), ids(doc.atlasPagesForSkins("skin_2dmbq6s")));
    assertEquals(Arrays.asList("p_shared", "p_knight", "p_royal"), ids(doc.atlasPagesForSkins("royal", "knight")));
    assertEquals(Arrays.asList("p_shared"), ids(doc.atlasPagesForSkins((String) null)));
    assertEquals(Arrays.asList("p_shared"), ids(doc.atlasPagesForSkins("nobody", "default")));
    assertEquals(Arrays.asList("p_shared"), ids(doc.atlasPagesForSkins()));
  }

  private static Map<String, Object> page(String id, String skin) {
    Map<String, Object> p = new LinkedHashMap<>();
    p.put("id", id);
    p.put("name", id);
    p.put("src", "data:,");
    p.put("width", 64.0);
    p.put("height", 64.0);
    if (skin != null) p.put("skin", skin);
    return p;
  }

  private static List<String> ids(List<AtlasData.Page> pages) {
    List<String> out = new ArrayList<>();
    for (AtlasData.Page p : pages) out.add(p.id);
    return out;
  }
}

package com.openbone.conformance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.openbone.runtime.Json;
import com.openbone.runtime.OpenBoneInstance;
import com.openbone.runtime.Slot;
import com.openbone.runtime.data.DocumentLoader;
import com.openbone.runtime.data.OpenBoneDocument;
import com.openbone.runtime.data.SkinData;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * Skin sets (spec §8.1). skinSets: hat (head, feather on the plume slot, skin bone plume), coat (cloak), gold (head);
 * sets outfit = hat + coat, parade = hat + gold.
 */
class SkinSetsTest {
  private static OpenBoneDocument doc() throws IOException {
    return DocumentLoader.load(Files.readAllBytes(ConformanceTest.repo().resolve("conformance/fixtures/skinSets.obone")));
  }

  @Test
  void aSetIsOneCombinedSkin() throws IOException {
    OpenBoneDocument d = doc();
    assertEquals(2, d.skeleton.skinSets.size());
    SkinData parade = d.findSkin("parade"), hat = d.findSkin("hat"), gold = d.findSkin("gold");
    assertEquals(d.skeleton.skinSets.get(1).id, parade.id);
    assertSame(parade, d.findSkin(d.skeleton.skinSets.get(1).id));
    String head = d.skeleton.slots.stream().filter(s -> s.name.equals("head")).findFirst().get().id;
    String plume = d.skeleton.slots.stream().filter(s -> s.name.equals("plume")).findFirst().get().id;
    // A later skin wins on the same slot and name; the earlier skin's others stay.
    assertSame(gold.get(head, "head"), parade.get(head, "head"));
    assertSame(hat.get(plume, "feather"), parade.get(plume, "feather"));
    assertEquals(hat.bones, parade.bones);
    assertNull(d.findSkin("nope"));
  }

  @Test
  @SuppressWarnings("unchecked")
  void setSkinSaveAndRestore() throws IOException {
    OpenBoneDocument d = doc();
    OpenBoneInstance inst = new OpenBoneInstance(d);
    inst.skeleton.setSkin("parade");
    inst.advance(0);
    assertTrue(inst.skeleton.findBone("plume").active);
    Slot head = inst.skeleton.findSlot("head");
    assertSame(d.findSkin("gold").get(head.data.id, "head"), inst.skeleton.getAttachment(head));
    Map<String, Object> st = (Map<String, Object>) Json.parse(inst.saveStateJson());
    assertEquals(d.skeleton.skinSets.get(1).id, ((Map<String, Object>) st.get("skeleton")).get("skin"));
    OpenBoneInstance copy = new OpenBoneInstance(d);
    copy.restoreState(inst.saveStateJson());
    assertSame(inst.skeleton.skin, copy.skeleton.skin);
  }
}

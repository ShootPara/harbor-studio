package com.openbone.conformance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.openbone.runtime.Animations;
import com.openbone.runtime.DrawItem;
import com.openbone.runtime.Skeleton;
import com.openbone.runtime.data.DocumentLoader;
import com.openbone.runtime.data.OpenBoneDocument;
import com.openbone.runtime.data.RegionAttachment;
import java.util.Locale;
import org.junit.jupiter.api.Test;

/** Skin keys and attachment fades (mirrors packages/runtime/test/skin-keys-fades.test.ts). */
class SkinKeysAndFadesTest {
  // A head slot with a region in the default skin and another in skin "armor"; an eyes slot (alpha 128/255) with two
  // regions. Animations: "skins" keys armor then null (and has an unknown timeline target), "fade" fades eyes -> shut
  // at 1 over 0.4 s, "first" has a first key with a fade and a fade to nothing, "appear" fades in from nothing.
  private static final String DOC = "{\"format\":\"openbone\",\"version\":1,\"name\":\"skins\",\"width\":800,\"height\":600,\"originX\":400,\"originY\":450,\"background\":null,\"fps\":30,\"images\":[{\"id\":\"img_face\",\"name\":\"face\",\"src\":\"data:,\",\"width\":20,\"height\":20},{\"id\":\"img_helmet\",\"name\":\"helmet\",\"src\":\"data:,\",\"width\":20,\"height\":20},{\"id\":\"img_eyes\",\"name\":\"eyes\",\"src\":\"data:,\",\"width\":20,\"height\":20},{\"id\":\"img_shut\",\"name\":\"shut\",\"src\":\"data:,\",\"width\":20,\"height\":20}],\"skeleton\":{\"bones\":[{\"id\":\"bone_root\",\"name\":\"root\",\"parent\":null,\"length\":0,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"},{\"id\":\"bone_head\",\"name\":\"head\",\"parent\":\"bone_root\",\"length\":40,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"}],\"slots\":[{\"id\":\"slot_head\",\"name\":\"head\",\"bone\":\"bone_head\",\"color\":\"#ffffff\",\"attachment\":\"head\",\"blend\":\"normal\"},{\"id\":\"slot_eyes\",\"name\":\"eyes\",\"bone\":\"bone_head\",\"color\":\"#ffffff80\",\"attachment\":\"eyes\",\"blend\":\"normal\"}],\"skins\":[{\"id\":\"skin_default\",\"name\":\"default\",\"attachments\":{\"slot_head\":{\"head\":{\"type\":\"region\",\"name\":\"head\",\"image\":\"img_face\",\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"width\":20,\"height\":20,\"color\":\"#ffffff\"}},\"slot_eyes\":{\"eyes\":{\"type\":\"region\",\"name\":\"eyes\",\"image\":\"img_eyes\",\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"width\":20,\"height\":20,\"color\":\"#ffffff\"},\"shut\":{\"type\":\"region\",\"name\":\"shut\",\"image\":\"img_shut\",\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"width\":20,\"height\":20,\"color\":\"#ffffff\"}}}},{\"id\":\"skin_armor\",\"name\":\"armor\",\"attachments\":{\"slot_head\":{\"head\":{\"type\":\"region\",\"name\":\"head\",\"image\":\"img_helmet\",\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"width\":20,\"height\":20,\"color\":\"#ffffff\"}}}}],\"ik\":[],\"transform\":[],\"path\":[],\"physics\":[]},\"events\":[],\"animations\":[{\"id\":\"anim_skins\",\"name\":\"skins\",\"duration\":2,\"timelines\":[{\"target\":\"skin\",\"id\":\"skeleton\",\"property\":\"skin\",\"keys\":[{\"time\":0.5,\"value\":\"skin_armor\",\"curve\":\"linear\"},{\"time\":1,\"value\":null,\"curve\":\"linear\"}]},{\"target\":\"future\",\"id\":\"x\",\"property\":\"y\",\"keys\":[{\"time\":0,\"value\":1}]}],\"events\":[]},{\"id\":\"anim_fade\",\"name\":\"fade\",\"duration\":2,\"timelines\":[{\"target\":\"slot\",\"id\":\"slot_eyes\",\"property\":\"attachment\",\"keys\":[{\"time\":0,\"value\":\"eyes\",\"curve\":\"linear\"},{\"time\":1,\"value\":\"shut\",\"curve\":\"linear\",\"fade\":0.4}]}],\"events\":[]},{\"id\":\"anim_first\",\"name\":\"first\",\"duration\":2,\"timelines\":[{\"target\":\"slot\",\"id\":\"slot_eyes\",\"property\":\"attachment\",\"keys\":[{\"time\":0.5,\"value\":\"shut\",\"curve\":\"linear\",\"fade\":0.5},{\"time\":1.5,\"value\":null,\"curve\":\"linear\",\"fade\":0.2}]}],\"events\":[]},{\"id\":\"anim_appear\",\"name\":\"appear\",\"duration\":2,\"timelines\":[{\"target\":\"slot\",\"id\":\"slot_eyes\",\"property\":\"attachment\",\"keys\":[{\"time\":0,\"value\":null,\"curve\":\"linear\"},{\"time\":1,\"value\":\"shut\",\"curve\":\"linear\",\"fade\":0.4}]}],\"events\":[]}],\"stateMachines\":[],\"scripts\":[]}";

  /** Pose at t like a frame does: "image:alpha" per eyes item (alphas relative to the slot's 128/255), image for others. */
  private static String pose(Skeleton sk, OpenBoneDocument doc, int anim, double t) {
    sk.setToSetupPose();
    Animations.apply(sk, doc.animations.get(anim), t, 1);
    sk.updateWorldTransform();
    StringBuilder out = new StringBuilder();
    for (DrawItem d : sk.drawList()) {
      String image = ((RegionAttachment) d.attachment).image;
      if (d.slot.name().equals("eyes")) out.append(String.format(Locale.ROOT, "%s:%.3f;", image, d.color[3] * 255 / 128));
      else out.append(image).append(';');
    }
    return out.toString();
  }

  @Test
  void skinKeysSwitchAndTheSetupPosePutsTheGamesSkinBack() {
    OpenBoneDocument doc = DocumentLoader.fromJson(DOC);
    Skeleton sk = new Skeleton(doc);
    assertEquals("img_helmet;img_eyes:1.000;", pose(sk, doc, 0, 0.7));
    assertEquals("skin_armor", sk.skin.id);
    // null: back to the skin set from outside (none here).
    assertEquals("img_face;img_eyes:1.000;", pose(sk, doc, 0, 1.2));
    pose(sk, doc, 0, 0.7);
    sk.setToSetupPose();
    assertNull(sk.skin);
    // The game's skin is what null and the setup pose return to.
    sk.setSkin("armor");
    assertEquals("img_helmet;img_eyes:1.000;", pose(sk, doc, 0, 1.2));
    sk.setToSetupPose();
    assertEquals("skin_armor", sk.skin.id);
  }

  @Test
  void fadesTheOldAttachmentOutUnderTheNewOne() {
    OpenBoneDocument doc = DocumentLoader.fromJson(DOC);
    assertEquals(0.4, doc.animations.get(1).timelines.get(0).keys[1].fade);
    Skeleton sk = new Skeleton(doc);
    assertEquals("img_face;img_eyes:1.000;", pose(sk, doc, 1, 0.9));
    // p = 0.25: old at full, new at 0.5; p = 0.75: old at 0.5, new at full.
    assertEquals("img_face;img_eyes:1.000;img_shut:0.500;", pose(sk, doc, 1, 1.1));
    assertEquals("img_face;img_eyes:0.500;img_shut:1.000;", pose(sk, doc, 1, 1.3));
    assertEquals("img_face;img_shut:1.000;", pose(sk, doc, 1, 1.5));
    // The slot's own colour is untouched.
    assertEquals(128.0 / 255, sk.slots.get(1).color[3], 1e-9);
  }

  @Test
  void fadesFromWhatTheSlotShowsOnAFirstKeyAndToOrFromNothing() {
    OpenBoneDocument doc = DocumentLoader.fromJson(DOC);
    Skeleton sk = new Skeleton(doc);
    // Before a first key with a fade, the setup attachment stays.
    assertEquals("img_face;img_eyes:1.000;", pose(sk, doc, 2, 0.2));
    assertEquals("img_face;img_eyes:1.000;img_shut:0.500;", pose(sk, doc, 2, 0.625));
    // Only the old side: 1 - p.
    assertEquals("img_face;img_shut:0.500;", pose(sk, doc, 2, 1.6));
    assertEquals("img_face;", pose(sk, doc, 2, 1.8));
    // Only the new side: p.
    assertEquals("img_face;", pose(sk, doc, 3, 0.9));
    assertEquals("img_face;img_shut:0.250;", pose(sk, doc, 3, 1.1));
    assertEquals("img_face;img_shut:1.000;", pose(sk, doc, 3, 1.5));
  }
}

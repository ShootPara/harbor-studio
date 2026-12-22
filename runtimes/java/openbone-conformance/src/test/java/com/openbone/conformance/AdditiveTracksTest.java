package com.openbone.conformance;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.openbone.runtime.Bone;
import com.openbone.runtime.OpenBoneInstance;
import com.openbone.runtime.TrackEntry;
import com.openbone.runtime.data.BoneData;
import com.openbone.runtime.data.DocumentLoader;
import com.openbone.runtime.data.Inherit;
import com.openbone.runtime.data.OpenBoneDocument;
import java.io.IOException;
import java.nio.file.Files;
import org.junit.jupiter.api.Test;

/**
 * Additive animation tracks (spec §6). layers: hip &gt; torso &gt; arm; walk keys hip x, torso and arm rotation; breathe
 * keys torso rotation and scaleY, arm rotation and the chest colour; recoil keys torso rotation, hip x and the arm's
 * inherit mode.
 */
class AdditiveTracksTest {
  private static final String[] NAMES = {"hip", "torso", "arm"};

  private static OpenBoneDocument doc() throws IOException {
    return DocumentLoader.load(Files.readAllBytes(ConformanceTest.repo().resolve("conformance/fixtures/layers.obone")));
  }

  private static double[] pose(OpenBoneInstance inst) {
    double[] out = new double[NAMES.length * 5];
    for (int i = 0; i < NAMES.length; i++) {
      Bone b = inst.skeleton.findBone(NAMES[i]);
      System.arraycopy(new double[] {b.x, b.y, b.rotation, b.scaleX, b.scaleY}, 0, out, i * 5, 5);
    }
    return out;
  }

  private static double[] setup(OpenBoneInstance inst) {
    double[] out = new double[NAMES.length * 5];
    for (int i = 0; i < NAMES.length; i++) {
      BoneData d = inst.skeleton.findBone(NAMES[i]).data;
      System.arraycopy(new double[] {d.x, d.y, d.rotation, d.scaleX, d.scaleY}, 0, out, i * 5, 5);
    }
    return out;
  }

  /** The pose one animation alone gives at {@code t} seconds. */
  private static OpenBoneInstance alone(String anim, double t) throws IOException {
    OpenBoneInstance inst = new OpenBoneInstance(doc());
    inst.play(anim, true);
    inst.advance(0);
    inst.advance(t);
    return inst;
  }

  private static void close(double[] want, double[] got, double eps) {
    assertEquals(want.length, got.length);
    for (int i = 0; i < want.length; i++) assertEquals(want[i], got[i], eps, "value " + i);
  }

  private static double[] plusChange(double[] base, double[] anim, double[] setup) {
    double[] out = new double[base.length];
    for (int k = 0; k < base.length; k++) out[k] = base[k] + (anim[k] - setup[k]);
    return out;
  }

  @Test
  void addsTheChangeFromTheSetupPoseToTheTracksBelow() throws IOException {
    OpenBoneInstance inst = new OpenBoneInstance(doc());
    inst.animationState.setAnimation(0, "walk", true, 0);
    inst.animationState.setAnimation(1, "breathe", true, 0).additive = true;
    inst.advance(0);
    inst.advance(0.4);
    OpenBoneInstance breathe = alone("breathe", 0.4);
    close(plusChange(pose(alone("walk", 0.4)), pose(breathe), setup(inst)), pose(inst), 1e-6);
    // The chest colour is not additive: it blends in fully, as on any track.
    assertArrayEquals(breathe.skeleton.slots.get(0).color, inst.skeleton.slots.get(0).color);
  }

  @Test
  void alphaScalesTheAddedChange() throws IOException {
    OpenBoneInstance[] runs = new OpenBoneInstance[2];
    double[] alphas = {1, 0.5};
    for (int r = 0; r < 2; r++) {
      OpenBoneInstance inst = new OpenBoneInstance(doc());
      inst.animationState.setAnimation(0, "walk", true, 0);
      TrackEntry e = inst.animationState.setAnimation(1, "breathe", true, 0);
      e.additive = true;
      e.alpha = alphas[r];
      inst.advance(0);
      inst.advance(0.6);
      runs[r] = inst;
    }
    Bone full = runs[0].skeleton.findBone("torso"), half = runs[1].skeleton.findBone("torso");
    Bone walk = alone("walk", 0.6).skeleton.findBone("torso");
    assertEquals((full.rotation - walk.rotation) / 2, half.rotation - walk.rotation, 1e-6);
    assertEquals((full.scaleY - walk.scaleY) / 2, half.scaleY - walk.scaleY, 1e-6);
  }

  @Test
  void overNothingPosesLikeTheAnimationAlone() throws IOException {
    OpenBoneInstance inst = new OpenBoneInstance(doc());
    inst.animationState.setAnimation(0, "breathe", true, 0).additive = true;
    inst.advance(0);
    inst.advance(0.3);
    close(pose(alone("breathe", 0.3)), pose(inst), 1e-6);
  }

  @Test
  void aFadeBetweenAdditiveEntriesEndsOnTheNewOneWithNoPop() throws IOException {
    OpenBoneInstance inst = new OpenBoneInstance(doc());
    inst.animationState.setAnimation(0, "walk", true, 0);
    inst.animationState.setAnimation(1, "breathe", true, 0).additive = true;
    inst.advance(0);
    inst.advance(0.5);
    double[] before = pose(inst);
    inst.animationState.setAnimation(1, "recoil", false, 0.2).additive = true;
    inst.advance(0);
    close(before, pose(inst), 1e-6);
    inst.advance(0.3);
    // Fade over: walk at 0.8 plus recoil's change at 0.3.
    close(plusChange(pose(alone("walk", 0.8)), pose(alone("recoil", 0.3)), setup(inst)), pose(inst), 1e-5);
  }

  @Test
  void anInheritKeySwitchesTheModeOnlyFromAHalfMixedEntry() throws IOException {
    assertEquals(Inherit.noRotation, armInherit(1));
    assertEquals(Inherit.normal, armInherit(0.4));
  }

  private static Inherit armInherit(double alpha) throws IOException {
    OpenBoneInstance inst = new OpenBoneInstance(doc());
    inst.animationState.setAnimation(0, "walk", true, 0);
    TrackEntry e = inst.animationState.setAnimation(1, "recoil", false, 0);
    e.additive = true;
    e.alpha = alpha;
    inst.advance(0);
    inst.advance(0.2);
    return inst.skeleton.findBone("arm").inherit;
  }

  @Test
  void isKeptBySaveStateAndRestoreState() throws IOException {
    OpenBoneInstance a = new OpenBoneInstance(doc());
    a.animationState.setAnimation(0, "walk", true, 0);
    a.animationState.setAnimation(1, "breathe", true, 0).additive = true;
    a.advance(0);
    a.advance(0.7);
    String st = a.saveStateJson();
    assertTrue(st.contains("\"additive\":true"), st);
    OpenBoneInstance b = new OpenBoneInstance(doc());
    b.restoreState(st);
    for (int i = 0; i < 30; i++) {
      a.advance(1.0 / 60);
      b.advance(1.0 / 60);
    }
    assertArrayEquals(pose(a), pose(b));
  }
}

package com.openbone.conformance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.openbone.runtime.AnimationState;
import com.openbone.runtime.Bone;
import com.openbone.runtime.OpenBoneInstance;
import com.openbone.runtime.Skeleton;
import com.openbone.runtime.StateMachineInstance;
import com.openbone.runtime.TrackEntry;
import com.openbone.runtime.data.Curve;
import com.openbone.runtime.data.DocumentLoader;
import com.openbone.runtime.data.OpenBoneDocument;
import java.util.function.ToDoubleFunction;
import org.junit.jupiter.api.Test;

/** Cross-fade chains and eased cross-fades (mirrors packages/runtime/test/mix-chain.test.ts). */
class MixChainTest {
  // Three poses of bone "b" (x = -100, 0, +100, rotation 0/90/180; "a" also keys only-a's y = 50), and a state machine
  // "sm" whose number input "to" jumps between them with 1 s transitions eased by EASE.
  private static final String POSES = "{\"format\":\"openbone\",\"version\":1,\"name\":\"poses\",\"width\":800,\"height\":600,\"originX\":400,\"originY\":450,\"background\":null,\"fps\":30,\"images\":[],\"skeleton\":{\"bones\":[{\"id\":\"bone_cqsqj01\",\"name\":\"root\",\"parent\":null,\"length\":0,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"},{\"id\":\"bone_ie6ff02\",\"name\":\"b\",\"parent\":\"bone_cqsqj01\",\"length\":50,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"},{\"id\":\"bone_1llb503\",\"name\":\"only-a\",\"parent\":\"bone_cqsqj01\",\"length\":50,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"}],\"slots\":[],\"skins\":[{\"id\":\"skin_default\",\"name\":\"default\",\"attachments\":{}}],\"ik\":[],\"transform\":[],\"path\":[],\"physics\":[]},\"events\":[],\"animations\":[{\"id\":\"anim_jbde804\",\"name\":\"a\",\"duration\":1,\"timelines\":[{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"x\",\"keys\":[{\"time\":0,\"value\":-100,\"curve\":\"linear\"}]},{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"rotation\",\"keys\":[{\"time\":0,\"value\":0,\"curve\":\"linear\"}]},{\"target\":\"bone\",\"id\":\"bone_1llb503\",\"property\":\"y\",\"keys\":[{\"time\":0,\"value\":50,\"curve\":\"linear\"}]}],\"events\":[]},{\"id\":\"anim_040j605\",\"name\":\"b\",\"duration\":1,\"timelines\":[{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"x\",\"keys\":[{\"time\":0,\"value\":0,\"curve\":\"linear\"}]},{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"rotation\",\"keys\":[{\"time\":0,\"value\":90,\"curve\":\"linear\"}]}],\"events\":[]},{\"id\":\"anim_9sgkc06\",\"name\":\"c\",\"duration\":1,\"timelines\":[{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"x\",\"keys\":[{\"time\":0,\"value\":100,\"curve\":\"linear\"}]},{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"rotation\",\"keys\":[{\"time\":0,\"value\":180,\"curve\":\"linear\"}]}],\"events\":[]}],\"stateMachines\":[{\"id\":\"sm_ugkpm07\",\"name\":\"sm\",\"inputs\":[{\"id\":\"in_zcbmo08\",\"name\":\"to\",\"type\":\"number\",\"default\":0}],\"bindings\":[],\"layers\":[{\"id\":\"sm_ugkpm07_layer1\",\"name\":\"Layer 1\",\"entry\":\"st_7bcny09\",\"states\":[{\"id\":\"st_7bcny09\",\"name\":\"a\",\"type\":\"animation\",\"animation\":\"anim_jbde804\",\"loop\":true,\"speed\":1,\"x\":160,\"y\":80},{\"id\":\"st_upqjp0a\",\"name\":\"b\",\"type\":\"animation\",\"animation\":\"anim_040j605\",\"loop\":true,\"speed\":1,\"x\":340,\"y\":80},{\"id\":\"st_fmear0b\",\"name\":\"c\",\"type\":\"animation\",\"animation\":\"anim_9sgkc06\",\"loop\":true,\"speed\":1,\"x\":520,\"y\":80}],\"transitions\":[{\"id\":\"tr_it4xt0c\",\"from\":\"@any\",\"to\":\"st_7bcny09\",\"conditions\":[{\"input\":\"in_zcbmo08\",\"op\":\"==\",\"value\":0}],\"duration\":1,\"curve\":[0.42,0,0.58,1],\"exitTime\":null},{\"id\":\"tr_ospby0d\",\"from\":\"@any\",\"to\":\"st_upqjp0a\",\"conditions\":[{\"input\":\"in_zcbmo08\",\"op\":\"==\",\"value\":1}],\"duration\":1,\"curve\":[0.42,0,0.58,1],\"exitTime\":null},{\"id\":\"tr_j3wnv0e\",\"from\":\"@any\",\"to\":\"st_fmear0b\",\"conditions\":[{\"input\":\"in_zcbmo08\",\"op\":\"==\",\"value\":2}],\"duration\":1,\"curve\":[0.42,0,0.58,1],\"exitTime\":null}]}],\"listeners\":[],\"scripts\":[]}],\"scripts\":[]}";
  private static final Curve EASE = Curve.bezier(0.42, 0, 0.58, 1);

  private static OpenBoneDocument doc(boolean eased) {
    return DocumentLoader.fromJson(eased ? POSES : POSES.replace("\"curve\":[0.42,0,0.58,1],", ""));
  }

  private static double pose(Skeleton sk, AnimationState st, String bone, ToDoubleFunction<Bone> prop) {
    sk.setToSetupPose();
    st.apply();
    return prop.applyAsDouble(sk.findBone(bone));
  }

  @Test
  void interruptingAFadeDoesNotJump() {
    Skeleton sk = new Skeleton(doc(false));
    AnimationState st = new AnimationState(sk);
    st.setAnimation(0, sk.doc.findAnimation("a"), true, 0);
    st.update(0.1);
    st.setAnimation(0, sk.doc.findAnimation("b"), true, 1);
    st.update(0.5);
    double x = pose(sk, st, "b", b -> b.x), y = pose(sk, st, "only-a", b -> b.y);
    assertEquals(-50, x, 1e-6);
    assertEquals(25, y, 1e-6);
    st.setAnimation(0, sk.doc.findAnimation("c"), true, 1);
    assertEquals(x, pose(sk, st, "b", b -> b.x), 1e-6);
    assertEquals(y, pose(sk, st, "only-a", b -> b.y), 1e-6);
    st.update(0.25); // c at 0.25, a -> b at 0.75: x = 0.75 * (0.75 * 0 + 0.25 * -100) + 0.25 * 100
    assertEquals(6.25, pose(sk, st, "b", b -> b.x), 1e-6);
    assertEquals(9.375, pose(sk, st, "only-a", b -> b.y), 1e-6);
    st.update(1);
    assertEquals(100, pose(sk, st, "b", b -> b.x), 1e-6);
    assertEquals(0, pose(sk, st, "only-a", b -> b.y));
    assertNull(st.tracks.get(0).mixingFrom);
  }

  @Test
  void anUninterruptedFadeIsAPlainCrossFade() {
    Skeleton sk = new Skeleton(doc(false));
    AnimationState st = new AnimationState(sk);
    st.setAnimation(0, sk.doc.findAnimation("a"), true, 0);
    st.update(0.1);
    st.setAnimation(0, sk.doc.findAnimation("c"), true, 1);
    st.update(0.3);
    assertEquals(-100 + 200 * 0.3, pose(sk, st, "b", b -> b.x), 1e-6);
    assertEquals(180 * 0.3, pose(sk, st, "b", b -> b.rotation), 1e-6);
  }

  @Test
  void aStateMachineInterruptedMidFadeMovesSmoothly() {
    OpenBoneInstance inst = new OpenBoneInstance(doc(false));
    StateMachineInstance sm = inst.useStateMachine("sm");
    double dt = 1.0 / 120;
    inst.advance(dt);
    sm.setInput("to", 1.0);
    for (int i = 0; i < 60; i++) inst.advance(dt);
    sm.setInput("to", 2.0);
    double prev = inst.skeleton.findBone("b").x, maxJump = 0;
    for (int i = 0; i < 180; i++) {
      inst.advance(dt);
      double x = inst.skeleton.findBone("b").x;
      maxJump = Math.max(maxJump, Math.abs(x - prev));
      prev = x;
    }
    assertTrue(maxJump < 2.5, "jump of " + maxJump);
    assertEquals(100, prev, 1e-6);
  }

  @Test
  void theFadeWeightFollowsTheCurve() {
    Skeleton sk = new Skeleton(doc(false));
    AnimationState st = new AnimationState(sk);
    st.setAnimation(0, sk.doc.findAnimation("a"), true, 0);
    st.update(0.1);
    TrackEntry e = st.setAnimation(0, sk.doc.findAnimation("c"), true, 1, EASE);
    assertSame(EASE, e.mixCurve);
    st.update(0.25);
    assertEquals(-100 + 200 * EASE.apply(0.25), pose(sk, st, "b", b -> b.x), 1e-6);
  }

  @Test
  void aTransitionCurveEasesTheStateMachineFade() {
    OpenBoneInstance inst = new OpenBoneInstance(doc(true));
    StateMachineInstance sm = inst.useStateMachine("sm");
    inst.advance(0);
    sm.setInput("to", 2.0);
    inst.advance(0);
    inst.advance(0.25);
    assertEquals(-100 + 200 * EASE.apply(0.25), inst.skeleton.findBone("b").x, 1e-6);
  }

  @Test
  void anOvershootingCurveIsClamped() {
    Skeleton sk = new Skeleton(doc(false));
    AnimationState st = new AnimationState(sk);
    st.setAnimation(0, sk.doc.findAnimation("a"), true, 0);
    st.update(0.1);
    st.setAnimation(0, sk.doc.findAnimation("c"), true, 1, Curve.bezier(0.34, 1.56, 0.64, 1));
    st.update(0.6);
    assertTrue(pose(sk, st, "b", b -> b.x) <= 100 + 1e-9);
  }
}

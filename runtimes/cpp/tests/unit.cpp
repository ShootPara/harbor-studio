// Small unit checks for the JS-semantics helpers the reference depends on.
// SPDX-License-Identifier: MIT
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <string>

#include "internal.hpp"

using namespace openbone;

static int failures = 0;
static void expect(const std::string& got, const std::string& want, const char* what) {
  if (got != want) {
    std::printf("FAIL %s: got \"%s\", want \"%s\"\n", what, got.c_str(), want.c_str());
    failures++;
  }
}

/** Pose both documents through every animation and state machine; they must agree exactly. */
static int compareDocs(const std::string& a, const std::string& b) {
  auto da = loadFile(a), db = loadFile(b);
  int bad = 0;
  auto check = [&](Instance& x, Instance& y, const std::string& what) {
    for (size_t i = 0; i < x.skeleton->bones.size(); i++) {
      const Affine &p = x.skeleton->bones[i]->world, &q = y.skeleton->bones[i]->world;
      if (p.a != q.a || p.b != q.b || p.c != q.c || p.d != q.d || p.x != q.x || p.y != q.y) bad++;
    }
    DrawList l1 = x.drawList(), l2 = y.drawList();
    if (l1.items.size() != l2.items.size()) bad++;
    else
      for (size_t i = 0; i < l1.items.size(); i++)
        if (l1.items[i].vertices != l2.items[i].vertices || l1.items[i].uvs != l2.items[i].uvs || l1.items[i].indices != l2.items[i].indices) bad++;
    if (bad) std::printf("FAIL %s: %s differs\n", a.c_str(), what.c_str());
  };
  for (const auto& anim : da->animations) {
    Instance x(da), y(db);
    x.play(anim.name);
    y.play(anim.name);
    for (int i = 0; i < 90; i++) {
      x.advance(1.0 / 60);
      y.advance(1.0 / 60);
    }
    check(x, y, "animation " + anim.name);
  }
  for (const auto& sm : da->stateMachines) {
    Instance x(da), y(db);
    x.useStateMachine(sm.name);
    y.useStateMachine(sm.name);
    for (int i = 0; i < 90; i++) {
      x.advance(1.0 / 60);
      y.advance(1.0 / 60);
    }
    check(x, y, "state machine " + sm.name);
  }
  return bad;
}


// Three poses of one bone (x = -100, 0, +100, rotation 0/90/180; "a" also keys only-a's y = 50), and a state machine
// "sm" whose number input "to" jumps between them with 1 s transitions eased by EASE (packages/runtime/test/mix-chain.test.ts).
static const char* POSES = R"OBONE({"format":"openbone","version":1,"name":"poses","width":800,"height":600,"originX":400,"originY":450,"background":null,"fps":30,"images":[],"skeleton":{"bones":[{"id":"bone_cqsqj01","name":"root","parent":null,"length":0,"x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"shearX":0,"shearY":0,"inherit":"normal"},{"id":"bone_ie6ff02","name":"b","parent":"bone_cqsqj01","length":50,"x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"shearX":0,"shearY":0,"inherit":"normal"},{"id":"bone_1llb503","name":"only-a","parent":"bone_cqsqj01","length":50,"x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"shearX":0,"shearY":0,"inherit":"normal"}],"slots":[],"skins":[{"id":"skin_default","name":"default","attachments":{}}],"ik":[],"transform":[],"path":[],"physics":[]},"events":[],"animations":[{"id":"anim_jbde804","name":"a","duration":1,"timelines":[{"target":"bone","id":"bone_ie6ff02","property":"x","keys":[{"time":0,"value":-100,"curve":"linear"}]},{"target":"bone","id":"bone_ie6ff02","property":"rotation","keys":[{"time":0,"value":0,"curve":"linear"}]},{"target":"bone","id":"bone_1llb503","property":"y","keys":[{"time":0,"value":50,"curve":"linear"}]}],"events":[]},{"id":"anim_040j605","name":"b","duration":1,"timelines":[{"target":"bone","id":"bone_ie6ff02","property":"x","keys":[{"time":0,"value":0,"curve":"linear"}]},{"target":"bone","id":"bone_ie6ff02","property":"rotation","keys":[{"time":0,"value":90,"curve":"linear"}]}],"events":[]},{"id":"anim_9sgkc06","name":"c","duration":1,"timelines":[{"target":"bone","id":"bone_ie6ff02","property":"x","keys":[{"time":0,"value":100,"curve":"linear"}]},{"target":"bone","id":"bone_ie6ff02","property":"rotation","keys":[{"time":0,"value":180,"curve":"linear"}]}],"events":[]}],"stateMachines":[{"id":"sm_ugkpm07","name":"sm","inputs":[{"id":"in_zcbmo08","name":"to","type":"number","default":0}],"bindings":[],"layers":[{"id":"sm_ugkpm07_layer1","name":"Layer 1","entry":"st_7bcny09","states":[{"id":"st_7bcny09","name":"a","type":"animation","animation":"anim_jbde804","loop":true,"speed":1,"x":160,"y":80},{"id":"st_upqjp0a","name":"b","type":"animation","animation":"anim_040j605","loop":true,"speed":1,"x":340,"y":80},{"id":"st_fmear0b","name":"c","type":"animation","animation":"anim_9sgkc06","loop":true,"speed":1,"x":520,"y":80}],"transitions":[{"id":"tr_it4xt0c","from":"@any","to":"st_7bcny09","conditions":[{"input":"in_zcbmo08","op":"==","value":0}],"duration":1,"curve":[0.42,0,0.58,1],"exitTime":null},{"id":"tr_ospby0d","from":"@any","to":"st_upqjp0a","conditions":[{"input":"in_zcbmo08","op":"==","value":1}],"duration":1,"curve":[0.42,0,0.58,1],"exitTime":null},{"id":"tr_j3wnv0e","from":"@any","to":"st_fmear0b","conditions":[{"input":"in_zcbmo08","op":"==","value":2}],"duration":1,"curve":[0.42,0,0.58,1],"exitTime":null}]}],"listeners":[],"scripts":[]}],"scripts":[]})OBONE";
static const Curve EASE = [] {
  Curve c;
  c.kind = Curve::Kind::Bezier;
  c.x1 = 0.42, c.y1 = 0, c.x2 = 0.58, c.y2 = 1;
  return c;
}();

static std::shared_ptr<const Document> poses(bool eased) {
  std::string text = POSES;
  const std::string key = "\"curve\":[0.42,0,0.58,1],";
  if (!eased)
    for (size_t at; (at = text.find(key)) != std::string::npos;) text.erase(at, key.size());
  return loadJson(text);
}

static double boneProp(Skeleton& sk, const char* name, BoneProp p) {
  for (auto& b : sk.bones)
    if (b->data->name == name) return b->get(p);
  return NAN;
}

static void near(double got, double want, const char* what, double eps = 1e-6) {
  if (!(std::fabs(got - want) <= eps)) {
    std::printf("FAIL %s: got %.9g, want %.9g\n", what, got, want);
    failures++;
  }
}

/** Cross-fade chains and eased cross-fades (mirrors packages/runtime/test/mix-chain.test.ts). */
static void mixChains() {
  {
    // AnimationState: a -> b interrupted half-way by c doesn't jump.
    Skeleton sk(poses(false));
    AnimationState st(sk);
    auto pose = [&](BoneProp p, const char* bone) {
      sk.setToSetupPose();
      st.apply();
      return boneProp(sk, bone, p);
    };
    st.setAnimation(0, "a", true, 0.0);
    st.update(0.1);
    st.setAnimation(0, "b", true, 1.0);
    st.update(0.5);
    const double bx = pose(BoneProp::X, "b"), by = pose(BoneProp::Y, "only-a");
    near(bx, -50, "chain: a->b half-way x");
    near(by, 25, "chain: a->b half-way only-a y");
    st.setAnimation(0, "c", true, 1.0);
    near(pose(BoneProp::X, "b"), bx, "chain: interrupting doesn't move x");
    near(pose(BoneProp::Y, "only-a"), by, "chain: interrupting doesn't move y");
    st.update(0.25);
    near(pose(BoneProp::X, "b"), 6.25, "chain: c at 0.25 over a->b at 0.75");
    near(pose(BoneProp::Y, "only-a"), 9.375, "chain: only-a's share");
    st.update(1);
    near(pose(BoneProp::X, "b"), 100, "chain: c's fade over");
    near(pose(BoneProp::Y, "only-a"), 0, "chain: only-a back to setup");
    if (st.tracks[0]->mixingFrom) {
      std::printf("FAIL chain: not released after the fade\n");
      failures++;
    }
  }
  {
    // An uninterrupted fade is the plain cross-fade it always was.
    Skeleton sk(poses(false));
    AnimationState st(sk);
    st.setAnimation(0, "a", true, 0.0);
    st.update(0.1);
    st.setAnimation(0, "c", true, 1.0);
    st.update(0.3);
    sk.setToSetupPose();
    st.apply();
    near(boneProp(sk, "b", BoneProp::X), -100 + 200 * 0.3, "plain fade x");
    near(boneProp(sk, "b", BoneProp::Rotation), 180 * 0.3, "plain fade rotation");
  }
  {
    // A state machine interrupted mid-fade moves smoothly.
    Instance inst(poses(false));
    StateMachineInstance& sm = inst.useStateMachine("sm");
    const double dt = 1.0 / 120;
    inst.advance(dt);
    sm.setInput("to", Value::number(1));
    for (int i = 0; i < 60; i++) inst.advance(dt);
    sm.setInput("to", Value::number(2));
    double prev = boneProp(*inst.skeleton, "b", BoneProp::X), maxJump = 0;
    for (int i = 0; i < 180; i++) {
      inst.advance(dt);
      const double x = boneProp(*inst.skeleton, "b", BoneProp::X);
      maxJump = std::max(maxJump, std::fabs(x - prev));
      prev = x;
    }
    if (!(maxJump < 2.5)) {
      std::printf("FAIL state machine chain: jump of %g\n", maxJump);
      failures++;
    }
    near(prev, 100, "state machine chain settles on c");
  }
  {
    // AnimationState: the fade weight follows the curve.
    Skeleton sk(poses(false));
    AnimationState st(sk);
    st.setAnimation(0, "a", true, 0.0);
    st.update(0.1);
    auto e = st.setAnimation(0, "c", true, 1.0, EASE);
    if (e->mixCurve.kind != Curve::Kind::Bezier || e->mixCurve.x1 != 0.42) {
      std::printf("FAIL eased: mixCurve not kept\n");
      failures++;
    }
    st.update(0.25);
    sk.setToSetupPose();
    st.apply();
    near(boneProp(sk, "b", BoneProp::X), -100 + 200 * evalCurve(EASE, 0.25), "eased AnimationState fade");
  }
  {
    // A transition's curve eases the state machine's fade.
    Instance inst(poses(true));
    StateMachineInstance& sm = inst.useStateMachine("sm");
    inst.advance(0);
    sm.setInput("to", Value::number(2));
    inst.advance(0);
    inst.advance(0.25);
    near(boneProp(*inst.skeleton, "b", BoneProp::X), -100 + 200 * evalCurve(EASE, 0.25), "eased transition");
  }
  {
    // An overshooting curve is clamped to the two poses.
    Skeleton sk(poses(false));
    AnimationState st(sk);
    st.setAnimation(0, "a", true, 0.0);
    st.update(0.1);
    Curve backOut;
    backOut.kind = Curve::Kind::Bezier;
    backOut.x1 = 0.34, backOut.y1 = 1.56, backOut.x2 = 0.64, backOut.y2 = 1;
    st.setAnimation(0, "c", true, 1.0, backOut);
    st.update(0.6);
    sk.setToSetupPose();
    st.apply();
    if (boneProp(sk, "b", BoneProp::X) > 100 + 1e-9) {
      std::printf("FAIL overshooting curve not clamped\n");
      failures++;
    }
  }
}

/** Mesh vertex colours: parsed per vertex and multiplied by the slot x attachment tint; a wrong count is ignored. */
static const char* VERTEX_COLORS = R"OBONE({"format":"openbone","version":1,"name":"vc","width":100,"height":100,"originX":0,"originY":0,"background":null,"fps":30,"images":[{"id":"img","name":"img","src":"","width":10,"height":10}],"skeleton":{"bones":[{"id":"b","name":"root","parent":null,"length":0,"x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"shearX":0,"shearY":0,"inherit":"normal"}],"slots":[{"id":"s1","name":"a","bone":"b","color":"#ff8040","attachment":"m","blend":"normal"},{"id":"s2","name":"b","bone":"b","color":"#ffffff","attachment":"m","blend":"normal"}],"skins":[{"id":"skin_default","name":"default","attachments":{"s1":{"m":{"type":"mesh","name":"m","image":"img","vertices":[0,0,10,0,0,10],"uvs":[0,0,1,0,0,1],"triangles":[0,1,2],"hull":3,"color":"#ffffff80","colors":["#f00","#00ff0080","#0000ffff"]}},"s2":{"m":{"type":"mesh","name":"m","image":"img","vertices":[0,0,10,0,0,10],"uvs":[0,0,1,0,0,1],"triangles":[0,1,2],"hull":3,"color":"#ffffff","colors":["#f00","#0f0"]}}}}],"ik":[],"transform":[],"path":[],"physics":[]},"events":[],"animations":[],"stateMachines":[],"scripts":[]})OBONE";

static void vertexColors() {
  Skeleton sk(loadJson(VERTEX_COLORS));
  sk.updateWorldTransform();
  const DrawList dl = sk.drawList();
  if (dl.items.size() != 2) {
    std::printf("FAIL vertex colours: %zu items\n", dl.items.size());
    failures++;
    return;
  }
  const DrawItem& a = dl.items[0];
  const double h = 128.0 / 255, q = 64.0 / 255;
  // Tint = slot #ff8040 x attachment #ffffff80; `color` stays the tint.
  const double tint[4] = {1, h, q, h};
  for (int k = 0; k < 4; k++) near(a.color[k], tint[k], "vertex colours: color");
  const double want[12] = {1, 0, 0, h, 0, h, 0, h * h, 0, 0, q, h};  // #f00, #00ff0080, #0000ffff, each x tint
  if (a.colors.size() != 12) {
    std::printf("FAIL vertex colours: %zu floats\n", a.colors.size());
    failures++;
  } else
    for (int k = 0; k < 12; k++) near(a.colors[k], want[k], "vertex colours: colors", 1e-6);
  // Two colours for three vertices: ignored.
  if (!dl.items[1].colors.empty()) {
    std::printf("FAIL vertex colours: wrong count not ignored\n");
    failures++;
  }
}

/**
 * Skin keys and attachment fades (mirrors packages/runtime/test/skin-keys-fades.test.ts): a head slot with a region in
 * the default skin and another in skin "armor"; an eyes slot (alpha 128/255) with two regions. Animations: "skins" keys
 * armor then null (and has an unknown timeline target), "fade" fades eyes -> shut at 1 over 0.4 s, "first" has a first
 * key with a fade and a fade to nothing, "appear" fades in from nothing at 1 over 0.4 s.
 */
static const char* SKIN_FADES = R"OBONE({"format":"openbone","version":1,"name":"skins","width":800,"height":600,"originX":400,"originY":450,"background":null,"fps":30,"images":[{"id":"img_face","name":"face","src":"data:,","width":20,"height":20},{"id":"img_helmet","name":"helmet","src":"data:,","width":20,"height":20},{"id":"img_eyes","name":"eyes","src":"data:,","width":20,"height":20},{"id":"img_shut","name":"shut","src":"data:,","width":20,"height":20}],"skeleton":{"bones":[{"id":"bone_root","name":"root","parent":null,"length":0,"x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"shearX":0,"shearY":0,"inherit":"normal"},{"id":"bone_head","name":"head","parent":"bone_root","length":40,"x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"shearX":0,"shearY":0,"inherit":"normal"}],"slots":[{"id":"slot_head","name":"head","bone":"bone_head","color":"#ffffff","attachment":"head","blend":"normal"},{"id":"slot_eyes","name":"eyes","bone":"bone_head","color":"#ffffff80","attachment":"eyes","blend":"normal"}],"skins":[{"id":"skin_default","name":"default","attachments":{"slot_head":{"head":{"type":"region","name":"head","image":"img_face","x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"width":20,"height":20,"color":"#ffffff"}},"slot_eyes":{"eyes":{"type":"region","name":"eyes","image":"img_eyes","x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"width":20,"height":20,"color":"#ffffff"},"shut":{"type":"region","name":"shut","image":"img_shut","x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"width":20,"height":20,"color":"#ffffff"}}}},{"id":"skin_armor","name":"armor","attachments":{"slot_head":{"head":{"type":"region","name":"head","image":"img_helmet","x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"width":20,"height":20,"color":"#ffffff"}}}}],"ik":[],"transform":[],"path":[],"physics":[]},"events":[],"animations":[{"id":"anim_skins","name":"skins","duration":2,"timelines":[{"target":"skin","id":"skeleton","property":"skin","keys":[{"time":0.5,"value":"skin_armor","curve":"linear"},{"time":1,"value":null,"curve":"linear"}]},{"target":"future","id":"x","property":"y","keys":[{"time":0,"value":1}]}],"events":[]},{"id":"anim_fade","name":"fade","duration":2,"timelines":[{"target":"slot","id":"slot_eyes","property":"attachment","keys":[{"time":0,"value":"eyes","curve":"linear"},{"time":1,"value":"shut","curve":"linear","fade":0.4}]}],"events":[]},{"id":"anim_first","name":"first","duration":2,"timelines":[{"target":"slot","id":"slot_eyes","property":"attachment","keys":[{"time":0.5,"value":"shut","curve":"linear","fade":0.5},{"time":1.5,"value":null,"curve":"linear","fade":0.2}]}],"events":[]},{"id":"anim_appear","name":"appear","duration":2,"timelines":[{"target":"slot","id":"slot_eyes","property":"attachment","keys":[{"time":0,"value":null,"curve":"linear"},{"time":1,"value":"shut","curve":"linear","fade":0.4}]}],"events":[]}],"stateMachines":[],"scripts":[]})OBONE";

static void skinKeysAndFades() {
  auto doc = loadJson(SKIN_FADES);
  Skeleton sk(doc);
  // Pose at t like a frame does; returns "image:alpha" per item, alphas relative to the eyes slot's own (128/255).
  auto pose = [&](int anim, double t) {
    sk.setToSetupPose();
    applyAnimation(sk, doc->animations[anim], t);
    sk.updateWorldTransform();
    std::string out;
    char buf[64];
    for (const DrawItem& d : sk.drawList().items) {
      if (d.slot->data->name != "eyes") {
        out += d.attachment->image + ";";
        continue;
      }
      std::snprintf(buf, sizeof buf, "%s:%.3f;", d.attachment->image.c_str(), d.color[3] * 255 / 128);
      out += buf;
    }
    return out;
  };
  auto skinId = [&]() { return sk.skin ? sk.skin->id : std::string("none"); };
  // Skin keys: switch at keys, null is the game's skin, and the setup pose puts it back.
  expect(pose(0, 0.7), "img_helmet;img_eyes:1.000;", "skin key: armor");
  expect(skinId(), "skin_armor", "skin key: current skin");
  expect(pose(0, 1.2), "img_face;img_eyes:1.000;", "skin key: null");
  pose(0, 0.7);
  sk.setToSetupPose();
  expect(skinId(), "none", "skin key: setup pose");
  sk.setSkin("armor");
  expect(pose(0, 1.2), "img_helmet;img_eyes:1.000;", "skin key: null is the game's skin");
  sk.setToSetupPose();
  expect(skinId(), "skin_armor", "skin key: setup pose keeps the game's skin");
  sk.setSkin(nullptr);
  // Fades: p = 0.25 old at full and new at 0.5, p = 0.75 the other way round.
  expect(pose(1, 0.9), "img_face;img_eyes:1.000;", "fade: before");
  expect(pose(1, 1.1), "img_face;img_eyes:1.000;img_shut:0.500;", "fade: p=0.25");
  expect(pose(1, 1.3), "img_face;img_eyes:0.500;img_shut:1.000;", "fade: p=0.75");
  expect(pose(1, 1.5), "img_face;img_shut:1.000;", "fade: after");
  near(sk.slots[1]->color[3], 128.0 / 255, "fade: slot colour untouched");
  // A first key with a fade: the slot keeps what it shows before it, fades from it, and fades out to nothing.
  expect(pose(2, 0.2), "img_face;img_eyes:1.000;", "fade: before a first key");
  expect(pose(2, 0.625), "img_face;img_eyes:1.000;img_shut:0.500;", "fade: from the setup attachment");
  expect(pose(2, 1.6), "img_face;img_shut:0.500;", "fade: to nothing (only the old side: 1 - p)");
  expect(pose(2, 1.8), "img_face;", "fade: done");
  // Fading in from nothing: only the new side, at p.
  expect(pose(3, 0.9), "img_face;", "fade in: before");
  expect(pose(3, 1.1), "img_face;img_shut:0.250;", "fade in: p=0.25");
  expect(pose(3, 1.5), "img_face;img_shut:1.000;", "fade in: after");
}

int main(int argc, char** argv) {
  if (argc >= 3) {
    // openbone_unit <a.obonb> <a.decoded.obone>...: binary decoding matches the TypeScript decoder.
    int bad = 0;
    for (int i = 1; i + 1 < argc; i += 2) bad += compareDocs(argv[i], argv[i + 1]);
    std::printf(bad ? "binary FAILED\n" : "binary OK\n");
    return bad ? 1 : 0;
  }
  {
    // Inverse masks: the complement of a concave polygon in a rectangle covers exactly rect area − polygon area,
    // in either winding.
    std::vector<float> l = {0, 0, 40, 0, 40, 40, 20, 10, 0, 40};  // concave arrow, counter-clockwise
    for (int pass = 0; pass < 2; pass++) {
      std::vector<float> v;
      std::vector<uint16_t> idx;
      clipComplement(l, -100, -100, 100, 100, v, idx);
      double area = 0;
      for (size_t t = 0; t + 2 < idx.size(); t += 3) {
        const float *a = &v[idx[t] * 2], *b = &v[idx[t + 1] * 2], *c = &v[idx[t + 2] * 2];
        area += std::fabs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
      }
      // Polygon area: 40·40 − the notch (40·30/2).
      const double want = 200.0 * 200.0 - (1600 - 600);
      if (std::fabs(area - want) > 1e-3) {
        std::printf("FAIL clipComplement pass %d: area %g, want %g\n", pass, area, want);
        failures++;
      }
      std::vector<float> r;  // reverse the winding for the second pass
      for (size_t i = l.size(); i >= 2; i -= 2) r.insert(r.end(), {l[i - 2], l[i - 1]});
      l = r;
    }
  }
  mixChains();
  vertexColors();
  skinKeysAndFades();
  expect(jsNumberToString(0.1), "0.1", "String(0.1)");
  expect(jsNumberToString(1e21), "1e+21", "String(1e21)");
  expect(jsNumberToString(123456789012345680000.0), "123456789012345680000", "String(1.2e20)");
  expect(jsNumberToString(1.5e-7), "1.5e-7", "String(1.5e-7)");
  expect(jsNumberToString(0.000001), "0.000001", "String(1e-6)");
  expect(jsNumberToString(-42), "-42", "String(-42)");
  expect(jsToFixed(2.5, 0), "3", "(2.5).toFixed(0)");
  expect(jsToFixed(1.005, 2), "1.00", "(1.005).toFixed(2)");
  expect(jsToFixed(0.125, 2), "0.13", "(0.125).toFixed(2)");
  expect(jsToFixed(-0.0001, 2), "-0.00", "(-0.0001).toFixed(2)");
  expect(jsToFixed(1234.5678, 1), "1234.6", "(1234.5678).toFixed(1)");
  expect(jsToFixed(0.006, 2), "0.01", "(0.006).toFixed(2)");
  expect(jsNumberToString(jsRoundPrecision(double(0.42f), 7)), "0.42", "Number(f32(0.42).toPrecision(7))");
  expect(formatNumber(12345.678, "#,##0"), "12,346", "#,##0");
  expect(formatNumber(2.349, "0.00x"), "2.35x", "0.00x");
  expect(formatNumber(2.3, "0.0#"), "2.3", "0.0#");
  expect(formatNumber(0.5, "#.##"), ".5", "#.##");
  expect(formatNumber(0.256, "0%"), "26%", "0%");
  expect(formatNumber(5, "+0"), "+5", "+0");
  expect(formatNumber(1234.5, "$#,##0.00"), "$1,234.50", "$#,##0.00");
  expect(formatTemplate("Score {score:#,##0} {{x}} {missing}", [](const std::string& n) { return n == "score" ? Value::number(1234567) : Value(); }),
         "Score 1,234,567 {x} {missing}", "template");
  expect(formatTemplate("{a}", [](const std::string&) { return Value::number(0.1 + 0.2); }), "0.3", "plain number");
  // earcut 3.2.4 output for this quad (checked against the npm package)
  auto tri = earcut({10, 0, 0, 50, 60, 60, 70, 10});
  std::string s;
  for (auto i : tri) s += std::to_string(i) + ",";
  expect(s, "1,0,3,1,3,2,", "earcut");
  std::printf(failures ? "%d failures\n" : "unit OK\n", failures);
  return failures ? 1 : 0;
}

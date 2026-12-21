// Port of packages/runtime/src/state-machine.ts and instance.ts.
// SPDX-License-Identifier: MIT
#include "exact_math.h"  // first: no FMA contraction (bit-exact results)

#include <algorithm>
#include <array>
#include <cmath>
#include <stdexcept>

#include "internal.hpp"
#include "nlohmann/json.hpp"

namespace openbone {

using json = nlohmann::json;

namespace {
long long stateCounter = 0;
constexpr double ON_COMPLETE_MIX = 0.1;
const BoneProp BONE_PROPS[7] = {BoneProp::X, BoneProp::Y, BoneProp::Rotation, BoneProp::ScaleX, BoneProp::ScaleY, BoneProp::ShearX, BoneProp::ShearY};

json valueToJson(const Value& v) {
  switch (v.type) {
    case Value::Type::Bool: return v.b;
    case Value::Type::Number: return v.n;
    case Value::Type::String: return v.s;
    default: return nullptr;
  }
}
Value jsonToValue(const json& j) {
  if (j.is_boolean()) return Value::boolean(j.get<bool>());
  if (j.is_number()) return Value::number(j.get<double>());
  if (j.is_string()) return Value::string(j.get<std::string>());
  if (j.is_null()) return Value::null();
  if (j.is_object() || j.is_array()) return Value::string(j.is_array() ? j.dump() : "[object Object]");
  return Value();
}
}  // namespace

struct StateInstance {
  explicit StateInstance(const StateData* d) : uid("state_" + std::to_string(++stateCounter)), data(d) {}
  std::string uid;
  const StateData* data;
  double time = 0, prevTime = -1e-6;
  std::vector<std::unique_ptr<ScriptHandle>> scripts;
};

/** A state in a layer's chain of cross-fades, fading in over the next (older) one. `state` null: the layer's exit. */
struct Fade {
  std::shared_ptr<StateInstance> state;
  double mixTime = 0, mixDuration = 0;
  Curve curve;
};

/** Interrupted fades kept fading out at most this deep; older ones are dropped. */
constexpr size_t MAX_MIX_CHAIN = 8;

struct LayerInstance {
  explicit LayerInstance(const LayerData* d) : data(d) {}
  const LayerData* data;
  std::shared_ptr<StateInstance> current;
  /** The cross-fade chain, newest first (`fades[0].state` is `current`). The oldest one isn't fading in. */
  std::vector<Fade> fades;
  bool exited = false;
};

/** A fade's eased weight: 1 once it is over (or for the oldest state, which fades over nothing). */
double fadeWeight(const Fade& f, bool older) {
  if (!older) return 1;
  // Clamped: an overshooting curve (backOut) mustn't push the mix past either pose.
  return std::min(1.0, std::max(0.0, evalCurve(f.curve, f.mixDuration > 0 ? std::min(1.0, f.mixTime / f.mixDuration) : 1)));
}

struct BoneOverride {
  std::optional<double> v[7];
};
struct SlotOverride {
  std::optional<std::string> color;
  bool hasAttachment = false;
  std::optional<std::string> attachment;
};

struct StateMachineInstance::Impl {
  StateMachineInstance& sm;
  std::shared_ptr<ScriptHost> host;
  std::vector<std::pair<Id, Value>> inputs;  // in data order
  std::vector<Id> fired;
  std::vector<LayerInstance> layers;
  struct PendingPointer { PointerEvent type; double x, y; };
  std::vector<PendingPointer> pending;
  std::unordered_set<Id> hovered, pressed;
  double px = 0, py = 0;
  bool pdown = false;
  std::vector<ScriptHandle*> scripts;
  std::vector<std::pair<Id, BoneOverride>> boneOverrides;
  std::vector<std::pair<Id, SlotOverride>> slotOverrides;
  std::vector<std::pair<Id, bool>> emitterOverrides;
  std::vector<FiredEvent> pendingEvents;
  double elapsed = 0;
  bool started = false;
  std::vector<std::pair<Id, std::unique_ptr<ScriptHandle>>> handles;

  Impl(StateMachineInstance& s, std::shared_ptr<ScriptHost> h) : sm(s), host(std::move(h)) {}

  const InputData* input(const std::string& ref) const {
    for (const auto& i : sm.data.inputs)
      if (i.id == ref || i.name == ref) return &i;
    return nullptr;
  }
  Value* inputValue(const Id& id) {
    for (auto& p : inputs)
      if (p.first == id) return &p.second;
    return nullptr;
  }
  bool isFired(const Id& id) const { return std::find(fired.begin(), fired.end(), id) != fired.end(); }

  void error(const std::string& msg) {
    if (sm.onError) sm.onError(msg);
  }

  // ---------- scripts ----------
  std::optional<std::string> api(const std::string& method, const std::string& argsJson) {
    json args = json::parse(argsJson, nullptr, false);
    if (!args.is_array()) args = json::array();
    auto arg = [&](size_t i) -> const json& {
      static const json nul;
      return i < args.size() ? args[i] : nul;
    };
    auto argStr = [&](size_t i) { return arg(i).is_string() ? arg(i).get<std::string>() : jsonToValue(arg(i)).toString(); };
    if (method == "time") return json(elapsed).dump();
    if (method == "input") {
      Value v = sm.getInput(argStr(0));
      if (v.isUndefined()) return std::nullopt;
      return valueToJson(v).dump();
    }
    if (method == "setInput") {
      sm.setInput(argStr(0), jsonToValue(arg(1)));
      return std::nullopt;
    }
    if (method == "fire") {
      sm.fire(argStr(0));
      return std::nullopt;
    }
    if (method == "emit") {
      const std::string name = argStr(0);
      const EventData* ev = nullptr;
      for (const auto& e : sm.skeleton.doc.events)
        if (e.name == name || e.id == name) {
          ev = &e;
          break;
        }
      if (ev && ev->audio) {
        PlayOptions o;
        o.volume = ev->volume;
        o.source = "event:" + ev->name;
        sm.audio.play(*ev->audio, o);
      }
      const json& payload = arg(1);
      auto pnum = [&](const char* k) -> std::optional<double> {
        if (payload.is_object() && payload.contains(k) && payload[k].is_number()) return payload[k].get<double>();
        return std::nullopt;
      };
      FiredEvent fe;
      fe.name = name;
      fe.id = ev ? ev->id : name;
      fe.time = elapsed;
      fe.intValue = pnum("int").value_or(ev ? ev->intValue : 0);
      fe.floatValue = pnum("float").value_or(ev ? ev->floatValue : 0);
      if (payload.is_object() && payload.contains("string") && payload["string"].is_string()) fe.stringValue = payload["string"].get<std::string>();
      else fe.stringValue = ev ? ev->stringValue : "";
      pendingEvents.push_back(std::move(fe));
      return std::nullopt;
    }
    if (method == "bone") {
      Bone* b = sm.skeleton.findBone(argStr(0));
      if (!b) return std::string("null");
      json o = {{"x", b->x}, {"y", b->y}, {"rotation", b->rotation}, {"scaleX", b->scaleX}, {"scaleY", b->scaleY},
                {"worldX", b->world.x}, {"worldY", b->world.y}, {"worldRotation", b->worldRotation()}};
      return o.dump();
    }
    if (method == "setBone") {
      Bone* b = sm.skeleton.findBone(argStr(0));
      if (!b) return std::nullopt;
      const json& props = arg(1);
      BoneOverride* o = nullptr;
      for (auto& p : boneOverrides)
        if (p.first == b->data->id) o = &p.second;
      if (!o) {
        boneOverrides.push_back({b->data->id, {}});
        o = &boneOverrides.back().second;
      }
      static const char* names[7] = {"x", "y", "rotation", "scaleX", "scaleY", "shearX", "shearY"};
      if (props.is_object())
        for (int k = 0; k < 7; k++)
          if (props.contains(names[k])) {
            const json& v = props[names[k]];
            o->v[k] = v.is_number() ? v.get<double>() : jsonToValue(v).toNumber();
          }
      return std::nullopt;
    }
    if (method == "slot") {
      Slot* s = sm.skeleton.findSlot(argStr(0));
      if (!s) return std::nullopt;
      const json& props = arg(1);
      SlotOverride* o = nullptr;
      for (auto& p : slotOverrides)
        if (p.first == s->data->id) o = &p.second;
      if (!o) {
        slotOverrides.push_back({s->data->id, {}});
        o = &slotOverrides.back().second;
      }
      if (props.is_object()) {
        if (props.contains("color")) o->color = props["color"].is_string() ? std::optional<std::string>(props["color"].get<std::string>()) : std::nullopt;
        if (props.contains("attachment")) {
          o->hasAttachment = true;
          o->attachment = props["attachment"].is_string() ? std::optional<std::string>(props["attachment"].get<std::string>()) : std::nullopt;
        }
      }
      return std::nullopt;
    }
    if (method == "pointer") return json({{"x", px}, {"y", py}, {"down", pdown}}).dump();
    if (method == "log") {
      if (sm.onLog) sm.onLog(args.dump());
      return std::nullopt;
    }
    return std::nullopt;
  }

  ScriptApi makeApi() {
    return [this](const std::string& m, const std::string& a) { return api(m, a); };
  }

  void safeCall(ScriptHandle* h, const std::string& fn, const std::string& args = "[]") {
    try {
      if (h->has(fn)) h->call(fn, args);
    } catch (const std::exception& e) {
      error(e.what());
    }
  }

  ScriptHandle* scriptFor(const Id& id) {
    if (!host) return nullptr;
    for (auto& p : handles)
      if (p.first == id) return p.second.get();
    const ScriptData* s = nullptr;
    for (const auto& x : sm.skeleton.doc.scripts)
      if (x.id == id) s = &x;
    if (!s) return nullptr;
    try {
      auto h = host->load(*s, makeApi());
      ScriptHandle* raw = h.get();
      handles.push_back({id, std::move(h)});
      return raw;
    } catch (const std::exception& e) {
      error(e.what());
      return nullptr;
    }
  }

  void start() {
    started = true;
    // Inputs that own a bus's mute: a true default mutes it; a bus already muted shows as true.
    for (const auto& i : sm.data.inputs) {
      if (i.type != InputType::Bool || !i.ownsMute) continue;
      Value* v = inputValue(i.id);
      if (v && v->truthy()) sm.audio.setMute(i.mutes, true);
      else if (sm.audio.isMuted(i.mutes)) {
        if (v) *v = Value::boolean(true);
        else inputs.push_back({i.id, Value::boolean(true)});
      }
    }
    for (const auto& id : sm.data.scripts) {
      if (ScriptHandle* h = scriptFor(id)) {
        scripts.push_back(h);
        safeCall(h, "onStart");
      }
    }
    for (auto& l : layers) {
      if (!l.data->entry) continue;
      for (const auto& s : l.data->states)
        if (s.id == *l.data->entry) {
          enter(l, s, 0);
          break;
        }
    }
  }

  void stateSounds(const StateData& s, bool onEnter, const std::string* owner) {
    for (const auto& x : s.sounds) {
      if (x.onEnter != onEnter) continue;
      if (x.stop) sm.audio.stopSound(x.sound);
      else {
        PlayOptions o;
        o.volume = x.volume;
        if (owner) {
          o.owner = *owner;
          o.tag = "hook:" + x.sound;
        }
        o.source = "state:" + s.name;
        sm.audio.play(x.sound, o);
      }
    }
  }

  void enter(LayerInstance& l, const StateData& state, double mix, const Curve& curve = Curve()) {
    std::shared_ptr<StateInstance> prev = l.current;
    if (prev) {
      prev->scripts.clear();
      sm.audio.stopOwner(prev->uid, mix);
      stateSounds(*prev->data, false, nullptr);
    }
    // A fade that is still running keeps fading out under the new one, so interrupting it doesn't pop.
    std::vector<Fade> fades;
    if (mix > 0) fades.assign(l.fades.begin(), l.fades.begin() + (std::ptrdiff_t)std::min(l.fades.size(), MAX_MIX_CHAIN - 1));
    if (state.type == StateType::Exit) {
      l.exited = true;
      l.current = nullptr;
      fades.insert(fades.begin(), Fade{nullptr, 0, mix, curve});
      l.fades = std::move(fades);
    } else {
      auto inst = std::make_shared<StateInstance>(&state);
      l.current = inst;
      fades.insert(fades.begin(), Fade{inst, 0, mix, curve});
      l.fades = std::move(fades);
      l.exited = false;
      stateSounds(state, true, &inst->uid);
      for (const auto& e : state.emitters) sm.setEmitter(e.slot, e.emitting);
      for (const auto& x : state.inputs)
        if (input(x.input)) sm.setInput(x.input, x.value);
      startStateScripts(*inst);
    }
    if (sm.onStateChange) {
      const std::string* from = prev ? &prev->data->name : nullptr;
      sm.onStateChange(l.data->name, from, state.name);
    }
  }

  // ---------- transitions ----------
  bool conditionPasses(const Condition& c) {
    const InputData* in = nullptr;
    for (const auto& i : sm.data.inputs)
      if (i.id == c.input) in = &i;
    if (!in) return false;
    if (in->type == InputType::Trigger) return isFired(in->id);
    Value* vp = inputValue(in->id);
    const Value v = vp ? *vp : Value();
    const Value& want = c.value;
    if (c.op == "==") {
      if (in->type == InputType::String) return v.toString() == want.toString();
      return v.strictEquals(want) || (v.isNumber() && want.isNumber() && std::fabs(v.n - want.n) < 1e-9);
    }
    if (c.op == "!=") {
      if (in->type == InputType::String) return v.toString() != want.toString();
      return !v.strictEquals(want);
    }
    const double a = v.toNumber(), b = want.toNumber();
    if (c.op == ">") return a > b;
    if (c.op == "<") return a < b;
    if (c.op == ">=") return a >= b;
    if (c.op == "<=") return a <= b;
    return false;
  }

  struct BlendPair { const AnimationData* lo; const AnimationData* hi; double t; };
  std::optional<BlendPair> blendPair(const StateData& d) {
    if (d.type != StateType::Blend1d || d.blend.empty()) return std::nullopt;
    Value* vp = inputValue(d.blendInput.value_or(""));
    const double v = vp && !vp->isUndefined() ? vp->toNumber() : 0;
    std::vector<BlendEntry> entries = d.blend;
    std::stable_sort(entries.begin(), entries.end(), [](const BlendEntry& a, const BlendEntry& b) { return a.value < b.value; });
    const BlendEntry* lo = &entries[0];
    const BlendEntry* hi = &entries[0];
    double t = 0;
    if (v >= entries.back().value) lo = hi = &entries.back();
    else
      for (size_t i = 0; i + 1 < entries.size(); i++)
        if (v >= entries[i].value && v <= entries[i + 1].value) {
          lo = &entries[i];
          hi = &entries[i + 1];
          t = (v - lo->value) / orNum(hi->value - lo->value, 1);
          break;
        }
    return BlendPair{sm.skeleton.doc.animationById(lo->animation), sm.skeleton.doc.animationById(hi->animation), t};
  }

  const AnimationData* anim(const std::optional<Id>& id) const {
    return id && !id->empty() ? sm.skeleton.doc.animationById(*id) : nullptr;
  }

  double progress(const StateInstance& s) {
    auto pair = blendPair(*s.data);
    const AnimationData* a = pair ? (pair->t >= 0.5 ? pair->hi : pair->lo) : anim(s.data->animation);
    const double d = a ? a->computedDuration : 0;
    return d > 0 ? s.time / d : 1;
  }

  bool canTake(const TransitionData& t, const StateInstance* s) {
    const bool any = t.from == ANY_STATE;
    if (!any && s && t.to == s->data->id && t.conditions.empty()) return false;
    if (any && s && t.to == s->data->id) return false;
    std::optional<double> exitTime = t.exitTime;
    if (!exitTime && t.conditions.empty()) exitTime = 1;
    if (exitTime && s && progress(*s) < *exitTime) return false;
    for (const auto& c : t.conditions)
      if (!conditionPasses(c)) return false;
    return true;
  }

  const TransitionData* evaluate(LayerInstance& l) {
    if (l.exited) return nullptr;
    std::shared_ptr<StateInstance> cur = l.current;
    std::vector<const TransitionData*> candidates;
    for (const auto& t : l.data->transitions)
      if (t.from == ANY_STATE || (cur && t.from == cur->data->id)) candidates.push_back(&t);
    std::stable_sort(candidates.begin(), candidates.end(),
                     [](const TransitionData* a, const TransitionData* b) { return int(a->from == ANY_STATE) < int(b->from == ANY_STATE); });
    for (const TransitionData* t : candidates) {
      if (!canTake(*t, cur.get())) continue;
      const StateData* to = nullptr;
      for (const auto& s : l.data->states)
        if (s.id == t->to) to = &s;
      if (!to) continue;
      enter(l, *to, t->duration, t->curve);
      return t;
    }
    if (cur && cur->data->onComplete && !cur->data->onComplete->empty() && progress(*cur) >= 1) {
      for (const auto& s : l.data->states)
        if (s.id == *cur->data->onComplete) {
          enter(l, s, ON_COMPLETE_MIX);
          break;
        }
    }
    return nullptr;
  }

  void settle(LayerInstance& l) {
    for (int hop = 0; hop < 4; hop++) {
      const TransitionData* t = evaluate(l);
      if (!t) return;
      for (const auto& c : t->conditions) {
        auto it = std::find(fired.begin(), fired.end(), c.input);
        if (it != fired.end()) fired.erase(it);
      }
    }
  }

  // ---------- pointer ----------
  bool hit(const Id& slotId, double x, double y) {
    Slot* s = sm.skeleton.slotById(slotId);
    return s && sm.skeleton.hitTest(*s, x, y);
  }

  void processPointer() {
    std::vector<PendingPointer> evs;
    evs.swap(pending);
    static const char* names[] = {"down", "up", "enter", "exit", "move", "click"};
    for (const auto& p : evs) {
      px = p.x;
      py = p.y;
      pdown = p.type == PointerEvent::Down ? true : p.type == PointerEvent::Up ? false : pdown;
      json pe = {{"type", names[int(p.type)]}, {"x", p.x}, {"y", p.y}};
      const std::string args = json::array({pe}).dump();
      for (ScriptHandle* s : scripts) safeCall(s, "onPointer", args);
      for (const auto& li : sm.data.listeners) {
        const bool h = li.slot && !li.slot->empty() ? hit(*li.slot, p.x, p.y) : true;
        const Id& key = li.id;
        bool fire = false;
        switch (li.event) {
          case PointerEvent::Move: fire = h && p.type == PointerEvent::Move; break;
          case PointerEvent::Down: fire = h && p.type == PointerEvent::Down; break;
          case PointerEvent::Up: fire = h && p.type == PointerEvent::Up; break;
          case PointerEvent::Click:
            if (p.type == PointerEvent::Down && h) pressed.insert(key);
            if (p.type == PointerEvent::Up) {
              fire = h && pressed.count(key);
              pressed.erase(key);
            }
            break;
          case PointerEvent::Enter:
          case PointerEvent::Exit: {
            const bool was = hovered.count(key) > 0;
            if (h && !was) {
              hovered.insert(key);
              fire = li.event == PointerEvent::Enter;
            } else if (!h && was) {
              hovered.erase(key);
              fire = li.event == PointerEvent::Exit;
            }
            break;
          }
        }
        if (fire) runActions(li);
      }
    }
  }

  void runActions(const ListenerData& li) {
    using T = ListenerAction::Type;
    for (const auto& a : li.actions) {
      try {
        switch (a.type) {
          case T::SetInput: sm.setInput(a.input, a.value); break;
          case T::ToggleInput: {
            Value* v = inputValue(a.input);
            sm.setInput(a.input, Value::boolean(!(v && v->truthy())));
            break;
          }
          case T::FireTrigger: sm.fire(a.input); break;
          case T::ReportEvent: {
            const EventData* ev = sm.skeleton.doc.eventById(a.event);
            if (ev) {
              if (ev->audio) {
                PlayOptions o;
                o.volume = ev->volume;
                o.source = "event:" + ev->name;
                sm.audio.play(*ev->audio, o);
              }
              FiredEvent fe;
              fe.name = ev->name;
              fe.id = ev->id;
              fe.time = elapsed;
              fe.intValue = ev->intValue;
              fe.floatValue = ev->floatValue;
              fe.stringValue = ev->stringValue;
              pendingEvents.push_back(std::move(fe));
            }
            break;
          }
          case T::PlaySound: {
            PlayOptions o;
            o.volume = a.volume;
            o.source = "listener:" + li.name;
            sm.audio.play(a.sound, o);
            break;
          }
          case T::StopSound: sm.audio.stopSound(a.sound, a.fade); break;
          case T::RunScript: {
            bool exists = false;
            for (const auto& s : sm.skeleton.doc.scripts)
              if (s.id == a.script) exists = true;
            if (exists)
              if (ScriptHandle* h = scriptFor(a.script)) safeCall(h, a.fn);
            break;
          }
          case T::SetEmitter: sm.setEmitter(a.slot, a.emitting); break;
          case T::EmitParticles: sm.skeleton.emitParticles(a.slot, a.count); break;
          case T::SetMute: sm.setBusMute(a.bus, a.muted); break;
          default: break;
        }
      } catch (const std::exception& e) {
        error(e.what());
      }
    }
  }

  // ---------- apply ----------
  /** The animations a state is playing now (a blend state's current pair). */
  std::vector<const AnimationData*> stateAnimations(const StateInstance& s) {
    const StateData& d = *s.data;
    std::vector<const AnimationData*> out;
    if (d.type == StateType::Animation) {
      if (const AnimationData* a = anim(d.animation)) out.push_back(a);
    } else if (d.type == StateType::Blend1d) {
      if (auto pair = blendPair(d)) {
        if (pair->lo) out.push_back(pair->lo);
        if (pair->hi) out.push_back(pair->hi);
      }
    }
    return out;
  }

  /** Pose a state at weight `alpha`, as a member of its layer's cross-fade chain (see MixChain). */
  void applyState(const StateInstance& s, double alpha, const MixChain& chain) {
    const StateData& d = *s.data;
    if (d.type == StateType::Animation) {
      const AnimationData* a = anim(d.animation);
      if (sm.skeleton.rootMotion) sm.skeleton.rootMotion->record(a, s.prevTime, s.time, d.loop, alpha * chain.weight);
      if (a) applyAnimation(sm.skeleton, *a, localTime(*a, s.time, d.loop), alpha, chain);
    } else if (d.type == StateType::Blend1d) {
      auto pair = blendPair(d);
      if (!pair) return;
      if (sm.skeleton.rootMotion) {
        sm.skeleton.rootMotion->record(pair->lo, s.prevTime, s.time, d.loop, alpha * chain.weight);
        if (pair->hi != pair->lo && pair->t > 0) sm.skeleton.rootMotion->record(pair->hi, s.prevTime, s.time, d.loop, alpha * chain.weight * pair->t);
      }
      if (pair->lo) applyAnimation(sm.skeleton, *pair->lo, localTime(*pair->lo, s.time, d.loop), alpha, chain);
      if (pair->hi && pair->hi != pair->lo && pair->t > 0)
        applyAnimation(sm.skeleton, *pair->hi, localTime(*pair->hi, s.time, d.loop), alpha * pair->t, chain);
    }
  }

  /**
   * An additive layer: its states pose the bones from the setup pose, and each bone's change from the setup pose
   * (x, y, rotation the short way, scale, shear) is added to the pose the layers before it made. Other keys
   * (colours, attachments, constraint values) take over as on any layer. Inherit modes aren't added: a bone keeps
   * the mode it had unless this layer switched it.
   */
  template <typename F>
  void additive(F&& apply) {
    auto& bones = sm.skeleton.bones;
    std::vector<std::array<double, 7>> before(bones.size());
    std::vector<Inherit> inherits(bones.size());
    for (size_t i = 0; i < bones.size(); i++) {
      for (int k = 0; k < 7; k++) before[i][k] = bones[i]->get(BONE_PROPS[k]);
      inherits[i] = bones[i]->inherit;
    }
    for (auto& b : bones) b->setToSetupPose();
    apply();
    for (size_t i = 0; i < bones.size(); i++) {
      Bone& b = *bones[i];
      const BoneData& d = *b.data;
      const double setup[7] = {d.x, d.y, d.rotation, d.scaleX, d.scaleY, d.shearX, d.shearY};
      for (int k = 0; k < 7; k++) {
        const double cur = b.get(BONE_PROPS[k]);
        b.set(BONE_PROPS[k], before[i][k] + (BONE_PROPS[k] == BoneProp::Rotation ? wrapDeg(cur - setup[k]) : cur - setup[k]));
      }
      if (b.inherit == d.inherit) b.inherit = inherits[i];
    }
  }

  void collectEvents(StateInstance& s) {
    const StateData& d = *s.data;
    const AnimationData* a = nullptr;
    if (d.type == StateType::Animation) a = anim(d.animation);
    else if (d.type == StateType::Blend1d) {
      auto pair = blendPair(d);
      a = pair ? (pair->t >= 0.5 ? pair->hi : pair->lo) : nullptr;
    }
    if (!a) return;
    playAudioKeys(sm.audio, *a, s.prevTime, s.time, d.loop, s.uid);
    for (FiredEvent& ev : eventsBetween(sm.skeleton.doc, *a, s.prevTime, s.time, d.loop)) {
      if (ev.audio) {
        PlayOptions o;
        o.volume = ev.volume;
        o.owner = s.uid;
        o.source = "event:" + ev.name;
        sm.audio.play(*ev.audio, o);
      }
      pendingEvents.push_back(std::move(ev));
    }
  }

  static std::string eventJson(const FiredEvent& e) {
    json o = {{"name", e.name}, {"id", e.id}, {"time", e.time}, {"int", e.intValue}, {"float", e.floatValue}, {"string", e.stringValue}};
    if (e.audio) o["audio"] = *e.audio;
    if (e.volume) o["volume"] = *e.volume;
    o["animation"] = e.animation;
    return json::array({o}).dump();
  }

  void advance(double dt) {
    if (!started) start();
    elapsed += dt;
    sm.audio.update(dt);
    processPointer();
    const std::string dtArgs = json::array({dt}).dump();
    for (ScriptHandle* s : scripts) safeCall(s, "onUpdate", dtArgs);
    for (auto& l : layers)
      if (l.current)
        for (auto& h : l.current->scripts) safeCall(h.get(), "onUpdate", dtArgs);
    for (auto& l : layers) settle(l);
    fired.clear();
    for (auto& l : layers) {
      for (Fade& f : l.fades) {
        StateInstance* s = f.state.get();
        if (!s) continue;
        s->prevTime = s->time > 0 ? s->time : std::min(s->prevTime, s->time);
        s->time += dt * s->data->speed;
      }
      if (l.current && dt > 0) collectEvents(*l.current);
      // A finished fade lets go of everything under it.
      for (size_t i = 0; i + 1 < l.fades.size(); i++) {
        Fade& f = l.fades[i];
        f.mixTime += dt;
        if (f.mixTime >= f.mixDuration) {
          l.fades.resize(i + 1);
          break;
        }
      }
    }
    pose(dt);
    std::vector<FiredEvent> evs;
    evs.swap(pendingEvents);
    for (const auto& e : evs) {
      if (sm.onEvent) sm.onEvent(e);
      const std::string args = eventJson(e);
      for (ScriptHandle* h : scripts) safeCall(h, "onEvent", args);
      for (auto& l : layers)
        if (l.current)
          for (auto& h : l.current->scripts) safeCall(h.get(), "onEvent", args);
    }
  }

  /** Pose the skeleton from the layers' states, overrides and bindings, passing `dt` to physics and particles. */
  void pose(double dt) {
    Skeleton& sk = sm.skeleton;
    sk.setToSetupPose();
    for (auto& l : layers) {
      auto apply = [&] {
        const std::vector<Fade>& fades = l.fades;
        if (fades.empty()) return;
        // Fading to the exit: everything under it fades out to the pose underneath.
        const bool exiting = !fades[0].state;
        const double scale = exiting ? 1 - fadeWeight(fades[0], fades.size() > 1) : 1;
        const size_t first = exiting ? 1 : 0;
        const size_t n = fades.size() - first;
        std::vector<MixLink> links;
        links.reserve(n);
        for (size_t i = 0; i < n; i++) {
          const Fade& f = fades[first + i];
          links.push_back({f.state ? stateAnimations(*f.state) : std::vector<const AnimationData*>{}, fadeWeight(f, i + 1 < n)});
        }
        // Oldest first, each over the ones before it: what a newer state doesn't key eases to the pose underneath.
        for (size_t i = n; i-- > 0;) {
          const StateInstance* s = fades[first + i].state.get();
          if (!s) continue;
          MixChain mc;
          mc.newer.assign(links.begin(), links.begin() + (std::ptrdiff_t)i);
          mc.weight = links[i].weight;
          applyState(*s, scale, mc);
        }
      };
      if (l.data->blend == LayerBlend::Add) additive(apply);
      else apply();
    }
    for (const auto& [id, o] : boneOverrides)
      if (Bone* b = sk.boneById(id))
        for (int k = 0; k < 7; k++)
          if (o.v[k]) b->set(BONE_PROPS[k], *o.v[k]);
    for (const auto& [id, o] : slotOverrides) {
      Slot* s = sk.slotById(id);
      if (!s) continue;
      if (o.color && !o.color->empty()) s->color = parseHex(*o.color);
      if (o.hasAttachment) {
        // A hard switch: it ends any keyed attachment fade on the slot.
        s->attachmentName = o.attachment;
        s->fadeFrom.reset();
        s->fadeProgress = 1;
      }
    }
    for (const auto& [id, v] : inputs)
      if (v.isNumber()) sk.inputValues[id] = v.n;
    for (const auto& [id, emitting] : emitterOverrides) sk.particleValues[id].emitting = emitting;
    sm.applyBindings();
    sk.update(dt);
    sk.updateWorldTransform();
  }

  /** Load a state's scripts into its instance and run their onStart (as on entering it). */
  void startStateScripts(StateInstance& inst) {
    for (const auto& id : inst.data->scripts) {
      const ScriptData* s = nullptr;
      for (const auto& sc : sm.skeleton.doc.scripts)
        if (sc.id == id) s = &sc;
      if (!s || !host) continue;
      try {
        auto h = host->load(*s, makeApi());
        ScriptHandle* raw = h.get();
        inst.scripts.push_back(std::move(h));
        safeCall(raw, "onStart");
      } catch (const std::exception& e) {
        error(e.what());
      }
    }
  }
};

StateMachineInstance::StateMachineInstance(Skeleton& sk, const StateMachineData& d, std::shared_ptr<ScriptHost> host)
    : skeleton(sk), data(d), audio(sk.doc, [this](const AudioCommand& c) {
        if (onAudio) onAudio(c);
      }) {
  impl = std::make_unique<Impl>(*this, std::move(host));
  for (const auto& i : d.inputs) impl->inputs.push_back({i.id, i.type == InputType::Trigger ? Value::boolean(false) : i.defaultValue});
  for (const auto& l : d.layers) impl->layers.emplace_back(&l);
  skeleton.textValues = [this](const std::string& name) { return getInput(name); };
}

StateMachineInstance::~StateMachineInstance() {
  if (skeleton.textValues) skeleton.textValues = nullptr;
}

Value StateMachineInstance::getInput(const std::string& ref) const {
  const InputData* i = impl->input(ref);
  if (!i) return {};
  for (const auto& p : impl->inputs)
    if (p.first == i->id) return p.second;
  return {};
}

void StateMachineInstance::setInput(const std::string& ref, const Value& value) {
  const InputData* i = impl->input(ref);
  if (!i) throw std::runtime_error("Input \"" + ref + "\" not found");
  if (i->type == InputType::Trigger) return fire(ref);
  Value v;
  if (i->type == InputType::String) v = Value::string(value.toString());
  else if (i->type == InputType::Bool) v = Value::boolean(value.isString() ? value.s == "true" : value.truthy());
  else {
    v = Value::number(value.toNumber());
    if (!std::isfinite(v.n)) return;
  }
  Value* cur = impl->inputValue(i->id);
  if (cur && cur->strictEquals(v)) return;
  if (cur) *cur = v;
  else impl->inputs.push_back({i->id, v});
  if (i->type == InputType::Bool && i->ownsMute) audio.setMute(i->mutes, v.b);
  if (onInputChange) onInputChange(i->name, v);
}

bool StateMachineInstance::setBusMute(const std::optional<Id>& bus, std::optional<bool> muted) {
  const bool next = muted ? *muted : !audio.isMuted(bus);
  const InputData* owner = nullptr;
  for (const auto& i : data.inputs)
    if (i.type == InputType::Bool && i.ownsMute && i.mutes == bus) {
      owner = &i;
      break;
    }
  if (owner && getInput(owner->id).truthy() != next) setInput(owner->id, Value::boolean(next));
  else audio.setMute(bus, next);
  return next;
}

void StateMachineInstance::fire(const std::string& ref) {
  const InputData* i = impl->input(ref);
  if (!i) throw std::runtime_error("Input \"" + ref + "\" not found");
  if (!impl->isFired(i->id)) impl->fired.push_back(i->id);
  if (onInputChange) onInputChange(i->name, Value::boolean(true));
}

void StateMachineInstance::setEmitter(const std::string& slotRef, bool emitting) {
  Slot* s = skeleton.findSlot(slotRef);
  if (!s) return;
  bool found = false;
  for (auto& p : impl->emitterOverrides)
    if (p.first == s->data->id) {
      p.second = emitting;
      found = true;
    }
  if (!found) impl->emitterOverrides.push_back({s->data->id, emitting});
  if (emitting) skeleton.restartEmitter(s->data->id);
}

std::vector<std::pair<std::string, std::optional<std::string>>> StateMachineInstance::activeStates() const {
  std::vector<std::pair<std::string, std::optional<std::string>>> out;
  for (const auto& l : impl->layers) {
    std::optional<std::string> v;
    if (l.exited) v = std::string("exit");
    else if (l.current) v = l.current->data->name;
    // Like a JS object: a later layer with the same name replaces the earlier value in place.
    bool replaced = false;
    for (auto& o : out)
      if (o.first == l.data->name) {
        o.second = v;
        replaced = true;
      }
    if (!replaced) out.push_back({l.data->name, v});
  }
  return out;
}

void StateMachineInstance::pointer(PointerEvent type, double x, double y) { impl->pending.push_back({type, x, y}); }

void StateMachineInstance::advance(double dt) { impl->advance(dt); }

void StateMachineInstance::applyBindings() {
  Skeleton& sk = skeleton;
  for (const auto& b : data.bindings) {
    Value* raw = impl->inputValue(b.input);
    if (!raw || raw->isUndefined()) continue;
    const double n = raw->toNumber();
    if (!std::isfinite(n)) continue;
    const double t = bindingT(n, b.inMin, b.inMax);
    const double outMin = b.outMin.toNumber(), outMax = b.outMax.toNumber();
    const double lv = outMin + (outMax - outMin) * t;
    if (b.target == "bone") {
      if (Bone* bone = sk.boneById(b.object)) bone->set(boneProp(b.property), lv);
    } else if (b.target == "slot") {
      Slot* slot = sk.slotById(b.object);
      if (!slot) continue;
      if (b.property == "alpha") slot->color = {slot->color[0], slot->color[1], slot->color[2], lv};
      else if (b.property == "color") {
        const RGBA lo = parseHex(b.outMin.toString()), hi = parseHex(b.outMax.toString());
        for (int k = 0; k < 4; k++) slot->color[k] = lo[k] + (hi[k] - lo[k]) * t;
      }
    } else {
      auto it = sk.constraintValues.find(b.object);
      const CProp p = constraintProp(b.property);
      if (it != sk.constraintValues.end() && p != CProp::Unknown) it->second.set(p, lv);
    }
  }
}

void StateMachineInstance::clearOverrides() {
  impl->boneOverrides.clear();
  impl->slotOverrides.clear();
}

void StateMachineInstance::dispose() {
  audio.stopAll();
  impl->handles.clear();
  impl->scripts.clear();
  for (auto& l : impl->layers)
    if (l.current) l.current->scripts.clear();
}

// ---------------- Instance ----------------

Instance::Instance(std::shared_ptr<const Document> d, std::shared_ptr<ScriptHost> h) : doc(std::move(d)), host(std::move(h)) {
  skeleton = std::make_unique<Skeleton>(doc);
  animationState = std::make_unique<AnimationState>(*skeleton);
  animationState->onEvent = [this](const FiredEvent& e, int) {
    if (onEvent) onEvent(e);
  };
  animationState->onAudio = [this](const AudioCommand& c) {
    if (onAudio) onAudio(c);
  };
}

Instance::~Instance() {
  stateMachine.reset();
}

std::shared_ptr<TrackEntry> Instance::play(const std::string& animation, bool loop, int track) {
  if (stateMachine) {
    stateMachine->dispose();
    stateMachine.reset();
  }
  return animationState->setAnimation(track, animation, loop);
}

/** A bus id for a name or id; nullopt inside for the master ("" or "master"); false when there is no such bus. */
static bool busRef(const Document& doc, const std::string& ref, std::optional<Id>& out) {
  if (ref.empty() || ref == "master") {
    out = std::nullopt;
    return true;
  }
  if (!doc.audio) return false;
  for (const auto& b : doc.audio->buses)
    if (b.id == ref) return (out = b.id), true;
  for (const auto& b : doc.audio->buses)
    if (b.name == ref) return (out = b.id), true;
  return false;
}

std::optional<bool> Instance::setBusMuted(const std::string& bus, std::optional<bool> muted) {
  std::optional<Id> id;
  if (!busRef(*doc, bus, id)) return std::nullopt;
  return stateMachine ? stateMachine->setBusMute(id, muted) : animationState->audio.setMute(id, muted);
}

std::optional<bool> Instance::isBusMuted(const std::string& bus) const {
  std::optional<Id> id;
  if (!busRef(*doc, bus, id)) return std::nullopt;
  return stateMachine ? stateMachine->audio.isMuted(id) : animationState->audio.isMuted(id);
}

StateMachineInstance& Instance::useStateMachine(const std::string& name) {
  const StateMachineData* data = name.empty() ? (doc->stateMachines.empty() ? nullptr : &doc->stateMachines[0]) : doc->findStateMachine(name);
  if (!data) throw std::runtime_error(name.empty() ? "Document has no state machine" : "State machine \"" + name + "\" not found");
  if (stateMachine) {
    stateMachine->dispose();
    stateMachine.reset();
  }
  animationState->clearTracks();
  stateMachine = std::make_unique<StateMachineInstance>(*skeleton, *data, host);
  stateMachine->onAudio = [this](const AudioCommand& c) {
    if (onAudio) onAudio(c);
  };
  stateMachine->onEvent = [this](const FiredEvent& e) {
    if (onEvent) onEvent(e);
  };
  stateMachine->onStateChange = [this](const std::string& l, const std::string* f, const std::string& t) {
    if (onStateChange) onStateChange(l, f, t);
  };
  return *stateMachine;
}

void Instance::advance(double dt) {
  if (stateMachine) {
    stateMachine->advance(dt);
    return;
  }
  animationState->update(dt);
  skeleton->setToSetupPose();
  animationState->apply();
  skeleton->update(dt);
  skeleton->updateWorldTransform();
}

void Instance::pointer(PointerEvent type, double x, double y) {
  if (stateMachine) stateMachine->pointer(type, x, y);
}

void Instance::dispose() {
  if (stateMachine) stateMachine->dispose();
  animationState->clearTracks();
}

// ---------------- Playback state (spec §13) ----------------

namespace {
constexpr const char* PLAYBACK_FORMAT = "openbone-playback";
const char* const BONE_OVERRIDE_NAMES[7] = {"x", "y", "rotation", "scaleX", "scaleY", "shearX", "shearY"};

/** A number as JSON: whole numbers as integers (as JSON.stringify writes them), NaN / infinities as null. */
json jnum(double v) {
  if (!std::isfinite(v)) return nullptr;
  if (v == std::trunc(v) && std::fabs(v) < 9007199254740992.0) return (long long)v;
  return v;
}
double rnum(const json& o, const char* key, double fallback = 0) {
  if (!o.is_object()) return fallback;
  auto it = o.find(key);
  return it != o.end() && it->is_number() ? it->get<double>() : fallback;
}
double rnum(const json& v, double fallback = 0) { return v.is_number() ? v.get<double>() : fallback; }
bool rbool(const json& o, const char* key) {
  if (!o.is_object()) return false;
  auto it = o.find(key);
  return it != o.end() && it->is_boolean() && it->get<bool>();
}
const json& rget(const json& o, const char* key) {
  static const json nul;
  if (!o.is_object()) return nul;
  auto it = o.find(key);
  return it == o.end() ? nul : *it;
}
std::optional<std::string> rstr(const json& o, const char* key) {
  const json& v = rget(o, key);
  return v.is_string() ? std::optional<std::string>(v.get<std::string>()) : std::nullopt;
}
json curveJson(const Curve& c) {
  if (c.kind == Curve::Kind::Stepped) return "stepped";
  if (c.kind == Curve::Kind::Bezier) return json::array({jnum(c.x1), jnum(c.y1), jnum(c.x2), jnum(c.y2)});
  return "linear";
}
Curve curveFrom(const json& j) {
  Curve c;
  if (j.is_string() && j.get<std::string>() == "stepped") c.kind = Curve::Kind::Stepped;
  else if (j.is_array() && j.size() >= 4) {
    c.kind = Curve::Kind::Bezier;
    c.x1 = rnum(j[0]);
    c.y1 = rnum(j[1]);
    c.x2 = rnum(j[2]);
    c.y2 = rnum(j[3]);
  }
  return c;
}
json parseState(const std::string& text) {
  json j = json::parse(text, nullptr, false);
  if (j.is_discarded()) throw std::runtime_error("Not an OpenBone playback state (invalid JSON)");
  return j;
}
/** Throw a clear error for something that isn't a version 1 snapshot. */
void checkPlaybackState(const json& o) {
  const json& f = rget(o, "format");
  const json& sk = rget(o, "skeleton");
  if (!f.is_string() || f.get<std::string>() != PLAYBACK_FORMAT || sk.is_null() || (sk.is_boolean() && !sk.get<bool>()))
    throw std::runtime_error("Not an OpenBone playback state");
  const json& v = rget(o, "version");
  if (!(v.is_number() && v.get<double>() == 1)) {
    const std::string shown = v.is_number() ? jsNumberToString(v.get<double>()) : v.is_null() ? "undefined" : v.is_string() ? v.get<std::string>() : v.dump();
    throw std::runtime_error("Playback state version " + shown + " needs a newer runtime (this one reads version 1)");
  }
}
}  // namespace

struct PlaybackStateIO {
  /** The name a slot shows an attachment under (its current skin first, then the default skin), if any. */
  static std::optional<std::string> attachmentNameOf(const Skeleton& sk, const Slot& slot, const Attachment* att) {
    auto in = [&](const SkinData* skin) -> std::optional<std::string> {
      if (!skin) return std::nullopt;
      auto it = skin->attachments.find(slot.data->id);
      if (it == skin->attachments.end()) return std::nullopt;
      for (size_t i = 0; i < it->second.list.size(); i++)
        if (it->second.list[i].get() == att) return it->second.keys[i];
      return std::nullopt;
    };
    const auto& skins = sk.doc.skeleton.skins;
    if (auto n = in(sk.skin)) return n;
    if (!skins.empty())
      if (auto n = in(&skins[0])) return n;
    for (const auto& k : skins)
      if (auto n = in(&k)) return n;
    return std::nullopt;
  }

  static json saveSkeleton(const Skeleton& sk) {
    auto p6 = [](const PhysParticle& q) { return json::array({jnum(q.x), jnum(q.y), jnum(q.vx), jnum(q.vy), jnum(q.px), jnum(q.py)}); };
    json physics = json::object();
    for (const auto& [id, st] : sk.physicsState)
      physics[id] = {{"origin", p6(st->origin)},
                     {"tip", p6(st->tip)},
                     {"lastO", json::array({jnum(st->lastO[0]), jnum(st->lastO[1])})},
                     {"lastT", json::array({jnum(st->lastT[0]), jnum(st->lastT[1])})},
                     {"time", jnum(st->time)},
                     {"steps", jnum(st->steps)}};
    json emitters = json::object();
    for (const auto& [id, em] : sk.emitters) {
      const Slot* slot = sk.slotById(id);
      std::optional<std::string> name = slot ? attachmentNameOf(sk, *slot, em->data) : std::nullopt;
      if (!name) continue;
      json parts = json::array();
      for (const auto& q : em->particles)
        parts.push_back(json::array({jnum(q.x), jnum(q.y), jnum(q.vx), jnum(q.vy), jnum(q.age), jnum(q.life), jnum(q.size0), jnum(q.size1),
                                     jnum(q.rot0), jnum(q.rot1), jnum(q.spin)}));
      emitters[id] = {{"attachment", *name},
                      {"cycle", jnum(em->cycle)},
                      {"steps", em->steps},
                      {"pending", jnum(em->pending)},
                      {"acc", jnum(em->acc)},
                      {"wasEmitting", em->wasEmitting},
                      {"rng", em->rngState},
                      {"lastX", jnum(em->lastX)},
                      {"lastY", jnum(em->lastY)},
                      {"particles", std::move(parts)}};
    }
    json texts = json::object();
    for (const auto& [id, t] : sk.textOverrides) texts[id] = t;
    json bursts = json::object();
    for (const auto& [id, n] : sk.pendingBursts) bursts[id] = jnum(n);
    json out = {{"x", jnum(sk.x)},
            {"y", jnum(sk.y)},
            {"scaleX", jnum(sk.scaleX)},
            {"scaleY", jnum(sk.scaleY)},
            {"skin", sk.skin ? json(sk.skin->id) : json(nullptr)},
            {"keyedSkin", sk.keyedSkin},
            {"skinBeforeKeys", sk.skinBeforeKeys ? json(sk.skinBeforeKeys->id) : json(nullptr)},
            {"clock", jnum(sk.clock)},
            {"pendingDt", jnum(sk.pendingDt)},
            {"particlePending", jnum(sk.particlePending)},
            {"texts", std::move(texts)},
            {"physics", std::move(physics)},
            {"particles", {{"steps", sk.particleSteps}, {"frac", jnum(sk.particleFrac)}, {"emitters", std::move(emitters)}, {"bursts", std::move(bursts)}}}};
    const auto& nested = sk.doc.skeleton.nested;
    if (!nested.empty()) {
      json list = json::array();
      for (size_t i = 0; i < nested.size(); i++) {
        const std::optional<Id>& a = sk.nestedAnimationAt(i);
        list.push_back({{"time", jnum(sk.nestedClock(i))}, {"animation", a ? json(*a) : json(nullptr)}});
      }
      out["nested"] = std::move(list);
    }
    return out;
  }

  static void restoreSkeleton(Skeleton& sk, const json& st) {
    auto skin = [&](const json& id) -> const SkinData* {
      if (!id.is_string()) return nullptr;
      for (const auto& k : sk.doc.skeleton.skins)
        if (k.id == id.get<std::string>()) return &k;
      return nullptr;
    };
    sk.x = rnum(st, "x");
    sk.y = rnum(st, "y");
    sk.scaleX = rnum(st, "scaleX", 1);
    sk.scaleY = rnum(st, "scaleY", 1);
    sk.skin = skin(rget(st, "skin"));
    sk.keyedSkin = rbool(st, "keyedSkin");
    sk.skinBeforeKeys = skin(rget(st, "skinBeforeKeys"));
    sk.updateActive();
    sk.clock = rnum(st, "clock");
    sk.pendingDt = rnum(st, "pendingDt");
    sk.particlePending = rnum(st, "particlePending");
    sk.nestedClocks.clear();
    sk.nestedAnimations.clear();
    const json& nested = rget(st, "nested");
    if (nested.is_array()) {
      const auto& data = sk.doc.skeleton.nested;
      sk.nestedClocks.resize(nested.size());
      sk.nestedAnimations.resize(nested.size());
      for (size_t i = 0; i < nested.size(); i++) {
        const json& t = rget(nested[i], "time");
        if (t.is_number()) sk.nestedClocks[i] = t.get<double>();
        const json& a = rget(nested[i], "animation");
        const std::optional<Id> anim = a.is_string() ? std::optional<Id>(a.get<std::string>()) : std::nullopt;
        if (i >= data.size() || anim != data[i].animation) sk.nestedAnimations[i] = anim;
      }
    }
    sk.textOverrides.clear();
    const json& texts = rget(st, "texts");
    if (texts.is_object())
      for (auto it = texts.begin(); it != texts.end(); ++it)
        if (it.value().is_string()) sk.textOverrides[it.key()] = it.value().get<std::string>();
    auto particle = [](const json& q) {
      PhysParticle p{};
      if (q.is_array() && q.size() >= 6) p = {rnum(q[0]), rnum(q[1]), rnum(q[2]), rnum(q[3]), rnum(q[4]), rnum(q[5])};
      return p;
    };
    auto pair = [](const json& q, double out[2]) {
      out[0] = q.is_array() && q.size() > 0 ? rnum(q[0]) : 0;
      out[1] = q.is_array() && q.size() > 1 ? rnum(q[1]) : 0;
    };
    sk.physicsState.clear();
    const json& physics = rget(st, "physics");
    if (physics.is_object())
      for (auto it = physics.begin(); it != physics.end(); ++it) {
        const json& v = it.value();
        auto ps = std::make_unique<PhysicsState>();
        ps->origin = particle(rget(v, "origin"));
        ps->tip = particle(rget(v, "tip"));
        pair(rget(v, "lastO"), ps->lastO);
        pair(rget(v, "lastT"), ps->lastT);
        ps->time = rnum(v, "time");
        ps->steps = rnum(v, "steps");
        sk.physicsState[it.key()] = std::move(ps);
      }
    const json& parts = rget(st, "particles");
    sk.particleSteps = (long long)rnum(parts, "steps");
    sk.particleFrac = rnum(parts, "frac");
    sk.pendingBursts.clear();
    const json& bursts = rget(parts, "bursts");
    if (bursts.is_object())
      for (auto it = bursts.begin(); it != bursts.end(); ++it) sk.pendingBursts.push_back({it.key(), rnum(it.value())});
    sk.emitters.clear();
    const json& ems = rget(parts, "emitters");
    if (ems.is_object())
      for (auto it = ems.begin(); it != ems.end(); ++it) {
        const json& es = it.value();
        Slot* slot = sk.slotById(it.key());
        const std::optional<std::string> name = rstr(es, "attachment");
        const Attachment* att = slot && name ? sk.getAttachment(*slot, name) : nullptr;
        if (!att || att->type != AttachmentType::Particles) continue;
        auto em = std::make_unique<ParticleEmitter>(att, hashString(slot->data->name));
        em->cycle = rnum(es, "cycle");
        em->steps = (long long)rnum(es, "steps");
        em->pending = rnum(es, "pending");
        em->acc = rnum(es, "acc");
        em->wasEmitting = rbool(es, "wasEmitting");
        double rng = std::fmod(std::trunc(rnum(es, "rng")), 4294967296.0);
        if (rng < 0) rng += 4294967296.0;
        em->rngState = uint32_t(rng);
        em->lastX = rnum(es, "lastX", NAN);
        em->lastY = rnum(es, "lastY", NAN);
        const json& ps = rget(es, "particles");
        if (ps.is_array())
          for (const json& q : ps) {
            ParticleEmitter::P p{};
            if (q.is_array() && q.size() >= 11)
              p = {rnum(q[0]), rnum(q[1]), rnum(q[2]), rnum(q[3]), rnum(q[4]), rnum(q[5]), rnum(q[6]), rnum(q[7]), rnum(q[8]), rnum(q[9]), rnum(q[10])};
            em->particles.push_back(p);
          }
        sk.emitters[it.key()] = std::move(em);
      }
  }

  static json saveEntry(const TrackEntry& e) {
    return {{"animation", e.animation->id},
            {"loop", e.loop},
            {"time", jnum(e.time)},
            {"prevTime", jnum(e.prevTime)},
            {"speed", jnum(e.speed)},
            {"alpha", jnum(e.alpha)},
            {"mixTime", jnum(e.mixTime)},
            {"mixDuration", jnum(e.mixDuration)},
            {"mixCurve", curveJson(e.mixCurve)},
            {"completedLoops", jnum(e.completedLoops)},
            {"mixingFrom", e.mixingFrom ? saveEntry(*e.mixingFrom) : json(nullptr)}};
  }

  static std::shared_ptr<TrackEntry> restoreEntry(const AnimationState& as, const json& s) {
    const std::optional<std::string> id = rstr(s, "animation");
    auto e = std::make_shared<TrackEntry>(as.resolve(id.value_or("")), rbool(s, "loop"));
    e->time = rnum(s, "time");
    e->prevTime = rnum(s, "prevTime");
    e->speed = rnum(s, "speed", 1);
    e->alpha = rnum(s, "alpha", 1);
    e->mixTime = rnum(s, "mixTime");
    e->mixDuration = rnum(s, "mixDuration");
    e->mixCurve = curveFrom(rget(s, "mixCurve"));
    e->completedLoops = rnum(s, "completedLoops");
    const json& from = rget(s, "mixingFrom");
    if (from.is_object()) e->mixingFrom = restoreEntry(as, from);
    return e;
  }

  static json saveAnimationState(const AnimationState& as) {
    json tracks = json::array();
    for (const auto& e : as.tracks) tracks.push_back(e ? saveEntry(*e) : json(nullptr));
    json queue = json::array();
    for (const auto& q : as.queue) queue.push_back({{"track", q.track}, {"entry", saveEntry(*q.entry)}, {"delay", jnum(q.delay)}, {"mix", jnum(q.mix)}});
    return {{"defaultMix", jnum(as.defaultMix)}, {"defaultMixCurve", curveJson(as.defaultMixCurve)}, {"tracks", std::move(tracks)}, {"queue", std::move(queue)}};
  }

  static void restoreAnimationState(AnimationState& as, const json& st) {
    std::vector<std::shared_ptr<TrackEntry>> tracks;
    const json& ts = rget(st, "tracks");
    if (ts.is_array())
      for (const json& t : ts) tracks.push_back(t.is_object() ? restoreEntry(as, t) : nullptr);
    std::vector<AnimationState::Queued> queue;
    const json& qs = rget(st, "queue");
    if (qs.is_array())
      for (const json& q : qs) queue.push_back({(int)rnum(q, "track"), restoreEntry(as, rget(q, "entry")), rnum(q, "delay"), rnum(q, "mix")});
    as.defaultMix = rnum(st, "defaultMix", 0.2);
    as.defaultMixCurve = curveFrom(rget(st, "defaultMixCurve"));
    as.tracks = std::move(tracks);
    as.queue = std::move(queue);
  }

  static json saveMachine(const StateMachineInstance& m) {
    const auto& im = *m.impl;
    json inputs = json::object();
    for (const auto& [id, v] : im.inputs)
      if (!v.isUndefined()) inputs[id] = v.isNumber() ? jnum(v.n) : valueToJson(v);
    json layers = json::array();
    for (const auto& l : im.layers) {
      json fades = json::array();
      for (const auto& f : l.fades)
        fades.push_back({{"state", f.state ? json(f.state->data->id) : json(nullptr)},
                         {"time", jnum(f.state ? f.state->time : 0)},
                         {"prevTime", jnum(f.state ? f.state->prevTime : 0)},
                         {"mixTime", jnum(f.mixTime)},
                         {"mixDuration", jnum(f.mixDuration)},
                         {"curve", curveJson(f.curve)}});
      layers.push_back({{"id", l.data->id}, {"exited", l.exited}, {"fades", std::move(fades)}});
    }
    json bones = json::object();
    for (const auto& [id, o] : im.boneOverrides) {
      json b = json::object();
      for (int k = 0; k < 7; k++)
        if (o.v[k]) b[BONE_OVERRIDE_NAMES[k]] = jnum(*o.v[k]);
      bones[id] = std::move(b);
    }
    json slots = json::object();
    for (const auto& [id, o] : im.slotOverrides) {
      json x = json::object();
      if (o.color) x["color"] = *o.color;
      if (o.hasAttachment) x["attachment"] = o.attachment ? json(*o.attachment) : json(nullptr);
      slots[id] = std::move(x);
    }
    json emitters = json::object();
    for (const auto& [id, on] : im.emitterOverrides) emitters[id] = on;
    return {{"id", m.data.id},
            {"started", im.started},
            {"elapsed", jnum(im.elapsed)},
            {"inputs", std::move(inputs)},
            {"fired", im.fired},
            {"layers", std::move(layers)},
            {"pointer", {{"x", jnum(im.px)}, {"y", jnum(im.py)}, {"down", im.pdown}}},
            {"hovered", std::vector<Id>(im.hovered.begin(), im.hovered.end())},
            {"pressed", std::vector<Id>(im.pressed.begin(), im.pressed.end())},
            {"boneOverrides", std::move(bones)},
            {"slotOverrides", std::move(slots)},
            {"emitterOverrides", std::move(emitters)}};
  }

  static void restoreMachine(StateMachineInstance& m, const json& st) {
    auto& im = *m.impl;
    const std::string id = rstr(st, "id").value_or("");
    if (id != m.data.id) throw std::runtime_error("Playback state is for state machine \"" + id + "\", not \"" + m.data.id + "\"");
    for (auto& l : im.layers)
      if (l.current) l.current->scripts.clear();
    im.started = rbool(st, "started");
    im.elapsed = rnum(st, "elapsed");
    const json& inputs = rget(st, "inputs");
    for (const auto& i : m.data.inputs) {
      const json& v = rget(inputs, i.id.c_str());
      if (!inputs.is_object() || !inputs.contains(i.id)) continue;
      Value val = v.is_boolean() ? Value::boolean(v.get<bool>()) : v.is_number() ? Value::number(v.get<double>()) : v.is_string() ? Value::string(v.get<std::string>()) : Value::null();
      if (Value* cur = im.inputValue(i.id)) *cur = val;
      else im.inputs.push_back({i.id, val});
      // An input that owns a bus's mute keeps the bus in step.
      if (i.type == InputType::Bool && i.ownsMute) m.audio.setMute(i.mutes, v.is_boolean() && v.get<bool>());
    }
    im.fired.clear();
    const json& fired = rget(st, "fired");
    if (fired.is_array())
      for (const json& f : fired)
        if (f.is_string()) im.fired.push_back(f.get<std::string>());
    const json& layers = rget(st, "layers");
    if (layers.is_array())
      for (const json& ls : layers) {
        const std::optional<std::string> lid = rstr(ls, "id");
        LayerInstance* l = nullptr;
        for (auto& x : im.layers)
          if (lid && x.data->id == *lid) {
            l = &x;
            break;
          }
        if (!l) continue;
        l->exited = rbool(ls, "exited");
        l->fades.clear();
        const json& fades = rget(ls, "fades");
        if (fades.is_array())
          for (const json& f : fades) {
            const json& sid = rget(f, "state");
            std::shared_ptr<StateInstance> inst;
            if (!sid.is_null()) {
              const StateData* data = nullptr;
              for (const auto& x : l->data->states)
                if (sid.is_string() && x.id == sid.get<std::string>()) {
                  data = &x;
                  break;
                }
              if (!data) continue;
              inst = std::make_shared<StateInstance>(data);
              inst->time = rnum(f, "time");
              inst->prevTime = rnum(f, "prevTime");
            }
            l->fades.push_back(Fade{inst, rnum(f, "mixTime"), rnum(f, "mixDuration"), curveFrom(rget(f, "curve"))});
          }
        l->current = l->exited || l->fades.empty() ? nullptr : l->fades[0].state;
      }
    const json& ptr = rget(st, "pointer");
    im.px = rnum(ptr, "x");
    im.py = rnum(ptr, "y");
    im.pdown = rbool(ptr, "down");
    auto idSet = [&](const char* key) {
      std::unordered_set<Id> out;
      const json& a = rget(st, key);
      if (a.is_array())
        for (const json& x : a)
          if (x.is_string()) out.insert(x.get<std::string>());
      return out;
    };
    im.hovered = idSet("hovered");
    im.pressed = idSet("pressed");
    im.boneOverrides.clear();
    const json& bones = rget(st, "boneOverrides");
    if (bones.is_object())
      for (auto it = bones.begin(); it != bones.end(); ++it) {
        BoneOverride o;
        for (int k = 0; k < 7; k++) {
          const json& v = rget(it.value(), BONE_OVERRIDE_NAMES[k]);
          if (v.is_number()) o.v[k] = v.get<double>();
        }
        im.boneOverrides.push_back({it.key(), o});
      }
    im.slotOverrides.clear();
    const json& slots = rget(st, "slotOverrides");
    if (slots.is_object())
      for (auto it = slots.begin(); it != slots.end(); ++it) {
        SlotOverride o;
        o.color = rstr(it.value(), "color");
        if (it.value().is_object() && it.value().contains("attachment")) {
          o.hasAttachment = true;
          o.attachment = rstr(it.value(), "attachment");
        }
        im.slotOverrides.push_back({it.key(), o});
      }
    im.emitterOverrides.clear();
    const json& ems = rget(st, "emitterOverrides");
    if (ems.is_object())
      for (auto it = ems.begin(); it != ems.end(); ++it) im.emitterOverrides.push_back({it.key(), it.value().is_boolean() && it.value().get<bool>()});
    im.pending.clear();
    im.pendingEvents.clear();
    if (im.started) {
      // Scripts start over: the machine's own, then the current states' (as on entering them).
      if (im.scripts.empty())
        for (const auto& sid : m.data.scripts)
          if (ScriptHandle* h = im.scriptFor(sid)) {
            im.scripts.push_back(h);
            im.safeCall(h, "onStart");
          }
      for (auto& l : im.layers)
        if (l.current) im.startStateScripts(*l.current);
    }
    im.pose(0);
  }
};

std::string Skeleton::saveState() const { return PlaybackStateIO::saveSkeleton(*this).dump(); }
void Skeleton::restoreState(const std::string& text) { PlaybackStateIO::restoreSkeleton(*this, parseState(text)); }
std::string AnimationState::saveState() const { return PlaybackStateIO::saveAnimationState(*this).dump(); }
void AnimationState::restoreState(const std::string& text) { PlaybackStateIO::restoreAnimationState(*this, parseState(text)); }
std::string StateMachineInstance::saveState() const { return PlaybackStateIO::saveMachine(*this).dump(); }
void StateMachineInstance::restoreState(const std::string& text) { PlaybackStateIO::restoreMachine(*this, parseState(text)); }

std::string Instance::saveState() const {
  json o = {{"format", PLAYBACK_FORMAT}, {"version", 1}, {"skeleton", PlaybackStateIO::saveSkeleton(*skeleton)}};
  if (stateMachine) o["stateMachine"] = PlaybackStateIO::saveMachine(*stateMachine);
  else o["animationState"] = PlaybackStateIO::saveAnimationState(*animationState);
  return o.dump();
}

void Instance::restoreState(const std::string& text) {
  const json st = parseState(text);
  checkPlaybackState(st);
  const json& machine = rget(st, "stateMachine");
  if (machine.is_object()) {
    const std::string id = rstr(machine, "id").value_or("");
    StateMachineInstance* sm = stateMachine && stateMachine->data.id == id ? stateMachine.get() : &useStateMachine(id);
    PlaybackStateIO::restoreSkeleton(*skeleton, st["skeleton"]);
    PlaybackStateIO::restoreMachine(*sm, machine);
    return;
  }
  if (stateMachine) {
    stateMachine->dispose();
    stateMachine.reset();
  }
  PlaybackStateIO::restoreSkeleton(*skeleton, st["skeleton"]);
  const json& anims = rget(st, "animationState");
  if (anims.is_object()) PlaybackStateIO::restoreAnimationState(*animationState, anims);
  else animationState->clearTracks();
  skeleton->setToSetupPose();
  animationState->apply();
  skeleton->updateWorldTransform();
}

std::unique_ptr<Instance> Instance::clone() const {
  auto copy = std::make_unique<Instance>(doc, host);
  copy->restoreState(saveState());
  return copy;
}

}  // namespace openbone

package com.openbone.runtime;

import com.openbone.runtime.data.AnimationData;
import com.openbone.runtime.data.Curve;
import com.openbone.runtime.data.EventData;
import com.openbone.runtime.data.Inherit;
import com.openbone.runtime.data.OpenBoneDocument;
import com.openbone.runtime.data.ScriptData;
import com.openbone.runtime.data.StateMachineData;
import com.openbone.runtime.data.StateMachineData.Action;
import com.openbone.runtime.data.StateMachineData.Binding;
import com.openbone.runtime.data.StateMachineData.Condition;
import com.openbone.runtime.data.StateMachineData.Input;
import com.openbone.runtime.data.StateMachineData.Layer;
import com.openbone.runtime.data.StateMachineData.Listener;
import com.openbone.runtime.data.StateMachineData.State;
import com.openbone.runtime.data.StateMachineData.Transition;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Runs a Rive-style state machine over a skeleton: inputs, layered states with cross-fades, pointer listeners, events,
 * bindings and scripts (runtime/state-machine.ts, docs/runtime-spec.md §9).
 */
public final class StateMachineInstance {
  /** Receives state machine events. */
  public interface EventListener {
    default void event(FiredEvent e) {}

    default void stateChange(String layer, String from, String to) {}

    default void inputChange(String name, Object value) {}

    default void log(List<Object> args) {}

    default void error(Throwable error) {}

    default void audio(AudioCommand c) {}
  }

  private static final AtomicInteger STATE_COUNTER = new AtomicInteger();
  private static final double ON_COMPLETE_MIX = 0.1;

  private static final class StateInstance {
    final String uid = "state_" + STATE_COUNTER.incrementAndGet();
    final State data;
    double time, prevTime = -1e-6;
    final List<ScriptHandle> scripts = new ArrayList<>();

    StateInstance(State data) {
      this.data = data;
    }
  }

  /** A state in a layer's chain of cross-fades, fading in over the next (older) one. {@code state} null: the layer's exit. */
  private static final class Fade {
    final StateInstance state;
    double mixTime;
    final double mixDuration;
    final Curve curve;

    Fade(StateInstance state, double mixDuration, Curve curve) {
      this.state = state;
      this.mixDuration = mixDuration;
      this.curve = curve != null ? curve : Curve.LINEAR;
    }
  }

  /** Interrupted fades kept fading out at most this deep; older ones are dropped. */
  private static final int MAX_MIX_CHAIN = 8;

  /** A fade's eased weight: 1 once it is over (or for the oldest state, which fades over nothing). */
  private static double fadeWeight(Fade f, boolean older) {
    if (!older) return 1;
    // Clamped: an overshooting curve (backOut) mustn't push the mix past either pose.
    return Math.min(1, Math.max(0, f.curve.apply(f.mixDuration > 0 ? Math.min(1, f.mixTime / f.mixDuration) : 1)));
  }

  private static final class LayerInstance {
    final Layer data;
    StateInstance current;
    /** The cross-fade chain, newest first ({@code fades.get(0).state} is {@code current}). The oldest one isn't fading in. */
    List<Fade> fades = new ArrayList<>();
    boolean exited;

    LayerInstance(Layer data) {
      this.data = data;
    }
  }

  private static final class PointerEvent {
    final String type;
    final double x, y;

    PointerEvent(String type, double x, double y) {
      this.type = type;
      this.x = x;
      this.y = y;
    }
  }

  public final Skeleton skeleton;
  public final StateMachineData data;
  public final OpenBoneDocument doc;
  /** Input values by input id: Double, Boolean or String (null = undefined). */
  public final Map<String, Object> inputs = new LinkedHashMap<>();
  /** Sounds started by states, audio keys, event audio and listeners. */
  public final AudioDirector audio;
  private final Set<String> fired = new LinkedHashSet<>();
  private final List<LayerInstance> layers = new ArrayList<>();
  private List<PointerEvent> pending = new ArrayList<>();
  private final Set<String> hovered = new HashSet<>(), pressed = new HashSet<>();
  private double pointerX, pointerY;
  private boolean pointerDown;
  private final List<ScriptHandle> scripts = new ArrayList<>();
  private final Map<String, Map<String, Double>> boneOverrides = new LinkedHashMap<>();
  private final Map<String, Map<String, Object>> slotOverrides = new LinkedHashMap<>();
  private final Map<String, Boolean> emitterOverrides = new LinkedHashMap<>();
  private List<FiredEvent> pendingEvents = new ArrayList<>();
  private double elapsed;
  private boolean started;
  private final ScriptHost scriptHost;
  private final Map<String, ScriptHandle> handles = new HashMap<>();
  private final List<EventListener> listeners = new CopyOnWriteArrayList<>();

  public StateMachineInstance(Skeleton skeleton, StateMachineData data, ScriptHost scriptHost) {
    this.skeleton = skeleton;
    this.data = data;
    this.doc = skeleton.doc;
    this.scriptHost = scriptHost;
    audio = new AudioDirector(doc, c -> {
      for (EventListener l : listeners) l.audio(c);
    });
    for (Input i : data.inputs) inputs.put(i.id, i.type.equals("trigger") ? Boolean.FALSE : i.defaultValue);
    for (Layer l : data.layers) layers.add(new LayerInstance(l));
    skeleton.textValues = this::getInput;
  }

  public void addListener(EventListener l) {
    listeners.add(l);
  }

  public void removeListener(EventListener l) {
    listeners.remove(l);
  }

  /** Seconds advanced so far. */
  public double elapsed() {
    return elapsed;
  }

  // ---------------- Inputs ----------------

  private Input input(String ref) {
    for (Input i : data.inputs) if (i.id.equals(ref) || i.name.equals(ref)) return i;
    return null;
  }

  /** Input value by id or name (Double, Boolean or String), or null. */
  public Object getInput(String name) {
    Input i = input(name);
    return i != null ? inputs.get(i.id) : null;
  }

  /** Set an input by id or name (a trigger fires). Strings, bools and numbers are converted like the TypeScript runtime. */
  public void setInput(String name, Object value) {
    Input i = input(name);
    if (i == null) throw new IllegalArgumentException("Input \"" + name + "\" not found");
    if (i.type.equals("trigger")) {
      fire(name);
      return;
    }
    Object v;
    if (i.type.equals("string")) v = JsNum.str(value);
    else if (i.type.equals("bool")) v = value instanceof String ? value.equals("true") : JsNum.truthy(value);
    else {
      double n = JsNum.toNumber(value);
      if (!Double.isFinite(n)) return;
      v = n;
    }
    if (JsNum.strictEquals(inputs.get(i.id), v)) return;
    inputs.put(i.id, v);
    if (i.type.equals("bool") && i.ownsMute) audio.setMute(i.mutes, (Boolean) v);
    for (EventListener l : listeners) l.inputChange(i.name, v);
  }

  /**
   * Mute, unmute or toggle (null) a bus id (null = the master). When a bool input owns that bus's mute, it goes
   * through the input so both stay in step. Returns the new state.
   */
  public boolean setBusMute(String bus, Boolean muted) {
    boolean next = muted != null ? muted : !audio.isMuted(bus);
    Input owner = null;
    for (Input i : data.inputs)
      if (i.type.equals("bool") && i.ownsMute && java.util.Objects.equals(i.mutes, bus)) {
        owner = i;
        break;
      }
    if (owner != null && JsNum.truthy(getInput(owner.id)) != next) setInput(owner.id, next);
    else audio.setMute(bus, next);
    return next;
  }

  public void setBool(String name, boolean v) {
    setInput(name, v);
  }

  public void setNumber(String name, double v) {
    setInput(name, v);
  }

  public void setString(String name, String v) {
    setInput(name, v);
  }

  /** Show fixed text (or a template) in a slot's text attachment; null restores its own. */
  public void setText(String slot, String text) {
    skeleton.setText(slot, text);
  }

  public void fire(String name) {
    Input i = input(name);
    if (i == null) throw new IllegalArgumentException("Input \"" + name + "\" not found");
    fired.add(i.id);
    for (EventListener l : listeners) l.inputChange(i.name, Boolean.TRUE);
  }

  /** Current state name per layer ("exit" for an exited layer, null for none). */
  public Map<String, String> activeStates() {
    Map<String, String> out = new LinkedHashMap<>();
    for (LayerInstance l : layers) out.put(l.data.name, l.exited ? "exit" : l.current != null ? l.current.data.name : null);
    return out;
  }

  // ---------------- Pointer ----------------

  /** Queue a pointer event ("down", "up" or "move") in skeleton space (y up); processed on the next advance. */
  public void pointer(String type, double x, double y) {
    pending.add(new PointerEvent(type, x, y));
  }

  private void processPointer() {
    List<PointerEvent> evs = pending;
    pending = new ArrayList<>();
    for (PointerEvent p : evs) {
      pointerX = p.x;
      pointerY = p.y;
      pointerDown = p.type.equals("down") || (!p.type.equals("up") && pointerDown);
      for (ScriptHandle s : scripts) {
        Map<String, Object> arg = new LinkedHashMap<>();
        arg.put("type", p.type);
        arg.put("x", p.x);
        arg.put("y", p.y);
        safeCall(s, "onPointer", arg);
      }
      for (Listener li : data.listeners) {
        boolean hit = li.slot != null && !li.slot.isEmpty() ? hit(li.slot, p.x, p.y) : true;
        String key = li.id;
        boolean fire = false;
        switch (li.event) {
          case "move": fire = hit && p.type.equals("move"); break;
          case "down": fire = hit && p.type.equals("down"); break;
          case "up": fire = hit && p.type.equals("up"); break;
          case "click":
            if (p.type.equals("down") && hit) pressed.add(key);
            if (p.type.equals("up")) {
              fire = hit && pressed.contains(key);
              pressed.remove(key);
            }
            break;
          case "enter":
          case "exit": {
            boolean was = hovered.contains(key);
            if (hit && !was) {
              hovered.add(key);
              fire = li.event.equals("enter");
            } else if (!hit && was) {
              hovered.remove(key);
              fire = li.event.equals("exit");
            }
            break;
          }
          default: break;
        }
        if (fire) runActions(li, li.actions);
      }
    }
  }

  private boolean hit(String slotId, double x, double y) {
    Slot slot = skeleton.slotById(slotId);
    return slot != null && skeleton.hitTest(slot, x, y);
  }

  private void runActions(Listener li, List<Action> actions) {
    for (Action a : actions) {
      switch (a.type) {
        case "setInput":
          setInput(a.input, a.value);
          break;
        case "toggleInput":
          setInput(a.input, !JsNum.truthy(inputs.get(a.input)));
          break;
        case "fireTrigger":
          fire(a.input);
          break;
        case "reportEvent": {
          EventData ev = doc.eventById(a.event);
          if (ev != null) {
            if (ev.audio != null && !ev.audio.isEmpty()) {
              AudioDirector.PlayOptions o = new AudioDirector.PlayOptions();
              o.volume = ev.volume;
              o.source = "event:" + ev.name;
              audio.play(ev.audio, o);
            }
            pendingEvents.add(new FiredEvent(ev.name, ev.id, elapsed, ev.intValue, ev.floatValue, ev.stringValue, null, null, ""));
          }
          break;
        }
        case "playSound": {
          AudioDirector.PlayOptions o = new AudioDirector.PlayOptions();
          o.volume = a.volume;
          o.source = "listener:" + li.name;
          audio.play(a.sound, o);
          break;
        }
        case "stopSound":
          audio.stopSound(a.sound, a.fade);
          break;
        case "runScript": {
          ScriptData script = doc.scriptById(a.script);
          ScriptHandle handle = script != null ? scriptFor(script.id) : null;
          if (handle != null) safeCall(handle, a.fn);
          break;
        }
        case "setEmitter":
          setEmitter(a.slot, a.emitting);
          break;
        case "emitParticles":
          skeleton.emitParticles(a.slot, a.count);
          break;
        case "setMute":
          setBusMute(a.bus, a.muted);
          break;
        default:
          break;
      }
    }
  }

  /** Switch a slot's particle emitter; switching it on restarts its cycle so bursts replay. */
  public void setEmitter(String slotRef, boolean emitting) {
    Slot slot = skeleton.findSlot(slotRef);
    if (slot == null) return;
    emitterOverrides.put(slot.data.id, emitting);
    if (emitting) skeleton.restartEmitter(slot.data.id);
  }

  // ---------------- Scripts ----------------

  private final ScriptApi api = this::apiCall;

  @SuppressWarnings("unchecked")
  private Object apiCall(String method, List<Object> args) {
    Object a0 = args.size() > 0 ? args.get(0) : null;
    Object a1 = args.size() > 1 ? args.get(1) : null;
    switch (method) {
      case "time":
        return elapsed;
      case "input": {
        Object v = getInput(JsNum.str(a0));
        return v != null ? v : Json.Undefined.INSTANCE;
      }
      case "setInput":
        setInput(JsNum.str(a0), a1);
        return Json.Undefined.INSTANCE;
      case "fire":
        fire(JsNum.str(a0));
        return Json.Undefined.INSTANCE;
      case "emit": {
        String name = JsNum.str(a0);
        Map<String, Object> payload = a1 instanceof Map ? (Map<String, Object>) a1 : new HashMap<>();
        EventData ev = null;
        for (EventData e : doc.events)
          if (e.name.equals(name) || e.id.equals(name)) {
            ev = e;
            break;
          }
        if (ev != null && ev.audio != null && !ev.audio.isEmpty()) {
          AudioDirector.PlayOptions o = new AudioDirector.PlayOptions();
          o.volume = ev.volume;
          o.source = "event:" + ev.name;
          audio.play(ev.audio, o);
        }
        Object pi = payload.get("int"), pf = payload.get("float"), ps = payload.get("string");
        pendingEvents.add(new FiredEvent(name, ev != null ? ev.id : name, elapsed,
            pi != null ? JsNum.toNumber(pi) : ev != null ? ev.intValue : 0,
            pf != null ? JsNum.toNumber(pf) : ev != null ? ev.floatValue : 0,
            ps != null ? JsNum.str(ps) : ev != null ? ev.stringValue : "", null, null, ""));
        return Json.Undefined.INSTANCE;
      }
      case "bone": {
        Bone b = skeleton.findBone(JsNum.str(a0));
        if (b == null) return null;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("x", b.x);
        m.put("y", b.y);
        m.put("rotation", b.rotation);
        m.put("scaleX", b.scaleX);
        m.put("scaleY", b.scaleY);
        m.put("worldX", b.world.x);
        m.put("worldY", b.world.y);
        m.put("worldRotation", b.worldRotation());
        return m;
      }
      case "setBone": {
        Bone b = skeleton.findBone(JsNum.str(a0));
        if (b != null && a1 instanceof Map) {
          Map<String, Double> o = boneOverrides.computeIfAbsent(b.data.id, k -> new LinkedHashMap<>());
          for (Map.Entry<String, Object> e : ((Map<String, Object>) a1).entrySet()) o.put(e.getKey(), JsNum.toNumber(e.getValue()));
        }
        return Json.Undefined.INSTANCE;
      }
      case "slot": {
        Slot s = skeleton.findSlot(JsNum.str(a0));
        if (s != null && a1 instanceof Map) slotOverrides.computeIfAbsent(s.data.id, k -> new LinkedHashMap<>()).putAll((Map<String, Object>) a1);
        return Json.Undefined.INSTANCE;
      }
      case "pointer": {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("x", pointerX);
        m.put("y", pointerY);
        m.put("down", pointerDown);
        return m;
      }
      case "log":
        for (EventListener l : listeners) l.log(args);
        return Json.Undefined.INSTANCE;
      default:
        return Json.Undefined.INSTANCE;
    }
  }

  private ScriptHandle scriptFor(String id) {
    if (scriptHost == null) return null;
    ScriptHandle h = handles.get(id);
    if (h == null) {
      ScriptData s = doc.scriptById(id);
      if (s == null) return null;
      try {
        h = scriptHost.load(s, api);
      } catch (Throwable e) {
        error(e);
        return null;
      }
      handles.put(id, h);
    }
    return h;
  }

  private void error(Throwable e) {
    for (EventListener l : listeners) l.error(e);
  }

  private void safeCall(ScriptHandle h, String fn, Object... args) {
    try {
      if (h.has(fn)) h.call(fn, args);
    } catch (Throwable e) {
      error(e);
    }
  }

  private void start() {
    started = true;
    // Inputs that own a bus's mute: a true default mutes it; a bus already muted shows as true.
    for (Input i : data.inputs) {
      if (!i.type.equals("bool") || !i.ownsMute) continue;
      if (JsNum.truthy(inputs.get(i.id))) audio.setMute(i.mutes, true);
      else if (audio.isMuted(i.mutes)) inputs.put(i.id, true);
    }
    for (String id : data.scripts) {
      ScriptHandle h = scriptFor(id);
      if (h != null) {
        scripts.add(h);
        safeCall(h, "onStart");
      }
    }
    for (LayerInstance l : layers) {
      State entry = null;
      for (State s : l.data.states)
        if (s.id.equals(l.data.entry)) {
          entry = s;
          break;
        }
      if (entry != null) enter(l, entry, 0);
    }
  }

  private void stateSounds(State s, String on, String owner) {
    for (StateMachineData.Sound x : s.sounds) {
      if (!x.on.equals(on)) continue;
      if (x.action.equals("stop")) audio.stopSound(x.sound, null);
      else {
        AudioDirector.PlayOptions o = new AudioDirector.PlayOptions();
        o.volume = x.volume;
        o.owner = owner;
        o.tag = owner != null ? "hook:" + x.sound : null;
        o.source = "state:" + s.name;
        audio.play(x.sound, o);
      }
    }
  }

  private void enter(LayerInstance l, State state, double mix) {
    enter(l, state, mix, Curve.LINEAR);
  }

  private void enter(LayerInstance l, State state, double mix, Curve curve) {
    StateInstance prev = l.current;
    if (prev != null) {
      for (ScriptHandle h : prev.scripts) disposeQuietly(h);
      audio.stopOwner(prev.uid, mix, false);
      stateSounds(prev.data, "exit", null);
    }
    // A fade that is still running keeps fading out under the new one, so interrupting it doesn't pop.
    List<Fade> fades = mix > 0 ? new ArrayList<>(l.fades.subList(0, Math.min(l.fades.size(), MAX_MIX_CHAIN - 1))) : new ArrayList<>();
    if (state.type.equals("exit")) {
      l.exited = true;
      l.current = null;
      fades.add(0, new Fade(null, mix, curve));
      l.fades = fades;
    } else {
      StateInstance inst = new StateInstance(state);
      l.current = inst;
      fades.add(0, new Fade(inst, mix, curve));
      l.fades = fades;
      l.exited = false;
      stateSounds(state, "enter", inst.uid);
      for (StateMachineData.Emitter e : state.emitters) setEmitter(e.slot, e.emitting);
      for (StateMachineData.StateInput x : state.inputs) if (input(x.input) != null) setInput(x.input, x.value);
      startStateScripts(inst);
    }
    String from = prev != null ? prev.data.name : null;
    for (EventListener li : listeners) li.stateChange(l.data.name, from, state.name);
  }

  /** Load a state's scripts into its instance and run their onStart (as on entering it). */
  private void startStateScripts(StateInstance inst) {
    for (String id : inst.data.scripts) {
      ScriptData s = doc.scriptById(id);
      if (s == null || scriptHost == null) continue;
      try {
        ScriptHandle h = scriptHost.load(s, api);
        inst.scripts.add(h);
        safeCall(h, "onStart");
      } catch (Throwable e) {
        error(e);
      }
    }
  }

  private static void disposeQuietly(ScriptHandle h) {
    try {
      h.dispose();
    } catch (Throwable ignored) {
      // ignore
    }
  }

  // ---------------- Transitions ----------------

  private boolean conditionPasses(Condition c) {
    Input input = null;
    for (Input i : data.inputs)
      if (i.id.equals(c.input)) {
        input = i;
        break;
      }
    if (input == null) return false;
    if (input.type.equals("trigger")) return fired.contains(input.id);
    Object v = inputs.get(input.id);
    Object want = c.value;
    switch (c.op) {
      case "==":
        if (input.type.equals("string")) return JsNum.str(v).equals(JsNum.str(want));
        return JsNum.strictEquals(v, want) || (v instanceof Double && want instanceof Double && Math.abs((Double) v - (Double) want) < 1e-9);
      case "!=":
        if (input.type.equals("string")) return !JsNum.str(v).equals(JsNum.str(want));
        return !JsNum.strictEquals(v, want);
      case ">": return JsNum.toNumber(v) > JsNum.toNumber(want);
      case "<": return JsNum.toNumber(v) < JsNum.toNumber(want);
      case ">=": return JsNum.toNumber(v) >= JsNum.toNumber(want);
      case "<=": return JsNum.toNumber(v) <= JsNum.toNumber(want);
      default: return false;
    }
  }

  private double progress(StateInstance s) {
    BlendPair pair = blendPair(s.data);
    AnimationData anim = pair != null ? (pair.t >= 0.5 ? pair.hi : pair.lo) : doc.animationById(s.data.animation);
    double d = anim != null ? anim.duration() : 0;
    return d > 0 ? s.time / d : 1;
  }

  private boolean canTake(Transition t, StateInstance s) {
    boolean any = t.from.equals(StateMachineData.ANY_STATE);
    boolean toSelf = s != null && t.to.equals(s.data.id);
    if (!any && toSelf && t.conditions.isEmpty()) return false;
    if (any && toSelf) return false;
    Double exitTime = t.exitTime != null ? t.exitTime : t.conditions.isEmpty() ? Double.valueOf(1) : null;
    if (exitTime != null && s != null && progress(s) < exitTime) return false;
    for (Condition c : t.conditions) if (!conditionPasses(c)) return false;
    return true;
  }

  private Transition evaluate(LayerInstance l) {
    if (l.exited) return null;
    StateInstance cur = l.current;
    List<Transition> candidates = new ArrayList<>();
    for (Transition t : l.data.transitions) if (t.from.equals(StateMachineData.ANY_STATE) || (cur != null && t.from.equals(cur.data.id))) candidates.add(t);
    candidates.sort((a, b) -> Boolean.compare(a.from.equals(StateMachineData.ANY_STATE), b.from.equals(StateMachineData.ANY_STATE)));
    for (Transition t : candidates) {
      if (!canTake(t, cur)) continue;
      State to = stateById(l, t.to);
      if (to == null) continue;
      enter(l, to, t.duration, t.curve);
      return t;
    }
    String next = cur != null ? cur.data.onComplete : null;
    if (cur != null && next != null && !next.isEmpty() && progress(cur) >= 1) {
      State to = stateById(l, next);
      if (to != null) enter(l, to, ON_COMPLETE_MIX);
    }
    return null;
  }

  private static State stateById(LayerInstance l, String id) {
    for (State s : l.data.states) if (s.id.equals(id)) return s;
    return null;
  }

  private void settle(LayerInstance l) {
    for (int hop = 0; hop < 4; hop++) {
      Transition t = evaluate(l);
      if (t == null) return;
      for (Condition c : t.conditions) fired.remove(c.input);
    }
  }

  // ---------------- Apply ----------------

  private static final class BlendPair {
    AnimationData lo, hi;
    double t;
  }

  private BlendPair blendPair(State d) {
    if (!d.type.equals("blend1d") || d.blend.isEmpty()) return null;
    Object raw = inputs.get(d.blendInput != null ? d.blendInput : "");
    double v = JsNum.toNumber(raw != null ? raw : (Object) 0.0);
    List<StateMachineData.BlendEntry> entries = new ArrayList<>(d.blend);
    entries.sort((a, b) -> {
      double x = a.value - b.value;
      return x < 0 ? -1 : x > 0 ? 1 : 0;
    });
    StateMachineData.BlendEntry lo = entries.get(0), hi = entries.get(0);
    double t = 0;
    if (v >= entries.get(entries.size() - 1).value) lo = hi = entries.get(entries.size() - 1);
    else
      for (int i = 0; i < entries.size() - 1; i++)
        if (v >= entries.get(i).value && v <= entries.get(i + 1).value) {
          lo = entries.get(i);
          hi = entries.get(i + 1);
          double span = hi.value - lo.value;
          t = (v - lo.value) / (span == 0 || Double.isNaN(span) ? 1 : span);
          break;
        }
    BlendPair p = new BlendPair();
    p.lo = doc.animationById(lo.animation);
    p.hi = doc.animationById(hi.animation);
    p.t = t;
    return p;
  }

  /** The animations a state is playing now (a blend state's current pair). */
  private List<AnimationData> stateAnimations(StateInstance s) {
    State d = s.data;
    List<AnimationData> out = new ArrayList<>();
    if (d.type.equals("animation")) {
      AnimationData anim = doc.animationById(d.animation);
      if (anim != null) out.add(anim);
    } else if (d.type.equals("blend1d")) {
      BlendPair pair = blendPair(d);
      if (pair != null) {
        if (pair.lo != null) out.add(pair.lo);
        if (pair.hi != null) out.add(pair.hi);
      }
    }
    return out;
  }

  /** A layer's cross-fade chain application (§9.1 step 8). */
  private void applyLayer(LayerInstance l) {
    List<Fade> fades = l.fades;
    if (fades.isEmpty()) return;
    // Fading to the exit: everything under it fades out to the pose underneath.
    boolean exiting = fades.get(0).state == null;
    double scale = exiting ? 1 - fadeWeight(fades.get(0), fades.size() > 1) : 1;
    List<Fade> chain = exiting ? fades.subList(1, fades.size()) : fades;
    int n = chain.size();
    List<MixLink> links = new ArrayList<>(n);
    for (int i = 0; i < n; i++) {
      Fade f = chain.get(i);
      links.add(new MixLink(f.state != null ? stateAnimations(f.state) : new ArrayList<>(), fadeWeight(f, i < n - 1)));
    }
    // Oldest first, each over the ones before it: what a newer state doesn't key eases to the pose underneath.
    for (int i = n - 1; i >= 0; i--) {
      StateInstance s = chain.get(i).state;
      if (s != null) applyState(s, scale, new MixChain(links.subList(0, i), links.get(i).weight));
    }
  }

  private static final String[] BONE_PROPS = {"x", "y", "rotation", "scaleX", "scaleY", "shearX", "shearY"};

  /**
   * An additive layer: its states pose the bones from the setup pose, and each bone's change from the setup pose
   * (x, y, rotation the short way, scale, shear) is added to the pose the layers before it made. Other keys
   * (colours, attachments, constraint values) take over as on any layer. Inherit modes aren't added: a bone keeps
   * the mode it had unless this layer switched it.
   */
  private void additive(Runnable apply) {
    List<Bone> bones = skeleton.bones;
    int n = bones.size();
    double[][] before = new double[n][7];
    Inherit[] inherits = new Inherit[n];
    for (int i = 0; i < n; i++) {
      Bone b = bones.get(i);
      for (int k = 0; k < 7; k++) before[i][k] = b.get(BONE_PROPS[k]);
      inherits[i] = b.inherit;
    }
    for (Bone b : bones) b.setToSetupPose();
    apply.run();
    for (int i = 0; i < n; i++) {
      Bone b = bones.get(i);
      for (int k = 0; k < 7; k++) {
        String p = BONE_PROPS[k];
        double delta = b.get(p) - b.data.get(p);
        if (k == 2) delta = MathUtil.wrapDeg(delta);
        b.set(p, before[i][k] + delta);
      }
      if (b.inherit == b.data.inherit) b.inherit = inherits[i];
    }
  }

  /** Pose a state at weight {@code alpha}, as a member of its layer's cross-fade chain (see {@link MixChain}). */
  private void applyState(StateInstance s, double alpha, MixChain chain) {
    State d = s.data;
    if (d.type.equals("animation")) {
      AnimationData anim = doc.animationById(d.animation);
      if (anim != null) Animations.apply(skeleton, anim, Animations.localTime(anim, s.time, d.loop), alpha, chain);
    } else if (d.type.equals("blend1d")) {
      BlendPair pair = blendPair(d);
      if (pair == null) return;
      if (pair.lo != null) Animations.apply(skeleton, pair.lo, Animations.localTime(pair.lo, s.time, d.loop), alpha, chain);
      if (pair.hi != null && pair.hi != pair.lo && pair.t > 0)
        Animations.apply(skeleton, pair.hi, Animations.localTime(pair.hi, s.time, d.loop), alpha * pair.t, chain);
    }
  }

  private void collectEvents(StateInstance s) {
    State d = s.data;
    AnimationData anim = null;
    if (d.type.equals("animation")) anim = doc.animationById(d.animation);
    else if (d.type.equals("blend1d")) {
      BlendPair pair = blendPair(d);
      anim = pair != null ? (pair.t >= 0.5 ? pair.hi : pair.lo) : null;
    }
    if (anim == null) return;
    AudioDirector.playAudioKeys(audio, anim, s.prevTime, s.time, d.loop, s.uid);
    for (FiredEvent ev : Animations.eventsBetween(doc, anim, s.prevTime, s.time, d.loop)) {
      if (ev.audio != null) {
        AudioDirector.PlayOptions o = new AudioDirector.PlayOptions();
        o.volume = ev.volume;
        o.owner = s.uid;
        o.source = "event:" + ev.name;
        audio.play(ev.audio, o);
      }
      pendingEvents.add(ev);
    }
  }

  /** Step the machine by dt seconds and pose the skeleton (spec §9.1). */
  public void advance(double dt) {
    if (!started) start();
    elapsed += dt;
    audio.update(dt);
    processPointer();
    for (ScriptHandle s : new ArrayList<>(scripts)) safeCall(s, "onUpdate", dt);
    for (LayerInstance l : layers) if (l.current != null) for (ScriptHandle h : new ArrayList<>(l.current.scripts)) safeCall(h, "onUpdate", dt);

    for (LayerInstance l : layers) settle(l);
    fired.clear();

    for (LayerInstance l : layers) {
      for (Fade f : l.fades) {
        StateInstance s = f.state;
        if (s == null) continue;
        s.prevTime = s.time > 0 ? s.time : Math.min(s.prevTime, s.time);
        s.time += dt * s.data.speed;
      }
      if (l.current != null && dt > 0) collectEvents(l.current);
      // A finished fade lets go of everything under it.
      for (int i = 0; i < l.fades.size() - 1; i++) {
        Fade f = l.fades.get(i);
        f.mixTime += dt;
        if (f.mixTime >= f.mixDuration) {
          l.fades.subList(i + 1, l.fades.size()).clear();
          break;
        }
      }
    }

    pose(dt);

    List<FiredEvent> evs = pendingEvents;
    pendingEvents = new ArrayList<>();
    for (FiredEvent e : evs) {
      for (EventListener l : listeners) l.event(e);
      Map<String, Object> em = e.toMap();
      for (ScriptHandle h : new ArrayList<>(scripts)) safeCall(h, "onEvent", em);
      for (LayerInstance l : layers) if (l.current != null) for (ScriptHandle h : new ArrayList<>(l.current.scripts)) safeCall(h, "onEvent", em);
    }
  }

  /** Pose the skeleton from the layers' states, overrides and bindings, passing {@code dt} to physics and particles. */
  private void pose(double dt) {
    Skeleton sk = skeleton;
    sk.setToSetupPose();
    for (LayerInstance l : layers) {
      if ("add".equals(l.data.blend)) additive(() -> applyLayer(l));
      else applyLayer(l);
    }
    for (Map.Entry<String, Map<String, Double>> e : boneOverrides.entrySet()) {
      Bone b = sk.boneById(e.getKey());
      if (b != null) for (Map.Entry<String, Double> p : e.getValue().entrySet()) b.set(p.getKey(), p.getValue());
    }
    for (Map.Entry<String, Map<String, Object>> e : slotOverrides.entrySet()) {
      Slot s = sk.slotById(e.getKey());
      if (s == null) continue;
      Map<String, Object> o = e.getValue();
      Object color = o.get("color");
      if (JsNum.truthy(color)) s.color = MathUtil.parseHex(JsNum.str(color));
      if (o.containsKey("attachment")) {
        Object a = o.get("attachment");
        // A hard switch: it ends any keyed attachment fade on the slot.
        s.attachmentName = a == null ? null : JsNum.str(a);
        s.fadeFrom = null;
        s.fadeProgress = 1;
      }
    }
    for (Map.Entry<String, Object> e : inputs.entrySet()) if (e.getValue() instanceof Double) sk.inputValues.put(e.getKey(), (Double) e.getValue());
    for (Map.Entry<String, Boolean> e : emitterOverrides.entrySet()) {
      ParticleEmitter.Values cur = sk.particleValues.get(e.getKey());
      ParticleEmitter.Values v = cur != null ? cur.copy() : new ParticleEmitter.Values();
      v.emitting = e.getValue();
      sk.particleValues.put(e.getKey(), v);
    }
    applyBindings();
    sk.update(dt);
    sk.updateWorldTransform();
  }

  /** Drive bound properties from their inputs (after animations and script overrides). */
  public void applyBindings() {
    Skeleton sk = skeleton;
    for (Binding b : data.bindings) {
      Object raw = inputs.get(b.input);
      if (raw == null) continue;
      double n = JsNum.toNumber(raw);
      if (!Double.isFinite(n)) continue;
      double t = Template.bindingT(n, b.inMin, b.inMax);
      if (b.target.equals("bone")) {
        Bone bone = sk.boneById(b.object);
        if (bone != null) bone.set(b.property, lerpNum(b, t));
      } else if (b.target.equals("slot")) {
        Slot slot = sk.slotById(b.object);
        if (slot == null) continue;
        if (b.property.equals("alpha")) slot.color = new double[] {slot.color[0], slot.color[1], slot.color[2], lerpNum(b, t)};
        else if (b.property.equals("color")) {
          double[] lo = MathUtil.parseHex(JsNum.str(b.outMin)), hi = MathUtil.parseHex(JsNum.str(b.outMax));
          double[] c = new double[4];
          for (int k = 0; k < 4; k++) c[k] = lo[k] + (hi[k] - lo[k]) * t;
          slot.color = c;
        }
      } else {
        Skeleton.ConstraintValues v = sk.constraintValues.get(b.object);
        if (v != null) v.put(b.property, lerpNum(b, t));
      }
    }
  }

  private static double lerpNum(Binding b, double t) {
    double lo = JsNum.toNumber(b.outMin), hi = JsNum.toNumber(b.outMax);
    return lo + (hi - lo) * t;
  }

  /** Clear persistent script overrides. */
  public void clearOverrides() {
    boneOverrides.clear();
    slotOverrides.clear();
  }

  // ---------------- Playback state (spec §13) ----------------

  /** A snapshot of the machine: inputs, each layer's states and fades, pointer and overrides (see {@link PlaybackState}). */
  public Map<String, Object> saveState() {
    Map<String, Object> ins = new LinkedHashMap<>();
    for (Map.Entry<String, Object> e : inputs.entrySet()) if (e.getValue() != null) ins.put(e.getKey(), e.getValue());
    List<Object> ls = new ArrayList<>();
    for (LayerInstance l : layers) {
      List<Object> fades = new ArrayList<>();
      for (Fade f : l.fades) {
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("state", f.state != null ? f.state.data.id : null);
        o.put("time", f.state != null ? f.state.time : 0.0);
        o.put("prevTime", f.state != null ? f.state.prevTime : 0.0);
        o.put("mixTime", f.mixTime);
        o.put("mixDuration", f.mixDuration);
        o.put("curve", PlaybackState.curveJson(f.curve));
        fades.add(o);
      }
      Map<String, Object> o = new LinkedHashMap<>();
      o.put("id", l.data.id);
      o.put("exited", l.exited);
      o.put("fades", fades);
      ls.add(o);
    }
    Map<String, Object> ptr = new LinkedHashMap<>();
    ptr.put("x", pointerX);
    ptr.put("y", pointerY);
    ptr.put("down", pointerDown);
    Map<String, Object> bones = new LinkedHashMap<>();
    for (Map.Entry<String, Map<String, Double>> e : boneOverrides.entrySet()) bones.put(e.getKey(), new LinkedHashMap<String, Object>(e.getValue()));
    Map<String, Object> slots = new LinkedHashMap<>();
    for (Map.Entry<String, Map<String, Object>> e : slotOverrides.entrySet()) slots.put(e.getKey(), new LinkedHashMap<String, Object>(e.getValue()));
    Map<String, Object> o = new LinkedHashMap<>();
    o.put("id", data.id);
    o.put("started", started);
    o.put("elapsed", elapsed);
    o.put("inputs", ins);
    o.put("fired", new ArrayList<Object>(fired));
    o.put("layers", ls);
    o.put("pointer", ptr);
    o.put("hovered", new ArrayList<Object>(hovered));
    o.put("pressed", new ArrayList<Object>(pressed));
    o.put("boneOverrides", bones);
    o.put("slotOverrides", slots);
    o.put("emitterOverrides", new LinkedHashMap<String, Object>(emitterOverrides));
    return o;
  }

  /**
   * Put back a snapshot from {@link #saveState()} (of this state machine; another id throws) and pose the skeleton from
   * it. Scripts start again ({@code onStart} runs; their own variables are not saved); no sounds are started and no
   * state changes are reported.
   */
  public void restoreState(Map<String, Object> st) {
    String id = PlaybackState.str(st, "id");
    if (!data.id.equals(id)) throw new IllegalArgumentException("Playback state is for state machine \"" + id + "\", not \"" + data.id + "\"");
    for (LayerInstance l : layers) if (l.current != null) for (ScriptHandle h : l.current.scripts) disposeQuietly(h);
    started = PlaybackState.bool(st, "started");
    elapsed = PlaybackState.num(st, "elapsed", 0);
    Map<String, Object> ins = PlaybackState.map(st.get("inputs"));
    for (Input i : data.inputs) {
      if (!ins.containsKey(i.id)) continue;
      Object v = ins.get(i.id);
      inputs.put(i.id, v);
      // An input that owns a bus's mute keeps the bus in step.
      if (i.type.equals("bool") && i.ownsMute) audio.setMute(i.mutes, Boolean.TRUE.equals(v));
    }
    fired.clear();
    for (Object f : PlaybackState.list(st.get("fired"))) if (f instanceof String) fired.add((String) f);
    for (Object x : PlaybackState.list(st.get("layers"))) {
      Map<String, Object> ls = PlaybackState.map(x);
      String lid = PlaybackState.str(ls, "id");
      LayerInstance l = null;
      for (LayerInstance y : layers)
        if (y.data.id.equals(lid)) {
          l = y;
          break;
        }
      if (l == null) continue;
      l.exited = PlaybackState.bool(ls, "exited");
      List<Fade> fades = new ArrayList<>();
      for (Object y : PlaybackState.list(ls.get("fades"))) {
        Map<String, Object> f = PlaybackState.map(y);
        Object sid = f.get("state");
        StateInstance inst = null;
        if (sid != null) {
          State sd = sid instanceof String ? stateById(l, (String) sid) : null;
          if (sd == null) continue;
          inst = new StateInstance(sd);
          inst.time = PlaybackState.num(f, "time", 0);
          inst.prevTime = PlaybackState.num(f, "prevTime", 0);
        }
        Fade fade = new Fade(inst, PlaybackState.num(f, "mixDuration", 0), PlaybackState.curveFrom(f.get("curve")));
        fade.mixTime = PlaybackState.num(f, "mixTime", 0);
        fades.add(fade);
      }
      l.fades = fades;
      l.current = l.exited || fades.isEmpty() ? null : fades.get(0).state;
    }
    Map<String, Object> ptr = PlaybackState.map(st.get("pointer"));
    pointerX = PlaybackState.num(ptr, "x", 0);
    pointerY = PlaybackState.num(ptr, "y", 0);
    pointerDown = PlaybackState.bool(ptr, "down");
    hovered.clear();
    for (Object h : PlaybackState.list(st.get("hovered"))) if (h instanceof String) hovered.add((String) h);
    pressed.clear();
    for (Object h : PlaybackState.list(st.get("pressed"))) if (h instanceof String) pressed.add((String) h);
    boneOverrides.clear();
    for (Map.Entry<String, Object> e : PlaybackState.map(st.get("boneOverrides")).entrySet()) {
      Map<String, Double> o = new LinkedHashMap<>();
      for (Map.Entry<String, Object> p : PlaybackState.map(e.getValue()).entrySet())
        if (p.getValue() instanceof Number) o.put(p.getKey(), ((Number) p.getValue()).doubleValue());
      boneOverrides.put(e.getKey(), o);
    }
    slotOverrides.clear();
    for (Map.Entry<String, Object> e : PlaybackState.map(st.get("slotOverrides")).entrySet())
      slotOverrides.put(e.getKey(), new LinkedHashMap<>(PlaybackState.map(e.getValue())));
    emitterOverrides.clear();
    for (Map.Entry<String, Object> e : PlaybackState.map(st.get("emitterOverrides")).entrySet())
      emitterOverrides.put(e.getKey(), Boolean.TRUE.equals(e.getValue()));
    pending = new ArrayList<>();
    pendingEvents = new ArrayList<>();
    if (started) {
      // Scripts start over: the machine's own, then the current states' (as on entering them).
      if (scripts.isEmpty())
        for (String sid : data.scripts) {
          ScriptHandle h = scriptFor(sid);
          if (h != null) {
            scripts.add(h);
            safeCall(h, "onStart");
          }
        }
      for (LayerInstance l : layers) if (l.current != null) startStateScripts(l.current);
    }
    pose(0);
  }

  /** Stop every sound and release scripts. */
  public void dispose() {
    audio.stopAll(0);
    for (ScriptHandle h : handles.values()) disposeQuietly(h);
    for (LayerInstance l : layers) if (l.current != null) for (ScriptHandle h : l.current.scripts) disposeQuietly(h);
    handles.clear();
  }
}

using System;
using System.Collections.Generic;
using OpenBone.Json;

namespace OpenBone
{
    /// <summary>
    /// Playback state (runtime/playback-state.ts, docs/runtime-spec.md §13): a plain JSON snapshot of everything that
    /// moves while an instance plays (the animation tracks or the state machine, physics, particles, skin and placement),
    /// the same in every runtime. <see cref="OpenBoneInstance.SaveState"/> makes one, <see cref="OpenBoneInstance.RestoreState(JsonValue)"/>
    /// puts it back into an instance of the same document (in any runtime), and advancing from there gives the same frames.
    /// Not in it: the document, sounds (the host keeps whatever it plays; restore starts none) and scripts' own variables
    /// (scripts start again).
    /// </summary>
    public static class PlaybackState
    {
        public const string Format = "openbone-playback";
        public const int Version = 1;

        /// <summary>Throw a clear error for something that isn't a version 1 snapshot.</summary>
        public static void Check(JsonValue s)
        {
            var f = s?.Get("format");
            var sk = s?.Get("skeleton");
            if (f == null || !f.IsString || f.AsString != Format || sk == null || !sk.Truthy)
                throw new FormatException("Not an OpenBone playback state");
            var v = s.Get("version");
            if (v == null || !v.IsNumber || v.AsNumber != Version)
            {
                string shown = v == null ? "undefined" : v.IsNumber ? Js.NumberToString(v.AsNumber) : v.IsString ? v.AsString : v.ToString();
                throw new FormatException($"Playback state version {shown} needs a newer runtime (this one reads version 1)");
            }
        }

        /// <summary>Parse a snapshot's JSON text (any JSON error becomes "Not an OpenBone playback state").</summary>
        public static JsonValue Parse(string json)
        {
            try
            {
                return JsonReader.Parse(json ?? "");
            }
            catch (JsonException e)
            {
                throw new FormatException("Not an OpenBone playback state (invalid JSON: " + e.Message + ")", e);
            }
        }

        // ---------------- JSON helpers ----------------

        internal static JsonValue Num(double v) => JsonValue.Number(v);

        internal static JsonValue Str(string s) => s == null ? JsonValue.Null : JsonValue.String(s);

        internal static JsonValue CurveJson(Curve c)
        {
            if (c == null || c.Kind == CurveKind.Linear) return JsonValue.String("linear");
            if (c.Kind == CurveKind.Stepped) return JsonValue.String("stepped");
            var a = JsonValue.NewArray();
            a.Add(Num(c.X1));
            a.Add(Num(c.Y1));
            a.Add(Num(c.X2));
            a.Add(Num(c.Y2));
            return a;
        }

        internal static Curve CurveFrom(JsonValue j)
        {
            if (j == null) return Curve.Linear;
            if (j.IsString) return j.AsString == "stepped" ? Curve.Stepped : Curve.Linear;
            if (j.IsArray && j.Count >= 4)
            {
                double N(int i) => j[i].IsNumber ? j[i].AsNumber : 0;
                return new Curve { Kind = CurveKind.Bezier, X1 = N(0), Y1 = N(1), X2 = N(2), Y2 = N(3) };
            }
            return Curve.Linear;
        }

        internal static double NumAt(JsonValue arr, int i, double def = 0) =>
            arr != null && arr.IsArray && i < arr.Count && arr[i].IsNumber ? arr[i].AsNumber : def;

        internal static JsonValue Obj(JsonValue o, string key)
        {
            var v = o?.Get(key);
            return v != null && v.IsObject ? v : null;
        }

        internal static JsonValue NumArray(params double[] vs)
        {
            var a = JsonValue.NewArray();
            foreach (var v in vs) a.Add(Num(v));
            return a;
        }
    }

    public sealed partial class Skeleton
    {
        /// <summary>A snapshot of what moves in this skeleton (placement, skin, physics, particles, texts); see <see cref="PlaybackState"/>.</summary>
        public JsonValue SaveState()
        {
            var physics = JsonValue.NewObject();
            foreach (var kv in _physics)
            {
                var st = kv.Value;
                var o = JsonValue.NewObject();
                o.Set("origin", PlaybackState.NumArray(st.Origin.X, st.Origin.Y, st.Origin.Vx, st.Origin.Vy, st.Origin.Px, st.Origin.Py));
                o.Set("tip", PlaybackState.NumArray(st.Tip.X, st.Tip.Y, st.Tip.Vx, st.Tip.Vy, st.Tip.Px, st.Tip.Py));
                o.Set("lastO", PlaybackState.NumArray(st.LastOx, st.LastOy));
                o.Set("lastT", PlaybackState.NumArray(st.LastTx, st.LastTy));
                o.Set("time", PlaybackState.Num(st.Time));
                o.Set("steps", PlaybackState.Num(st.Steps));
                physics.Set(kv.Key, o);
            }
            var emitters = JsonValue.NewObject();
            foreach (var kv in _emitters)
            {
                var slot = SlotById(kv.Key);
                var name = slot != null ? AttachmentNameOf(slot, kv.Value.Data) : null;
                if (name != null) emitters.Set(kv.Key, kv.Value.SaveState(name));
            }
            var texts = JsonValue.NewObject();
            foreach (var kv in TextOverrides) texts.Set(kv.Key, JsonValue.String(kv.Value));
            var bursts = JsonValue.NewObject();
            foreach (var kv in _pendingBursts) bursts.Set(kv.Key, PlaybackState.Num(kv.Value));
            var particles = JsonValue.NewObject();
            particles.Set("steps", PlaybackState.Num(_particleSteps));
            particles.Set("frac", PlaybackState.Num(_particleFrac));
            particles.Set("emitters", emitters);
            particles.Set("bursts", bursts);

            var r = JsonValue.NewObject();
            r.Set("x", PlaybackState.Num(X));
            r.Set("y", PlaybackState.Num(Y));
            r.Set("scaleX", PlaybackState.Num(ScaleX));
            r.Set("scaleY", PlaybackState.Num(ScaleY));
            r.Set("skin", PlaybackState.Str(Skin?.Id));
            r.Set("keyedSkin", JsonValue.Bool(_keyedSkin));
            r.Set("skinBeforeKeys", PlaybackState.Str(_skinBeforeKeys?.Id));
            r.Set("clock", PlaybackState.Num(Clock));
            r.Set("pendingDt", PlaybackState.Num(_pendingDt));
            r.Set("particlePending", PlaybackState.Num(_particlePending));
            r.Set("texts", texts);
            r.Set("physics", physics);
            r.Set("particles", particles);
            var nestedList = Doc.Skeleton.Nested;
            if (nestedList.Count > 0)
            {
                // §7.6: each nested skeleton's clock and the animation it plays (the override, else its data's).
                var nested = JsonValue.NewArray();
                for (int i = 0; i < nestedList.Count; i++)
                {
                    var o = JsonValue.NewObject();
                    o.Set("time", PlaybackState.Num(NestedClock(i)));
                    o.Set("animation", PlaybackState.Str(NestedAnimationId(i)));
                    nested.Add(o);
                }
                r.Set("nested", nested);
            }
            return r;
        }

        /// <summary>Put back a snapshot from <see cref="SaveState"/> (of a skeleton of the same document). Pose it again before drawing.</summary>
        public void RestoreState(JsonValue st)
        {
            if (st == null || !st.IsObject) throw new FormatException("Not an OpenBone skeleton state");
            SkinData SkinOf(string id)
            {
                return id == null ? null : Doc.FindSkin(id);
            }
            X = st.Num("x");
            Y = st.Num("y");
            ScaleX = st.Num("scaleX", 1);
            ScaleY = st.Num("scaleY", 1);
            Skin = SkinOf(st.Str("skin"));
            _keyedSkin = st.Bool("keyedSkin");
            _skinBeforeKeys = SkinOf(st.Str("skinBeforeKeys"));
            UpdateActive();
            Clock = st.Num("clock");
            _pendingDt = st.Num("pendingDt");
            _particlePending = st.Num("particlePending");
            _nestedClocks.Clear();
            _nestedAnimations.Clear();
            _nestedAnimationSet.Clear();
            var nested = st.Get("nested");
            if (nested != null && nested.IsArray)
                for (int i = 0; i < nested.Count; i++)
                {
                    var n = nested[i];
                    if (n == null || !n.IsObject) continue;
                    SetNestedClock(i, n.Num("time"));
                    // An override only where the saved animation differs from the data's.
                    string anim = n.Str("animation");
                    string data = i < Doc.Skeleton.Nested.Count ? Doc.Skeleton.Nested[i].Animation : null;
                    if (i >= Doc.Skeleton.Nested.Count || anim != data) SetNestedOverride(i, anim);
                }

            TextOverrides.Clear();
            var texts = PlaybackState.Obj(st, "texts");
            if (texts != null)
                foreach (var k in texts.Keys)
                    if (texts.Get(k).IsString) TextOverrides[k] = texts.Get(k).AsString;

            PhysicsParticle P(JsonValue q) => new PhysicsParticle
            {
                X = PlaybackState.NumAt(q, 0), Y = PlaybackState.NumAt(q, 1), Vx = PlaybackState.NumAt(q, 2),
                Vy = PlaybackState.NumAt(q, 3), Px = PlaybackState.NumAt(q, 4), Py = PlaybackState.NumAt(q, 5),
            };
            _physics.Clear();
            var physics = PlaybackState.Obj(st, "physics");
            if (physics != null)
                foreach (var id in physics.Keys)
                {
                    var v = physics.Get(id);
                    var lo = v.Get("lastO");
                    var lt = v.Get("lastT");
                    _physics[id] = new PhysicsState
                    {
                        Origin = P(v.Get("origin")),
                        Tip = P(v.Get("tip")),
                        LastOx = PlaybackState.NumAt(lo, 0), LastOy = PlaybackState.NumAt(lo, 1),
                        LastTx = PlaybackState.NumAt(lt, 0), LastTy = PlaybackState.NumAt(lt, 1),
                        Time = v.Num("time"),
                        Steps = v.Num("steps"),
                    };
                }

            var parts = PlaybackState.Obj(st, "particles");
            _particleSteps = (int)(parts?.Num("steps") ?? 0);
            _particleFrac = parts?.Num("frac") ?? 0;
            _pendingBursts.Clear();
            var bursts = PlaybackState.Obj(parts, "bursts");
            if (bursts != null) foreach (var id in bursts.Keys) _pendingBursts[id] = bursts.Num(id);
            _emitters.Clear();
            var ems = PlaybackState.Obj(parts, "emitters");
            if (ems != null)
                foreach (var id in ems.Keys)
                {
                    var es = ems.Get(id);
                    var slot = SlotById(id);
                    var name = es.Str("attachment");
                    if (slot == null || name == null || !(GetAttachment(slot, name) is ParticlesAttachment pa)) continue;
                    var em = new ParticleEmitter(pa, Rng.HashString(slot.Data.Name ?? ""));
                    em.RestoreState(es);
                    _emitters[id] = em;
                }
        }

        /// <summary>The name a slot shows an attachment under (its current skin first, then the default skin, then any skin), or null.</summary>
        string AttachmentNameOf(Slot slot, Attachment att)
        {
            string In(SkinData skin)
            {
                if (skin == null || !skin.Attachments.TryGetValue(slot.Data.Id, out var m)) return null;
                foreach (var k in m.Keys) if (ReferenceEquals(m.Get(k), att)) return k;
                return null;
            }
            var n = In(Skin) ?? In(Doc.DefaultSkin);
            if (n != null) return n;
            foreach (var k in Doc.Skeleton.Skins)
                if ((n = In(k)) != null) return n;
            return null;
        }
    }

    public sealed partial class AnimationState
    {
        static JsonValue SaveEntry(TrackEntry e)
        {
            var o = JsonValue.NewObject();
            o.Set("animation", PlaybackState.Str(e.Animation.Id));
            o.Set("loop", JsonValue.Bool(e.Loop));
            o.Set("time", PlaybackState.Num(e.Time));
            o.Set("prevTime", PlaybackState.Num(e.PrevTime));
            o.Set("speed", PlaybackState.Num(e.Speed));
            o.Set("alpha", PlaybackState.Num(e.Alpha));
            o.Set("mixTime", PlaybackState.Num(e.MixTime));
            o.Set("mixDuration", PlaybackState.Num(e.MixDuration));
            o.Set("mixCurve", PlaybackState.CurveJson(e.MixCurve));
            o.Set("completedLoops", PlaybackState.Num(e.CompletedLoops));
            if (e.Additive) o.Set("additive", JsonValue.Bool(true));
            o.Set("mixingFrom", e.MixingFrom != null ? SaveEntry(e.MixingFrom) : JsonValue.Null);
            return o;
        }

        TrackEntry RestoreEntry(JsonValue s)
        {
            var e = new TrackEntry(Resolve(s.Str("animation")), s.Bool("loop"))
            {
                Time = s.Num("time"),
                PrevTime = s.Num("prevTime"),
                Speed = s.Num("speed", 1),
                Alpha = s.Num("alpha", 1),
                MixTime = s.Num("mixTime"),
                MixDuration = s.Num("mixDuration"),
                MixCurve = PlaybackState.CurveFrom(s.Get("mixCurve")),
                CompletedLoops = s.Num("completedLoops"),
                Additive = s.Bool("additive"),
            };
            var from = PlaybackState.Obj(s, "mixingFrom");
            if (from != null) e.MixingFrom = RestoreEntry(from);
            return e;
        }

        /// <summary>A snapshot of the tracks, their fades and the queue (see <see cref="PlaybackState"/>).</summary>
        public JsonValue SaveState()
        {
            var tracks = JsonValue.NewArray();
            foreach (var e in Tracks) tracks.Add(e != null ? SaveEntry(e) : JsonValue.Null);
            var queue = JsonValue.NewArray();
            foreach (var q in _queue)
            {
                var o = JsonValue.NewObject();
                o.Set("track", PlaybackState.Num(q.Track));
                o.Set("entry", SaveEntry(q.Entry));
                o.Set("delay", PlaybackState.Num(q.Delay));
                o.Set("mix", PlaybackState.Num(q.Mix));
                queue.Add(o);
            }
            var r = JsonValue.NewObject();
            r.Set("defaultMix", PlaybackState.Num(DefaultMix));
            r.Set("defaultMixCurve", PlaybackState.CurveJson(DefaultMixCurve));
            r.Set("tracks", tracks);
            r.Set("queue", queue);
            return r;
        }

        /// <summary>Put back a snapshot from <see cref="SaveState"/>. Sounds already playing are left to the host; none are started, and no Start events fire.</summary>
        public void RestoreState(JsonValue st)
        {
            if (st == null || !st.IsObject) throw new FormatException("Not an OpenBone animation state");
            var tracks = new List<TrackEntry>();
            foreach (var t in st.Arr("tracks")) tracks.Add(t.IsObject ? RestoreEntry(t) : null);
            var queue = new List<Queued>();
            foreach (var q in st.Arr("queue"))
            {
                var entry = PlaybackState.Obj(q, "entry");
                if (entry == null) continue;
                queue.Add(new Queued { Track = (int)q.Num("track"), Entry = RestoreEntry(entry), Delay = q.Num("delay"), Mix = q.Num("mix") });
            }
            DefaultMix = st.Num("defaultMix", 0.2);
            DefaultMixCurve = PlaybackState.CurveFrom(st.Get("defaultMixCurve"));
            Tracks.Clear();
            Tracks.AddRange(tracks);
            _queue.Clear();
            _queue.AddRange(queue);
        }
    }

    public sealed partial class StateMachineInstance
    {
        static JsonValue InputJson(object v)
        {
            switch (v)
            {
                case bool b: return JsonValue.Bool(b);
                case double d: return PlaybackState.Num(d);
                case string s: return JsonValue.String(s);
                default: return JsonValue.Null;
            }
        }

        static JsonValue IdArray(IEnumerable<string> ids)
        {
            var a = JsonValue.NewArray();
            foreach (var id in ids) a.Add(JsonValue.String(id));
            return a;
        }

        /// <summary>A snapshot of the machine: inputs, each layer's states and fades, pointer and overrides (see <see cref="PlaybackState"/>).</summary>
        public JsonValue SaveState()
        {
            var inputs = JsonValue.NewObject();
            foreach (var id in _inputOrder) inputs.Set(id, InputJson(Inputs[id]));
            var layers = JsonValue.NewArray();
            foreach (var l in _layers)
            {
                var fades = JsonValue.NewArray();
                foreach (var f in l.Fades)
                {
                    var o = JsonValue.NewObject();
                    o.Set("state", PlaybackState.Str(f.State?.Data.Id));
                    o.Set("time", PlaybackState.Num(f.State?.Time ?? 0));
                    o.Set("prevTime", PlaybackState.Num(f.State?.PrevTime ?? 0));
                    o.Set("mixTime", PlaybackState.Num(f.MixTime));
                    o.Set("mixDuration", PlaybackState.Num(f.MixDuration));
                    o.Set("curve", PlaybackState.CurveJson(f.Curve));
                    fades.Add(o);
                }
                var lo = JsonValue.NewObject();
                lo.Set("id", PlaybackState.Str(l.Data.Id));
                lo.Set("exited", JsonValue.Bool(l.Exited));
                lo.Set("fades", fades);
                layers.Add(lo);
            }
            var pointer = JsonValue.NewObject();
            pointer.Set("x", PlaybackState.Num(_px));
            pointer.Set("y", PlaybackState.Num(_py));
            pointer.Set("down", JsonValue.Bool(_pdown));
            var bones = JsonValue.NewObject();
            foreach (var kv in _boneOverrides)
            {
                var o = JsonValue.NewObject();
                foreach (var p in kv.Value) o.Set(p.Key, PlaybackState.Num(p.Value));
                bones.Set(kv.Key, o);
            }
            var slots = JsonValue.NewObject();
            foreach (var kv in _slotOverrides)
            {
                var o = JsonValue.NewObject();
                if (kv.Value.Color != null) o.Set("color", JsonValue.String(kv.Value.Color));
                if (kv.Value.HasAttachment) o.Set("attachment", PlaybackState.Str(kv.Value.Attachment));
                slots.Set(kv.Key, o);
            }
            var emitters = JsonValue.NewObject();
            foreach (var kv in _emitterOverrides) emitters.Set(kv.Key, JsonValue.Bool(kv.Value));

            var r = JsonValue.NewObject();
            r.Set("id", PlaybackState.Str(Data.Id));
            r.Set("started", JsonValue.Bool(_started));
            r.Set("elapsed", PlaybackState.Num(_elapsed));
            r.Set("inputs", inputs);
            r.Set("fired", IdArray(_fired));
            r.Set("layers", layers);
            r.Set("pointer", pointer);
            r.Set("hovered", IdArray(_hovered));
            r.Set("pressed", IdArray(_pressed));
            r.Set("boneOverrides", bones);
            r.Set("slotOverrides", slots);
            r.Set("emitterOverrides", emitters);
            return r;
        }

        /// <summary>
        /// Put back a snapshot from <see cref="SaveState"/> (of this state machine) and pose the skeleton from it. Scripts
        /// start again (<c>onStart</c> runs; their own variables are not saved); no sounds are started and no state
        /// changes are reported. A bool input that owns a bus's mute sets that mute.
        /// </summary>
        public void RestoreState(JsonValue st)
        {
            if (st == null || !st.IsObject) throw new FormatException("Not an OpenBone state machine state");
            string id = st.Str("id");
            if (id != Data.Id) throw new InvalidOperationException($"Playback state is for state machine \"{id ?? "undefined"}\", not \"{Data.Id}\"");
            foreach (var l in _layers)
                if (l.Current != null)
                {
                    foreach (var h in l.Current.Scripts) DisposeQuietly(h);
                    l.Current.Scripts.Clear();
                }
            _started = st.Bool("started");
            _elapsed = st.Num("elapsed");
            var inputs = PlaybackState.Obj(st, "inputs");
            foreach (var i in Data.Inputs)
            {
                var v = inputs?.Get(i.Id ?? "");
                if (v == null) continue;
                object val = v.IsBool ? v.AsBool : v.IsNumber ? v.AsNumber : v.IsString ? v.AsString : (object)null;
                SetRaw(i.Id ?? "", val);
                // An input that owns a bus's mute keeps the bus in step.
                if (i.Type == "bool" && i.OwnsMute) Audio.SetMute(i.Mutes, v.IsBool && v.AsBool);
            }
            _fired.Clear();
            foreach (var f in st.Arr("fired")) if (f.IsString) _fired.Add(f.AsString);
            foreach (var ls in st.Arr("layers"))
            {
                string lid = ls.Str("id");
                var l = lid == null ? null : _layers.Find(x => x.Data.Id == lid);
                if (l == null) continue;
                l.Exited = ls.Bool("exited");
                var fades = new List<Fade>();
                foreach (var f in ls.Arr("fades"))
                {
                    var sid = f.Get("state");
                    StateInstance inst = null;
                    if (sid != null && !sid.IsNull)
                    {
                        StateData data = null;
                        if (sid.IsString) foreach (var x in l.Data.States) if (x.Id == sid.AsString) { data = x; break; }
                        if (data == null) continue;
                        inst = new StateInstance(data) { Time = f.Num("time"), PrevTime = f.Num("prevTime") };
                    }
                    fades.Add(new Fade { State = inst, MixTime = f.Num("mixTime"), MixDuration = f.Num("mixDuration"), Curve = PlaybackState.CurveFrom(f.Get("curve")) });
                }
                l.Fades = fades;
                l.Current = l.Exited || fades.Count == 0 ? null : fades[0].State;
            }
            var ptr = PlaybackState.Obj(st, "pointer");
            _px = ptr?.Num("x") ?? 0;
            _py = ptr?.Num("y") ?? 0;
            _pdown = ptr?.Bool("down") ?? false;
            _hovered.Clear();
            foreach (var x in st.Arr("hovered")) if (x.IsString) _hovered.Add(x.AsString);
            _pressed.Clear();
            foreach (var x in st.Arr("pressed")) if (x.IsString) _pressed.Add(x.AsString);
            _boneOverrides.Clear();
            var bones = PlaybackState.Obj(st, "boneOverrides");
            if (bones != null)
                foreach (var k in bones.Keys)
                {
                    var o = new Dictionary<string, double>();
                    var bv = bones.Get(k);
                    if (bv.IsObject)
                        foreach (var p in bv.Keys)
                            if (bv.Get(p).IsNumber) o[p] = bv.Get(p).AsNumber;
                    _boneOverrides.Add(new KeyValuePair<string, Dictionary<string, double>>(k, o));
                }
            _slotOverrides.Clear();
            var slots = PlaybackState.Obj(st, "slotOverrides");
            if (slots != null)
                foreach (var k in slots.Keys)
                {
                    var sv = slots.Get(k);
                    var o = new SlotOverride { Color = sv.Str("color") };
                    if (sv.Has("attachment"))
                    {
                        o.HasAttachment = true;
                        o.Attachment = sv.Str("attachment");
                    }
                    _slotOverrides.Add(new KeyValuePair<string, SlotOverride>(k, o));
                }
            _emitterOverrides.Clear();
            var ems = PlaybackState.Obj(st, "emitterOverrides");
            if (ems != null) foreach (var k in ems.Keys) _emitterOverrides.Add(new KeyValuePair<string, bool>(k, ems.Get(k).IsBool && ems.Get(k).AsBool));
            _pending = new List<PointerEvent>();
            _pendingEvents = new List<FiredEvent>();
            if (_started)
            {
                // Scripts start over: the machine's own, then the current states' (as on entering them).
                if (_scripts.Count == 0)
                    foreach (var sid in Data.Scripts)
                    {
                        var h = ScriptFor(sid);
                        if (h != null)
                        {
                            _scripts.Add(h);
                            SafeCall(h, "onStart");
                        }
                    }
                foreach (var l in _layers) if (l.Current != null) StartStateScripts(l.Current);
            }
            Pose(0);
        }

        /// <inheritdoc cref="RestoreState(JsonValue)"/>
        public void RestoreState(string json) => RestoreState(PlaybackState.Parse(json));
    }

    public sealed partial class OpenBoneInstance
    {
        /// <summary>
        /// A snapshot of the playback: the animation tracks or the state machine, physics, particles, skin and placement
        /// (<see cref="PlaybackState"/>). Plain JSON (<c>ToString()</c> gives the text): store it in a save game or send it
        /// over the network; <see cref="RestoreState(JsonValue)"/> puts it back, here or in an instance of the same document
        /// in any runtime, and advancing from there gives exactly the same frames.
        /// </summary>
        public JsonValue SaveState()
        {
            var o = JsonValue.NewObject();
            o.Set("format", JsonValue.String(PlaybackState.Format));
            o.Set("version", JsonValue.Number(PlaybackState.Version));
            o.Set("skeleton", Skeleton.SaveState());
            if (StateMachine != null) o.Set("stateMachine", StateMachine.SaveState());
            else o.Set("animationState", AnimationState.SaveState());
            return o;
        }

        /// <summary>
        /// Put back a snapshot from <see cref="SaveState"/> and pose the skeleton from it. A state machine snapshot starts
        /// that machine (its scripts start again); an animation snapshot stops any state machine. Sounds are left to the
        /// host. Throws <see cref="FormatException"/> for something that isn't a version 1 snapshot.
        /// </summary>
        public void RestoreState(JsonValue state)
        {
            PlaybackState.Check(state);
            var machine = PlaybackState.Obj(state, "stateMachine");
            var skeleton = state.Get("skeleton");
            if (machine != null)
            {
                string id = machine.Str("id");
                var sm = StateMachine != null && StateMachine.Data.Id == id ? StateMachine : UseStateMachine(id ?? "");
                Skeleton.RestoreState(skeleton);
                sm.RestoreState(machine);
                return;
            }
            if (StateMachine != null)
            {
                StateMachine.Dispose();
                StateMachine = null;
            }
            Skeleton.RestoreState(skeleton);
            var anims = PlaybackState.Obj(state, "animationState");
            if (anims != null) AnimationState.RestoreState(anims);
            else AnimationState.ClearTracks();
            Skeleton.SetToSetupPose();
            AnimationState.Apply();
            Skeleton.UpdateWorldTransform();
        }

        /// <inheritdoc cref="RestoreState(JsonValue)"/>
        public void RestoreState(string json) => RestoreState(PlaybackState.Parse(json));

        /// <summary>
        /// A second instance of the same document at exactly the same point of its playback (<see cref="SaveState"/> then
        /// <see cref="RestoreState(JsonValue)"/>), with the same options and script host. Event handlers are not copied.
        /// </summary>
        public OpenBoneInstance Clone()
        {
            var copy = new OpenBoneInstance(Doc, _smOptions);
            copy.RestoreState(SaveState());
            return copy;
        }
    }
}

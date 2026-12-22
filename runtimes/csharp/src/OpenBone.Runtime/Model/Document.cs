using System;
using System.Collections.Generic;
using OpenBone.Json;

namespace OpenBone
{
    /// <summary>An OpenBone document (.obone / .obonb), as described in docs/format.md.</summary>
    public sealed class Document
    {
        public string Name;
        public double Width, Height, OriginX, OriginY;
        public string Background;
        public double Fps;
        /// <summary>"linear" (default, smooth) or "nearest" (pixel art): how images, and atlas pages whose atlas sets no filter of its own, are sampled.</summary>
        public string TextureFilter = "linear";
        public List<ImageAsset> Images = new List<ImageAsset>();
        public AtlasData Atlas;
        public SkeletonData Skeleton = new SkeletonData();
        public List<EventData> Events = new List<EventData>();
        public List<AnimationData> Animations = new List<AnimationData>();
        public List<StateMachineData> StateMachines = new List<StateMachineData>();
        public List<ScriptData> Scripts = new List<ScriptData>();
        public AudioData Audio;
        /// <summary>Font files text attachments use by family (embedded data: URIs or paths relative to the document).</summary>
        public List<FontAsset> Fonts = new List<FontAsset>();
        /// <summary>The JSON the document was read from (normalised).</summary>
        public JsonValue Json;

        /// <summary>
        /// How a renderer samples an image or atlas page: the atlas's own FilterMin/FilterMag/Wrap win for its pages,
        /// then <see cref="TextureFilter"/>, then linear + clamp. It never changes the pose or the draw list.
        /// </summary>
        public TextureSampling TextureSamplingFor(string textureId)
        {
            string baseFilter = TextureFilter == "nearest" ? "nearest" : "linear";
            var a = Atlas;
            bool page = false;
            if (a != null) foreach (var p in a.Pages) if (p.Id == textureId) page = true;
            if (page && (a.FilterMin != null || a.FilterMag != null || a.WrapX != null || a.WrapY != null))
                return OpenBone.TextureSampling.Of(a.FilterMin ?? baseFilter, a.FilterMag ?? baseFilter, a.WrapX ?? "clamp", a.WrapY ?? "clamp");
            return OpenBone.TextureSampling.Of(baseFilter, baseFilter, "clamp", "clamp");
        }

        public SkinData DefaultSkin => Skeleton.Skins.Count > 0 ? Skeleton.Skins[0] : null;

        /// <summary>A skin by id or name, else a skin set (as one combined skin, see <see cref="SkinSetSkin"/>) by id or name; null if neither.</summary>
        public SkinData FindSkin(string idOrName)
        {
            if (string.IsNullOrEmpty(idOrName)) return null;
            foreach (var s in Skeleton.Skins) if (s.Id == idOrName || s.Name == idOrName) return s;
            foreach (var set in Skeleton.SkinSets) if (set.Id == idOrName || set.Name == idOrName) return SkinSetSkin(set);
            return null;
        }

        readonly System.Runtime.CompilerServices.ConditionalWeakTable<SkinSetData, Tuple<List<SkinData>, SkinData>> _combined =
            new System.Runtime.CompilerServices.ConditionalWeakTable<SkinSetData, Tuple<List<SkinData>, SkinData>>();

        /// <summary>
        /// A skin set as one skin: the attachments of its skins in order (a later skin wins on the same slot and name), the
        /// union of their skin bones and skin constraints, and the set's id and name. Unknown skin ids are skipped. Cached
        /// while the set's skins are the same.
        /// </summary>
        public SkinData SkinSetSkin(SkinSetData set)
        {
            var skins = new List<SkinData>();
            foreach (var id in set.Skins)
            {
                var m = Skeleton.Skins.Find(k => k.Id == id);
                if (m != null) skins.Add(m);
            }
            if (_combined.TryGetValue(set, out var hit) && hit.Item1.Count == skins.Count)
            {
                bool same = true;
                for (int i = 0; i < skins.Count; i++) same &= ReferenceEquals(hit.Item1[i], skins[i]);
                if (same) return hit.Item2;
            }
            var skin = new SkinData { Id = set.Id, Name = set.Name };
            var bones = new List<string>();
            var constraints = new List<string>();
            foreach (var m in skins)
            {
                foreach (var kv in m.Attachments)
                {
                    if (!skin.Attachments.TryGetValue(kv.Key, out var map)) skin.Attachments[kv.Key] = map = new OrderedMap<Attachment>();
                    foreach (var name in kv.Value.Keys) map.Set(name, kv.Value.Get(name));
                }
                if (m.Bones != null) foreach (var b in m.Bones) if (!bones.Contains(b)) bones.Add(b);
                if (m.Constraints != null) foreach (var c in m.Constraints) if (!constraints.Contains(c)) constraints.Add(c);
            }
            if (bones.Count > 0) skin.Bones = bones;
            if (constraints.Count > 0) skin.Constraints = constraints;
            _combined.Remove(set);
            _combined.Add(set, Tuple.Create(skins, skin));
            return skin;
        }

        /// <summary>
        /// The atlas pages a game needs to show these skins (ids or names; null, unknown names and the default skin need
        /// only the shared pages): every page without a <see cref="AtlasPage.Skin"/> plus the pages of the given skins, in
        /// file order. Without per-skin pages that is every page. Draw items naming a page you didn't load draw nothing.
        /// </summary>
        public List<AtlasPage> AtlasPagesForSkins(IEnumerable<string> skins)
        {
            var want = new HashSet<string>();
            if (skins != null)
                foreach (var r in skins)
                {
                    if (r == null) continue;
                    foreach (var k in Skeleton.Skins)
                        if (k.Id == r || k.Name == r)
                        {
                            if (k.Id != null) want.Add(k.Id);
                            break;
                        }
                }
            var out_ = new List<AtlasPage>();
            if (Atlas != null) foreach (var p in Atlas.Pages) if (p.Skin == null || want.Contains(p.Skin)) out_.Add(p);
            return out_;
        }

        /// <inheritdoc cref="AtlasPagesForSkins(IEnumerable{string})"/>
        public List<AtlasPage> AtlasPagesForSkins(params string[] skins) => AtlasPagesForSkins((IEnumerable<string>)skins);

        public AnimationData FindAnimation(string idOrName)
        {
            foreach (var a in Animations) if (a.Id == idOrName) return a;
            foreach (var a in Animations) if (a.Name == idOrName) return a;
            return null;
        }

        public AnimationData AnimationById(string id)
        {
            if (id == null) return null;
            foreach (var a in Animations) if (a.Id == id) return a;
            return null;
        }

        /// <summary>
        /// The document font a text uses: the first family in its CSS-like <paramref name="families"/> list that the
        /// document has fonts for (case-insensitive), and of those the one whose weight is closest to
        /// <paramref name="weight"/> (italic only when asked). Null when the text names no document font, so installed
        /// fonts apply. Every runtime follows this rule (packages/core pickDocumentFont).
        /// </summary>
        public FontAsset PickFont(string families, double weight = 400, bool italic = false)
        {
            foreach (var fam in FontAsset.SplitFamilies(families))
            {
                FontAsset best = null;
                double score = double.PositiveInfinity;
                foreach (var f in Fonts)
                {
                    if (!string.Equals(f.Family, fam, System.StringComparison.OrdinalIgnoreCase)) continue;
                    double s = System.Math.Abs(f.Weight - weight) + ((f.Style == "italic") != italic ? 1000 : 0);
                    if (s < score) { best = f; score = s; }
                }
                if (best != null) return best;
            }
            return null;
        }

        public EventData EventById(string id)
        {
            foreach (var e in Events) if (e.Id == id) return e;
            return null;
        }

        public ScriptData ScriptById(string id)
        {
            foreach (var s in Scripts) if (s.Id == id) return s;
            return null;
        }

        public StateMachineData FindStateMachine(string idOrName)
        {
            foreach (var s in StateMachines) if (s.Name == idOrName || s.Id == idOrName) return s;
            return null;
        }
    }

    /// <summary>Anything a draw item can sample: an image asset or an atlas page.</summary>
    public interface ITexture
    {
        string Id { get; }
        string Name { get; }
        string Src { get; }
        double Width { get; }
        double Height { get; }
    }

    /// <summary>A font file for text attachments (TTF / OTF), used by its <see cref="Family"/> name.</summary>
    public sealed class FontAsset
    {
        public string Id, Name;
        /// <summary>The family name text attachments use in their font list ("Noto Serif JP").</summary>
        public string Family;
        /// <summary>data: URI (embedded) or a path relative to the document.</summary>
        public string Src;
        /// <summary>CSS weight 100..900.</summary>
        public double Weight = 400;
        /// <summary>"normal" or "italic".</summary>
        public string Style = "normal";

        /// <summary>A CSS font-family list ("Noto Serif JP, 'Georgia', serif") as names, without quotes.</summary>
        public static List<string> SplitFamilies(string list)
        {
            var r = new List<string>();
            if (string.IsNullOrEmpty(list)) return r;
            foreach (var part in list.Split(','))
            {
                var p = part.Trim();
                if (p.Length >= 2 && (p[0] == '"' || p[0] == '\'') && p[p.Length - 1] == p[0]) p = p.Substring(1, p.Length - 2).Trim();
                if (p.Length > 0) r.Add(p);
            }
            return r;
        }
    }

    public sealed class ImageAsset : ITexture
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string Src { get; set; }
        public double Width { get; set; }
        public double Height { get; set; }
    }

    public sealed class AtlasPage : ITexture
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string Src { get; set; }
        public double Width { get; set; }
        public double Height { get; set; }
        /// <summary>
        /// Atlas per skin: the skin id whose own images this page holds (only that skin uses them), so a game that never
        /// shows the skin need not load the page. Null = a shared page. See <see cref="Document.AtlasPagesForSkins(System.Collections.Generic.IEnumerable{string})"/>.
        /// </summary>
        public string Skin { get; set; }
    }

    /// <summary>A texture known only by id and size (the built-in particle dot).</summary>
    public sealed class TextureRef : ITexture
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string Src { get; set; }
        public double Width { get; set; }
        public double Height { get; set; }
    }

    public sealed class AtlasRegion
    {
        public string Image, Page;
        public double X, Y, Width, Height, OffsetX, OffsetY, OriginalWidth, OriginalHeight;
        public bool Rotated;
        public double[] Polygon;
    }

    public sealed class AtlasWhite
    {
        public string Page;
        public double X, Y, Width, Height;
    }

    public sealed class AtlasData
    {
        public List<AtlasPage> Pages = new List<AtlasPage>();
        public List<AtlasRegion> Regions = new List<AtlasRegion>();
        public AtlasWhite White;
        public double Padding;
        public double? Scale;
        public bool PremultipliedAlpha, StripWhitespace, Polygons;
        /// <summary>Packed per skin: images only one skin uses are on pages marked with that skin (<see cref="AtlasPage.Skin"/>; informational).</summary>
        public bool PerSkin;
        /// <summary>Sampling the atlas asks for its pages; null = not set. Filters: nearest | linear | mipmap…; wraps: clamp | repeat | mirroredRepeat.</summary>
        public string FilterMin, FilterMag, WrapX, WrapY;
    }

    /// <summary>How a renderer samples one texture (see <see cref="Document.TextureSamplingFor"/>).</summary>
    public sealed class TextureSampling
    {
        /// <summary>Minification: nearest | linear | mipmap | mipmapNearestNearest | mipmapLinearNearest | mipmapNearestLinear | mipmapLinearLinear.</summary>
        public string Min = "linear";
        /// <summary>Texel filters of minification and magnification (mipmap filters reduce to their first part; "mipmap" is linear).</summary>
        public bool MinNearest, MagNearest;
        /// <summary>True when Min uses mipmaps; MipNearest picks the nearest level instead of blending two.</summary>
        public bool Mipmaps, MipNearest;
        public string WrapX = "clamp", WrapY = "clamp";
        /// <summary>For renderers with one smooth on/off switch: true = hard pixel edges.</summary>
        public bool Nearest => MagNearest;

        internal static bool TexelNearest(string f) => f == "nearest" || f == "mipmapNearestNearest" || f == "mipmapNearestLinear";

        internal static TextureSampling Of(string min, string mag, string wrapX, string wrapY) => new TextureSampling
        {
            Min = min,
            MinNearest = TexelNearest(min),
            MagNearest = TexelNearest(mag),
            Mipmaps = min != "nearest" && min != "linear",
            MipNearest = min == "mipmapNearestNearest" || min == "mipmapLinearNearest",
            WrapX = wrapX,
            WrapY = wrapY,
        };
    }

    public sealed class BoneData
    {
        public string Id, Name, Parent;
        public double Length, X, Y, Rotation, ScaleX = 1, ScaleY = 1, ShearX, ShearY;
        public string Inherit = "normal";
        public string Color;
    }

    public sealed class SlotData
    {
        public string Id, Name, Bone;
        public string Color = "#ffffff";
        public string Attachment;
        public string Blend = "normal";
        public string Dark;
        public string Folder;
    }

    public sealed class SkinData
    {
        public string Id, Name;
        /// <summary>slot id → attachment name → attachment, in document (JavaScript object key) order.</summary>
        public Dictionary<string, OrderedMap<Attachment>> Attachments = new Dictionary<string, OrderedMap<Attachment>>();
        public List<string> Bones;
        public List<string> Constraints;

        public Attachment Get(string slotId, string name)
        {
            if (name == null) return null;
            return Attachments.TryGetValue(slotId, out var m) ? m.Get(name) : null;
        }
    }

    public abstract class ConstraintData
    {
        public string Id, Name;
        /// <summary>Position in the constraint update order; null = the default order.</summary>
        public double? Order;
        /// <summary>"ik", "transform", "path" or "physics".</summary>
        public abstract string Kind { get; }
        /// <summary>The constraint's JSON (keyable setup values are read from it).</summary>
        public JsonValue Json;
    }

    public sealed class IkConstraintData : ConstraintData
    {
        public override string Kind => "ik";
        public List<string> Bones = new List<string>();
        public string Target;
        public double Mix = 1;
        public bool BendPositive = true;
        public double Softness;
        public bool Stretch, Compress, Uniform;
        /// <summary>Keep volume when stretching or compressing: the width scales by 1 / the length factor. Ignored with Uniform.</summary>
        public bool Volume;
    }

    public sealed class TransformConstraintData : ConstraintData
    {
        public override string Kind => "transform";
        public List<string> Bones = new List<string>();
        public string Target;
        public double MixRotate, MixTranslate, MixScale, MixShear;
        public double OffsetRotation, OffsetX, OffsetY, OffsetScaleX, OffsetScaleY, OffsetShear;
        public bool Local, Relative;
        /// <summary>Property mapping; when non-empty the constraint uses it instead of the classic copy.</summary>
        public List<TransformMapping> Map = new List<TransformMapping>();
        /// <summary>Mapping only: read the target's local values; null = the same space as Local.</summary>
        public bool? LocalSource;
    }

    /// <summary>
    /// One mapping of a transform constraint: value = Offset + (the target's From) x Scale, clamped to Min..Max, is
    /// written to each constrained bone's To. Channels: rotation, x, y, scaleX, scaleY, shearY.
    /// </summary>
    public sealed class TransformMapping
    {
        public string From, To;
        public double Scale, Offset;
        public double? Min, Max;
    }

    public sealed class PathConstraintData : ConstraintData
    {
        public override string Kind => "path";
        public List<string> Bones = new List<string>();
        public string Target;
        public string PositionMode = "fixed", SpacingMode = "length", RotateMode = "tangent";
        /// <summary>
        /// True (default, unset in the file): distances inside each bezier segment are measured by arc length, so bones
        /// stay evenly spaced however the handles are placed. False: the segment is still found by arc length, but the
        /// point inside it is at the raw bezier parameter (Spine's "constant speed" off), so bones bunch up where the
        /// handles are short.
        /// </summary>
        public bool ConstantSpeed = true;
        public double OffsetRotation, Position, Spacing, MixRotate, MixX, MixY;
    }

    public sealed class PhysicsConstraintData : ConstraintData
    {
        public override string Kind => "physics";
        public string Bone;
        public double X, Y, Rotate, ScaleX, Inertia, Strength, Damping, Mass, Gravity, Wind, Mix, Fps;
        /// <summary>Keep volume when stretching: the width scales by 1 / the stretch factor.</summary>
        public bool Volume;
    }

    public sealed class SliderData
    {
        public string Id, Name, Animation, Bone, Property, Input;
        public double From, To, Mix;
        public double? TimeFrom, TimeTo;
        public bool Loop, Additive;
    }

    /// <summary>Skins shown together as one (runtime spec §8.1 "Skin sets"): a later skin's attachment wins on the same slot and name.</summary>
    public sealed class SkinSetData
    {
        public string Id, Name;
        public List<string> Skins = new List<string>();
    }

    public sealed class SkeletonData
    {
        public List<BoneData> Bones = new List<BoneData>();
        public List<SlotData> Slots = new List<SlotData>();
        public List<SkinData> Skins = new List<SkinData>();
        /// <summary>Skin sets: <see cref="Skeleton.SetSkin"/> and skin keys take one like a skin (see <see cref="Document.FindSkin"/>).</summary>
        public List<SkinSetData> SkinSets = new List<SkinSetData>();
        public List<IkConstraintData> Ik = new List<IkConstraintData>();
        public List<TransformConstraintData> Transform = new List<TransformConstraintData>();
        public List<PathConstraintData> Path = new List<PathConstraintData>();
        public List<PhysicsConstraintData> Physics = new List<PhysicsConstraintData>();
        public List<SliderData> Sliders = new List<SliderData>();
        public double? ReferenceScale;
        /// <summary>Nested skeletons (format.md "Nested skeletons"), in list order; empty when the document has none.</summary>
        public List<NestedSkeletonData> Nested = new List<NestedSkeletonData>();
    }

    /// <summary>
    /// A whole skeleton put in a slot (a character holding an animated prop). Its bones, slots, constraints and
    /// animations are ordinary parts of the document; this record lists them and says what plays. Shown while the host
    /// slot has an attachment; hidden, its bones are inactive (not posed, not drawn) and its constraints skipped.
    /// </summary>
    public sealed class NestedSkeletonData
    {
        public string Id, Name;
        /// <summary>Host slot id: shows the nested skeleton while it has an attachment.</summary>
        public string Slot;
        /// <summary>The nested skeleton's root bone id.</summary>
        public string Root;
        /// <summary>Every bone (root first), slot, constraint and animation of the nested skeleton (ids).</summary>
        public List<string> Bones = new List<string>(), Slots = new List<string>(), Constraints = new List<string>(), Animations = new List<string>();
        /// <summary>The animation it plays (one of <see cref="Animations"/>), or null to hold its setup pose.</summary>
        public string Animation;
        /// <summary>Default true.</summary>
        public bool Loop = true;
        /// <summary>Clock speed multiplier (default 1).</summary>
        public double Speed = 1;
        /// <summary>Clock start, seconds (default 0).</summary>
        public double Offset;
    }

    /// <summary>Insertion-ordered map with JavaScript object key order available (integer-like keys first).</summary>
    public sealed class OrderedMap<T> where T : class
    {
        readonly List<string> _keys = new List<string>();
        readonly Dictionary<string, T> _map = new Dictionary<string, T>();
        public IReadOnlyList<string> Keys => _keys;
        public int Count => _keys.Count;
        public T Get(string key) => key != null && _map.TryGetValue(key, out var v) ? v : null;
        public void Set(string key, T value)
        {
            if (!_map.ContainsKey(key)) _keys.Add(key);
            _map[key] = value;
        }

        /// <summary>Keys in the order JavaScript enumerates an object's own properties.</summary>
        public List<string> JsKeyOrder()
        {
            var ints = new List<(uint, string)>();
            var rest = new List<string>();
            foreach (var k in _keys)
            {
                if (IsArrayIndex(k, out var n)) ints.Add((n, k)); else rest.Add(k);
            }
            ints.Sort((a, b) => a.Item1.CompareTo(b.Item1));
            var out_ = new List<string>(_keys.Count);
            foreach (var x in ints) out_.Add(x.Item2);
            out_.AddRange(rest);
            return out_;
        }

        internal static bool IsArrayIndex(string k, out uint n)
        {
            n = 0;
            if (k.Length == 0 || k.Length > 10) return false;
            if (k.Length > 1 && k[0] == '0') return false;
            ulong acc = 0;
            foreach (char c in k)
            {
                if (c < '0' || c > '9') return false;
                acc = acc * 10 + (ulong)(c - '0');
            }
            if (acc >= 4294967295UL) return false;
            n = (uint)acc;
            return true;
        }
    }
}

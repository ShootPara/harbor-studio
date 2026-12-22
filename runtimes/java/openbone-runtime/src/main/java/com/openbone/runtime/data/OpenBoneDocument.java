package com.openbone.runtime.data;

import java.util.ArrayList;
import java.util.List;

/** A loaded OpenBone document (.obone / .obonb). Load with {@link DocumentLoader}. */
public class OpenBoneDocument {
  public String format = "openbone";
  public int version = 1;
  /** Features the file needs (version 2; see {@link Requirements}). */
  public final List<String> requires = new ArrayList<>();
  public String name = "";
  public double width, height, originX, originY;
  public String background;
  public double fps = 30;
  /** "linear" (default, smooth) or "nearest" (pixel art): how images, and atlas pages whose atlas sets no filter of its own, are sampled. */
  public String textureFilter = "linear";
  public final List<ImageAsset> images = new ArrayList<>();
  /** Fonts the document carries (text attachments name them by family). */
  public final List<FontAsset> fonts = new ArrayList<>();
  /** Texture atlas the images are packed into, or null. */
  public AtlasData atlas;
  public final SkeletonData skeleton = new SkeletonData();
  public final List<EventData> events = new ArrayList<>();
  public final List<AnimationData> animations = new ArrayList<>();
  public final List<StateMachineData> stateMachines = new ArrayList<>();
  public final List<ScriptData> scripts = new ArrayList<>();
  /** Sounds, buses and audio files, or null. */
  public AudioData audio;

  /** Animation by id, then by name; null if none. */
  /**
   * How a renderer samples an image or atlas page: the atlas's own filterMin/filterMag/wrap win for its pages, then
   * {@link #textureFilter}, then linear + clamp.
   */
  public TextureSampling textureSampling(String textureId) {
    String base = "nearest".equals(textureFilter) ? "nearest" : "linear";
    AtlasData a = atlas;
    boolean page = false;
    if (a != null) for (AtlasData.Page p : a.pages) if (p.id.equals(textureId)) page = true;
    if (page && (a.filterMin != null || a.filterMag != null || a.wrapX != null || a.wrapY != null))
      return new TextureSampling(a.filterMin != null ? a.filterMin : base, a.filterMag != null ? a.filterMag : base,
          a.wrapX != null ? a.wrapX : "clamp", a.wrapY != null ? a.wrapY : "clamp");
    return new TextureSampling(base, base, "clamp", "clamp");
  }

  public AnimationData findAnimation(String ref) {
    for (AnimationData a : animations) if (a.id.equals(ref)) return a;
    for (AnimationData a : animations) if (a.name.equals(ref)) return a;
    return null;
  }

  public AnimationData animationById(String id) {
    if (id == null) return null;
    for (AnimationData a : animations) if (a.id.equals(id)) return a;
    return null;
  }

  public EventData eventById(String id) {
    for (EventData e : events) if (e.id.equals(id)) return e;
    return null;
  }

  public ScriptData scriptById(String id) {
    for (ScriptData s : scripts) if (s.id.equals(id)) return s;
    return null;
  }

  public ImageAsset imageById(String id) {
    for (ImageAsset i : images) if (i.id.equals(id)) return i;
    return null;
  }

  /**
   * The document font for a family name (any case): of the fonts with that family, the one whose weight is closest to
   * {@code weight} (ties: the normal style, then the earlier font). Null when the document has none of that family, so
   * the family is looked up among the installed fonts instead.
   */
  public FontAsset findFont(String family, double weight) {
    if (family == null) return null;
    String fam = family.trim();
    FontAsset best = null;
    double bestScore = Double.MAX_VALUE;
    for (FontAsset f : fonts) {
      if (f.family == null || !f.family.trim().equalsIgnoreCase(fam)) continue;
      double score = Math.abs(f.weight - weight) * 2 + ("italic".equals(f.style) ? 1 : 0);
      if (score < bestScore) {
        best = f;
        bestScore = score;
      }
    }
    return best;
  }

  public StateMachineData findStateMachine(String ref) {
    for (StateMachineData s : stateMachines) if (s.name.equals(ref) || s.id.equals(ref)) return s;
    return null;
  }

  /**
   * Atlas per skin: the atlas pages a game needs to show these skins (names or ids; null, unknown names and the default
   * skin add nothing): every shared page and the pages of the given skins, in file order. Without per-skin pages that is
   * every page.
   */
  public java.util.List<AtlasData.Page> atlasPagesForSkins(java.util.Collection<String> skins) {
    java.util.Set<String> want = new java.util.HashSet<>();
    if (skins != null)
      for (String ref : skins) {
        if (ref == null) continue;
        for (SkinData k : skeleton.skins)
          if (k.id.equals(ref) || k.name.equals(ref)) {
            want.add(k.id);
            break;
          }
      }
    java.util.List<AtlasData.Page> out = new java.util.ArrayList<>();
    if (atlas != null) for (AtlasData.Page p : atlas.pages) if (p.skin == null || want.contains(p.skin)) out.add(p);
    return out;
  }

  /** {@link #atlasPagesForSkins(java.util.Collection)} for skins given inline. */
  public java.util.List<AtlasData.Page> atlasPagesForSkins(String... skins) {
    return atlasPagesForSkins(skins == null ? null : java.util.Arrays.asList(skins));
  }

  /** A skin by id or name, else a skin set (as one combined skin, see {@link #skinSetSkin}) by id or name; null if neither. */
  public SkinData findSkin(String ref) {
    if (ref == null || ref.isEmpty()) return null;
    for (SkinData k : skeleton.skins) if (ref.equals(k.id) || ref.equals(k.name)) return k;
    for (SkinSetData set : skeleton.skinSets) if (ref.equals(set.id) || ref.equals(set.name)) return skinSetSkin(set);
    return null;
  }

  private final java.util.Map<SkinSetData, Object[]> combined = java.util.Collections.synchronizedMap(new java.util.WeakHashMap<>());

  /**
   * A skin set as one skin: the attachments of its skins in order (a later skin wins on the same slot and name), the
   * union of their skin bones and skin constraints, and the set's id and name. Unknown skin ids are skipped. Cached
   * while the set's skins are the same.
   */
  public SkinData skinSetSkin(SkinSetData set) {
    java.util.List<SkinData> skins = new java.util.ArrayList<>();
    for (String id : set.skins)
      for (SkinData k : skeleton.skins)
        if (k.id.equals(id)) {
          skins.add(k);
          break;
        }
    Object[] hit = combined.get(set);
    if (hit != null && sameSkins(skins, hit[0])) return (SkinData) hit[1];
    SkinData skin = new SkinData();
    skin.id = set.id;
    skin.name = set.name;
    java.util.LinkedHashSet<String> bones = new java.util.LinkedHashSet<>(), constraints = new java.util.LinkedHashSet<>();
    for (SkinData m : skins) {
      for (java.util.Map.Entry<String, java.util.Map<String, Attachment>> e : m.attachments.entrySet())
        skin.attachments.computeIfAbsent(e.getKey(), k -> new java.util.LinkedHashMap<>()).putAll(e.getValue());
      if (m.bones != null) bones.addAll(m.bones);
      if (m.constraints != null) constraints.addAll(m.constraints);
    }
    if (!bones.isEmpty()) skin.bones = new java.util.ArrayList<>(bones);
    if (!constraints.isEmpty()) skin.constraints = new java.util.ArrayList<>(constraints);
    combined.put(set, new Object[] {skins, skin});
    return skin;
  }

  private static boolean sameSkins(java.util.List<SkinData> a, Object b) {
    java.util.List<?> l = (java.util.List<?>) b;
    if (l.size() != a.size()) return false;
    for (int i = 0; i < a.size(); i++) if (l.get(i) != a.get(i)) return false;
    return true;
  }

  /** The default skin (the first one, whatever its name). */
  public SkinData defaultSkin() {
    return skeleton.skins.isEmpty() ? null : skeleton.skins.get(0);
  }

  /**
   * What to play for a reference: a sound by id/name, or else an audio asset by id/name played with default settings on
   * the sfx bus. Null when nothing matches.
   */
  public SoundData resolveSound(String ref) {
    if (audio == null || ref == null) return null;
    for (SoundData s : audio.sounds) if (s.id.equals(ref)) return s;
    for (SoundData s : audio.sounds) if (s.name.equals(ref)) return s;
    AudioData.Asset asset = null;
    for (AudioData.Asset a : audio.assets) if (a.id.equals(ref)) { asset = a; break; }
    if (asset == null) for (AudioData.Asset a : audio.assets) if (a.name.equals(ref)) { asset = a; break; }
    if (asset == null) return null;
    String bus = null;
    for (AudioData.Bus b : audio.buses) if (b.name.equals("sfx")) { bus = b.id; break; }
    SoundData s = new SoundData();
    s.id = asset.id;
    s.name = asset.name;
    s.asset = asset.id;
    s.bus = bus;
    return s;
  }
}

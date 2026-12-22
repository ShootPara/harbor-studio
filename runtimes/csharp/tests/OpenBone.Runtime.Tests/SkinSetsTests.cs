using System.IO;
using Xunit;

namespace OpenBone.Tests
{
    /// <summary>
    /// Skin sets (runtime spec §8.1). skinSets: hat (head, feather on the plume slot, skin bone plume), coat (cloak), gold
    /// (head); sets outfit = hat + coat, parade = hat + gold.
    /// </summary>
    public class SkinSetsTests
    {
        static Document Doc() => DocumentLoader.Load(File.ReadAllBytes(Path.Combine(Conformance.RepoRoot, "conformance", "fixtures", "skinSets.obone")));

        [Fact]
        public void ASetIsOneCombinedSkin()
        {
            var doc = Doc();
            Assert.Equal(2, doc.Skeleton.SkinSets.Count);
            var parade = doc.FindSkin("parade");
            Assert.NotNull(parade);
            Assert.Equal(doc.Skeleton.SkinSets[1].Id, parade.Id);
            Assert.Same(parade, doc.FindSkin(doc.Skeleton.SkinSets[1].Id));
            var hat = doc.FindSkin("hat");
            var gold = doc.FindSkin("gold");
            var head = doc.Skeleton.Slots.Find(s => s.Name == "head").Id;
            var plume = doc.Skeleton.Slots.Find(s => s.Name == "plume").Id;
            // A later skin wins on the same slot and name; the earlier skin's others stay.
            Assert.Same(gold.Get(head, "head"), parade.Get(head, "head"));
            Assert.Same(hat.Get(plume, "feather"), parade.Get(plume, "feather"));
            Assert.Equal(hat.Bones, parade.Bones);
            // A skin's name wins over a set's.
            Assert.Same(hat, doc.FindSkin("hat"));
            Assert.Null(doc.FindSkin("nope"));
        }

        [Fact]
        public void SetSkinSaveAndRestore()
        {
            var doc = Doc();
            var inst = new OpenBoneInstance(doc);
            inst.Skeleton.SetSkin("parade");
            inst.Advance(0);
            Assert.True(inst.Skeleton.FindBone("plume").Active);
            var head = inst.Skeleton.FindSlot("head");
            Assert.Same(doc.FindSkin("gold").Get(head.Data.Id, "head"), inst.Skeleton.GetAttachment(head));
            var st = inst.SaveState();
            Assert.Equal(doc.Skeleton.SkinSets[1].Id, st.Get("skeleton").Str("skin"));
            var copy = new OpenBoneInstance(doc);
            copy.RestoreState(st.ToString());
            Assert.Same(inst.Skeleton.Skin, copy.Skeleton.Skin);
        }
    }
}

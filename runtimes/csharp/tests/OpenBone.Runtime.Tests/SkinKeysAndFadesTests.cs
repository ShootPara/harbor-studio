using System;
using System.Linq;
using Xunit;

namespace OpenBone.Tests
{
    /// <summary>Skin keys and attachment fades (mirrors packages/runtime/test/skin-keys-fades.test.ts).</summary>
    public class SkinKeysAndFadesTests
    {
        // A head slot with a region in the default skin and another in skin "armor"; an eyes slot (alpha 128/255) with
        // two regions. Animations: "skins" keys armor then null (and has an unknown timeline target), "fade" fades eyes ->
        // shut at 1 over 0.4 s, "first" has a first key with a fade and a fade to nothing, "appear" fades in from nothing.
        const string Doc = @"{""format"":""openbone"",""version"":1,""name"":""skins"",""width"":800,""height"":600,""originX"":400,""originY"":450,""background"":null,""fps"":30,""images"":[{""id"":""img_face"",""name"":""face"",""src"":""data:,"",""width"":20,""height"":20},{""id"":""img_helmet"",""name"":""helmet"",""src"":""data:,"",""width"":20,""height"":20},{""id"":""img_eyes"",""name"":""eyes"",""src"":""data:,"",""width"":20,""height"":20},{""id"":""img_shut"",""name"":""shut"",""src"":""data:,"",""width"":20,""height"":20}],""skeleton"":{""bones"":[{""id"":""bone_root"",""name"":""root"",""parent"":null,""length"":0,""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""shearX"":0,""shearY"":0,""inherit"":""normal""},{""id"":""bone_head"",""name"":""head"",""parent"":""bone_root"",""length"":40,""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""shearX"":0,""shearY"":0,""inherit"":""normal""}],""slots"":[{""id"":""slot_head"",""name"":""head"",""bone"":""bone_head"",""color"":""#ffffff"",""attachment"":""head"",""blend"":""normal""},{""id"":""slot_eyes"",""name"":""eyes"",""bone"":""bone_head"",""color"":""#ffffff80"",""attachment"":""eyes"",""blend"":""normal""}],""skins"":[{""id"":""skin_default"",""name"":""default"",""attachments"":{""slot_head"":{""head"":{""type"":""region"",""name"":""head"",""image"":""img_face"",""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""width"":20,""height"":20,""color"":""#ffffff""}},""slot_eyes"":{""eyes"":{""type"":""region"",""name"":""eyes"",""image"":""img_eyes"",""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""width"":20,""height"":20,""color"":""#ffffff""},""shut"":{""type"":""region"",""name"":""shut"",""image"":""img_shut"",""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""width"":20,""height"":20,""color"":""#ffffff""}}}},{""id"":""skin_armor"",""name"":""armor"",""attachments"":{""slot_head"":{""head"":{""type"":""region"",""name"":""head"",""image"":""img_helmet"",""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""width"":20,""height"":20,""color"":""#ffffff""}}}}],""ik"":[],""transform"":[],""path"":[],""physics"":[]},""events"":[],""animations"":[{""id"":""anim_skins"",""name"":""skins"",""duration"":2,""timelines"":[{""target"":""skin"",""id"":""skeleton"",""property"":""skin"",""keys"":[{""time"":0.5,""value"":""skin_armor"",""curve"":""linear""},{""time"":1,""value"":null,""curve"":""linear""}]},{""target"":""future"",""id"":""x"",""property"":""y"",""keys"":[{""time"":0,""value"":1}]}],""events"":[]},{""id"":""anim_fade"",""name"":""fade"",""duration"":2,""timelines"":[{""target"":""slot"",""id"":""slot_eyes"",""property"":""attachment"",""keys"":[{""time"":0,""value"":""eyes"",""curve"":""linear""},{""time"":1,""value"":""shut"",""curve"":""linear"",""fade"":0.4}]}],""events"":[]},{""id"":""anim_first"",""name"":""first"",""duration"":2,""timelines"":[{""target"":""slot"",""id"":""slot_eyes"",""property"":""attachment"",""keys"":[{""time"":0.5,""value"":""shut"",""curve"":""linear"",""fade"":0.5},{""time"":1.5,""value"":null,""curve"":""linear"",""fade"":0.2}]}],""events"":[]},{""id"":""anim_appear"",""name"":""appear"",""duration"":2,""timelines"":[{""target"":""slot"",""id"":""slot_eyes"",""property"":""attachment"",""keys"":[{""time"":0,""value"":null,""curve"":""linear""},{""time"":1,""value"":""shut"",""curve"":""linear"",""fade"":0.4}]}],""events"":[]}],""stateMachines"":[],""scripts"":[]}";

        /// <summary>Pose at t like a frame does: "image:alpha" per eyes item (alphas relative to the slot's 128/255), image for others.</summary>
        static string Pose(Skeleton sk, Document doc, int anim, double t)
        {
            sk.SetToSetupPose();
            Animations.Apply(sk, doc.Animations[anim], t);
            sk.UpdateWorldTransform();
            return string.Concat(sk.DrawList().Select(d =>
            {
                var image = ((RegionAttachment)d.Attachment).Image;
                return d.Slot.Name == "eyes" ? FormattableString.Invariant($"{image}:{d.Color[3] * 255 / 128:0.000};") : image + ";";
            }));
        }

        [Fact]
        public void SkinKeysSwitchAndTheSetupPosePutsTheGamesSkinBack()
        {
            var doc = DocumentLoader.FromJson(Doc);
            var sk = new Skeleton(doc);
            Assert.Equal("img_helmet;img_eyes:1.000;", Pose(sk, doc, 0, 0.7));
            Assert.Equal("skin_armor", sk.Skin?.Id);
            // null: back to the skin set from outside (none here).
            Assert.Equal("img_face;img_eyes:1.000;", Pose(sk, doc, 0, 1.2));
            Pose(sk, doc, 0, 0.7);
            sk.SetToSetupPose();
            Assert.Null(sk.Skin);
            // The game's skin is what null and the setup pose return to.
            sk.SetSkin("armor");
            Assert.Equal("img_helmet;img_eyes:1.000;", Pose(sk, doc, 0, 1.2));
            sk.SetToSetupPose();
            Assert.Equal("skin_armor", sk.Skin?.Id);
        }

        [Fact]
        public void FadesTheOldAttachmentOutUnderTheNewOne()
        {
            var doc = DocumentLoader.FromJson(Doc);
            Assert.Equal(0.4, doc.Animations[1].Timelines[0].Keys[1].Fade);
            var sk = new Skeleton(doc);
            Assert.Equal("img_face;img_eyes:1.000;", Pose(sk, doc, 1, 0.9));
            // p = 0.25: old at full, new at 0.5; p = 0.75: old at 0.5, new at full.
            Assert.Equal("img_face;img_eyes:1.000;img_shut:0.500;", Pose(sk, doc, 1, 1.1));
            Assert.Equal("img_face;img_eyes:0.500;img_shut:1.000;", Pose(sk, doc, 1, 1.3));
            Assert.Equal("img_face;img_shut:1.000;", Pose(sk, doc, 1, 1.5));
            // The slot's own colour is untouched.
            Assert.Equal(128.0 / 255, sk.Slots[1].Color[3], 6);
        }

        [Fact]
        public void FadesFromWhatTheSlotShowsOnAFirstKeyAndToOrFromNothing()
        {
            var doc = DocumentLoader.FromJson(Doc);
            var sk = new Skeleton(doc);
            // Before a first key with a fade, the setup attachment stays.
            Assert.Equal("img_face;img_eyes:1.000;", Pose(sk, doc, 2, 0.2));
            Assert.Equal("img_face;img_eyes:1.000;img_shut:0.500;", Pose(sk, doc, 2, 0.625));
            // Only the old side: 1 - p.
            Assert.Equal("img_face;img_shut:0.500;", Pose(sk, doc, 2, 1.6));
            Assert.Equal("img_face;", Pose(sk, doc, 2, 1.8));
            // Only the new side: p.
            Assert.Equal("img_face;", Pose(sk, doc, 3, 0.9));
            Assert.Equal("img_face;img_shut:0.250;", Pose(sk, doc, 3, 1.1));
            Assert.Equal("img_face;img_shut:1.000;", Pose(sk, doc, 3, 1.5));
        }
    }
}

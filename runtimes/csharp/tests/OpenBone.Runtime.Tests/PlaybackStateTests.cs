using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using OpenBone.Json;
using Xunit;

namespace OpenBone.Tests
{
    /// <summary>Playback state save / restore / clone (docs/runtime-spec.md §13) and atlas per skin (§8.7).</summary>
    public class PlaybackStateTests
    {
        const double Dt = 1.0 / 60;

        static Document Load(string path) => DocumentLoader.Load(File.ReadAllBytes(Path.Combine(Conformance.RepoRoot, path)));

        /// <summary>Every bone's world matrix and every draw item's vertices and colour: equal means the same frame.</summary>
        static List<double> Frame(OpenBoneInstance inst)
        {
            var out_ = new List<double>();
            foreach (var b in inst.Skeleton.Bones) out_.AddRange(new[] { b.World.A, b.World.B, b.World.C, b.World.D, b.World.X, b.World.Y });
            foreach (var it in inst.DrawList())
            {
                out_.Add(it.Vertices?.Length ?? -1);
                if (it.Vertices != null) out_.AddRange(it.Vertices.Select(v => (double)v));
                if (it.Color != null) out_.AddRange(it.Color);
            }
            return out_;
        }

        [Theory]
        [InlineData("conformance/fixtures/dynamics.obone", null)]
        [InlineData("examples/windswept.obone", "scene")]
        public void RestoredAndClonedInstancesPlayOnExactlyLikeTheOriginal(string path, string machine)
        {
            var doc = Load(path);
            var a = new OpenBoneInstance(doc);
            if (machine != null) a.UseStateMachine(machine);
            else a.Play(doc.Animations[0].Name);
            a.Skeleton.X = 12.5;
            a.Advance(0);
            for (int i = 0; i < 40; i++) a.Advance(Dt);

            var saved = a.SaveState();
            Assert.Equal(machine != null, saved.Has("stateMachine"));
            Assert.Equal(machine == null, saved.Has("animationState"));
            string text = saved.ToString();
            var b = new OpenBoneInstance(doc);
            b.RestoreState(text);
            Assert.Equal(Frame(a), Frame(b));
            // JSON round trip: the restored instance saves the same snapshot.
            Assert.Equal(text, b.SaveState().ToString());

            var c = a.Clone();
            Assert.Equal(machine != null, c.StateMachine != null);
            Assert.Equal(Frame(a), Frame(c));
            for (int i = 0; i < 60; i++)
            {
                a.Advance(Dt);
                b.Advance(Dt);
                c.Advance(Dt);
                Assert.Equal(Frame(a), Frame(b));
                Assert.Equal(Frame(a), Frame(c));
            }
            Assert.Equal(a.SaveState().ToString(), c.SaveState().ToString());
        }

        [Fact]
        public void SnapshotsCarryParticlesAndPhysics()
        {
            var doc = Load("conformance/fixtures/dynamics.obone");
            var a = new OpenBoneInstance(doc);
            a.Play(doc.Animations[0].Name);
            for (int i = 0; i < 40; i++) a.Advance(Dt);
            var sk = a.SaveState().Get("skeleton");
            Assert.True(sk.Get("physics").Count > 0, "no physics in the snapshot");
            var emitters = sk.Get("particles").Get("emitters");
            Assert.True(emitters.Count > 0, "no emitters in the snapshot");
            foreach (var id in emitters.Keys)
            {
                var rng = emitters.Get(id).Get("rng").AsNumber;
                Assert.True(rng >= 0 && rng < 4294967296.0 && rng == Math.Floor(rng), $"rng {rng} is not a uint32");
            }
            Assert.DoesNotContain("NaN", a.SaveState().ToString());
            Assert.DoesNotContain("Infinity", a.SaveState().ToString());
        }

        [Fact]
        public void AnimationSnapshotStopsAStateMachineAndViceVersa()
        {
            var doc = Load("examples/windswept.obone");
            var anim = new OpenBoneInstance(doc);
            anim.Play("idle");
            for (int i = 0; i < 10; i++) anim.Advance(Dt);
            var machine = new OpenBoneInstance(doc);
            machine.UseStateMachine("scene");
            for (int i = 0; i < 10; i++) machine.Advance(Dt);

            var x = new OpenBoneInstance(doc);
            x.RestoreState(machine.SaveState());
            Assert.NotNull(x.StateMachine);
            Assert.Equal(machine.StateMachine.ActiveStates, x.StateMachine.ActiveStates);
            x.RestoreState(anim.SaveState());
            Assert.Null(x.StateMachine);
            Assert.Equal(Frame(anim), Frame(x));
        }

        [Fact]
        public void RejectsWhatIsNotAVersion1Snapshot()
        {
            var inst = new OpenBoneInstance(Load("conformance/fixtures/dynamics.obone"));
            var e = Assert.Throws<FormatException>(() => inst.RestoreState("{\"format\":\"openbone-playback\",\"version\":2,\"skeleton\":{}}"));
            Assert.Contains("needs a newer runtime", e.Message);
            Assert.Equal("Playback state version 2 needs a newer runtime (this one reads version 1)", e.Message);
            Assert.Contains("Not an OpenBone playback state", Assert.Throws<FormatException>(() => inst.RestoreState("{\"format\":\"x\",\"version\":1,\"skeleton\":{}}")).Message);
            Assert.Contains("Not an OpenBone playback state", Assert.Throws<FormatException>(() => inst.RestoreState("{\"format\":\"openbone-playback\",\"version\":1}")).Message);
            Assert.Contains("Not an OpenBone playback state", Assert.Throws<FormatException>(() => inst.RestoreState("not json")).Message);
        }

        [Fact]
        public void StateMachineRestoreChecksTheMachineId()
        {
            var doc = Load("examples/windswept.obone");
            var inst = new OpenBoneInstance(doc);
            var sm = inst.UseStateMachine("scene");
            var st = sm.SaveState();
            st.Set("id", JsonValue.String("other"));
            var e = Assert.Throws<InvalidOperationException>(() => sm.RestoreState(st));
            Assert.Equal($"Playback state is for state machine \"other\", not \"{sm.Data.Id}\"", e.Message);
        }

        // Three skins; a shared page and a page each for "red" and "blue".
        const string AtlasDoc = @"{""format"":""openbone"",""version"":1,""name"":""a"",""width"":10,""height"":10,""images"":[],
            ""skeleton"":{""bones"":[],""slots"":[],""skins"":[{""id"":""sk_d"",""name"":""default"",""attachments"":{}},{""id"":""sk_r"",""name"":""red"",""attachments"":{}},{""id"":""sk_b"",""name"":""blue"",""attachments"":{}}]},
            ""animations"":[],""stateMachines"":[],
            ""atlas"":{""perSkin"":true,""pages"":[{""id"":""p0"",""name"":""atlas 1"",""src"":""a.png"",""width"":8,""height"":8},
              {""id"":""p1"",""name"":""atlas 2"",""src"":""b.png"",""width"":8,""height"":8,""skin"":""sk_r""},
              {""id"":""p2"",""name"":""atlas 3"",""src"":""c.png"",""width"":8,""height"":8,""skin"":""sk_b""}],""regions"":[]}}";

        [Fact]
        public void AtlasPagesForSkins()
        {
            var doc = DocumentLoader.FromJson(AtlasDoc);
            Assert.True(doc.Atlas.PerSkin);
            Assert.Null(doc.Atlas.Pages[0].Skin);
            Assert.Equal("sk_r", doc.Atlas.Pages[1].Skin);
            string Ids(params string[] skins) => string.Join(",", doc.AtlasPagesForSkins(skins).Select(p => p.Id + (p.Skin != null ? "(" + p.Skin + ")" : "")));
            Assert.Equal("p0", Ids());
            Assert.Equal("p0", Ids(null, "nope"));
            Assert.Equal("p0", Ids("default"));
            Assert.Equal("p0,p2(sk_b)", Ids("blue"));
            Assert.Equal("p0,p1(sk_r)", Ids("sk_r"));
            Assert.Equal("p0,p1(sk_r),p2(sk_b)", Ids("sk_b", "red"));
            Assert.Equal("p0,p1(sk_r),p2(sk_b)", string.Join(",", DocumentLoader.FromJson(AtlasDoc.Replace(@"""perSkin"":true,", "")).Atlas.Pages.Select(p => p.Id + (p.Skin != null ? "(" + p.Skin + ")" : ""))));
            Assert.False(DocumentLoader.FromJson(AtlasDoc.Replace(@"""perSkin"":true,", "")).Atlas.PerSkin);
        }
    }
}

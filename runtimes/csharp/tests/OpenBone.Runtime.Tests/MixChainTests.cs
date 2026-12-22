using System;
using Xunit;

namespace OpenBone.Tests
{
    /// <summary>Cross-fade chains and eased cross-fades (mirrors packages/runtime/test/mix-chain.test.ts).</summary>
    public class MixChainTests
    {
        // Three poses of bone "b" (x = -100, 0, +100, rotation 0/90/180; "a" also keys only-a's y = 50), and a state
        // machine "sm" whose number input "to" jumps between them with 1 s transitions eased by EASE.
        const string Poses = @"{""format"":""openbone"",""version"":1,""name"":""poses"",""width"":800,""height"":600,""originX"":400,""originY"":450,""background"":null,""fps"":30,""images"":[],""skeleton"":{""bones"":[{""id"":""bone_cqsqj01"",""name"":""root"",""parent"":null,""length"":0,""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""shearX"":0,""shearY"":0,""inherit"":""normal""},{""id"":""bone_ie6ff02"",""name"":""b"",""parent"":""bone_cqsqj01"",""length"":50,""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""shearX"":0,""shearY"":0,""inherit"":""normal""},{""id"":""bone_1llb503"",""name"":""only-a"",""parent"":""bone_cqsqj01"",""length"":50,""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""shearX"":0,""shearY"":0,""inherit"":""normal""}],""slots"":[],""skins"":[{""id"":""skin_default"",""name"":""default"",""attachments"":{}}],""ik"":[],""transform"":[],""path"":[],""physics"":[]},""events"":[],""animations"":[{""id"":""anim_jbde804"",""name"":""a"",""duration"":1,""timelines"":[{""target"":""bone"",""id"":""bone_ie6ff02"",""property"":""x"",""keys"":[{""time"":0,""value"":-100,""curve"":""linear""}]},{""target"":""bone"",""id"":""bone_ie6ff02"",""property"":""rotation"",""keys"":[{""time"":0,""value"":0,""curve"":""linear""}]},{""target"":""bone"",""id"":""bone_1llb503"",""property"":""y"",""keys"":[{""time"":0,""value"":50,""curve"":""linear""}]}],""events"":[]},{""id"":""anim_040j605"",""name"":""b"",""duration"":1,""timelines"":[{""target"":""bone"",""id"":""bone_ie6ff02"",""property"":""x"",""keys"":[{""time"":0,""value"":0,""curve"":""linear""}]},{""target"":""bone"",""id"":""bone_ie6ff02"",""property"":""rotation"",""keys"":[{""time"":0,""value"":90,""curve"":""linear""}]}],""events"":[]},{""id"":""anim_9sgkc06"",""name"":""c"",""duration"":1,""timelines"":[{""target"":""bone"",""id"":""bone_ie6ff02"",""property"":""x"",""keys"":[{""time"":0,""value"":100,""curve"":""linear""}]},{""target"":""bone"",""id"":""bone_ie6ff02"",""property"":""rotation"",""keys"":[{""time"":0,""value"":180,""curve"":""linear""}]}],""events"":[]}],""stateMachines"":[{""id"":""sm_ugkpm07"",""name"":""sm"",""inputs"":[{""id"":""in_zcbmo08"",""name"":""to"",""type"":""number"",""default"":0}],""bindings"":[],""layers"":[{""id"":""sm_ugkpm07_layer1"",""name"":""Layer 1"",""entry"":""st_7bcny09"",""states"":[{""id"":""st_7bcny09"",""name"":""a"",""type"":""animation"",""animation"":""anim_jbde804"",""loop"":true,""speed"":1,""x"":160,""y"":80},{""id"":""st_upqjp0a"",""name"":""b"",""type"":""animation"",""animation"":""anim_040j605"",""loop"":true,""speed"":1,""x"":340,""y"":80},{""id"":""st_fmear0b"",""name"":""c"",""type"":""animation"",""animation"":""anim_9sgkc06"",""loop"":true,""speed"":1,""x"":520,""y"":80}],""transitions"":[{""id"":""tr_it4xt0c"",""from"":""@any"",""to"":""st_7bcny09"",""conditions"":[{""input"":""in_zcbmo08"",""op"":""=="",""value"":0}],""duration"":1,""curve"":[0.42,0,0.58,1],""exitTime"":null},{""id"":""tr_ospby0d"",""from"":""@any"",""to"":""st_upqjp0a"",""conditions"":[{""input"":""in_zcbmo08"",""op"":""=="",""value"":1}],""duration"":1,""curve"":[0.42,0,0.58,1],""exitTime"":null},{""id"":""tr_j3wnv0e"",""from"":""@any"",""to"":""st_fmear0b"",""conditions"":[{""input"":""in_zcbmo08"",""op"":""=="",""value"":2}],""duration"":1,""curve"":[0.42,0,0.58,1],""exitTime"":null}]}],""listeners"":[],""scripts"":[]}],""scripts"":[]}";
        static readonly Curve Ease = new Curve { Kind = CurveKind.Bezier, X1 = 0.42, Y1 = 0, X2 = 0.58, Y2 = 1 };

        static Document Doc(bool eased) => DocumentLoader.FromJson(eased ? Poses : Poses.Replace("\"curve\":[0.42,0,0.58,1],", ""));

        static double Pose(Skeleton sk, AnimationState st, string bone, Func<Bone, double> prop)
        {
            sk.SetToSetupPose();
            st.Apply();
            return prop(sk.FindBone(bone));
        }

        [Fact]
        public void InterruptingAFadeDoesNotJump()
        {
            var sk = new Skeleton(Doc(false));
            var st = new AnimationState(sk);
            st.SetAnimation(0, "a", true, 0);
            st.Update(0.1);
            st.SetAnimation(0, "b", true, 1);
            st.Update(0.5);
            double x = Pose(sk, st, "b", b => b.X), y = Pose(sk, st, "only-a", b => b.Y);
            Assert.Equal(-50, x, 6);
            Assert.Equal(25, y, 6);
            st.SetAnimation(0, "c", true, 1);
            Assert.Equal(x, Pose(sk, st, "b", b => b.X), 6);
            Assert.Equal(y, Pose(sk, st, "only-a", b => b.Y), 6);
            st.Update(0.25); // c at 0.25, a -> b at 0.75: x = 0.75 * (0.75 * 0 + 0.25 * -100) + 0.25 * 100
            Assert.Equal(6.25, Pose(sk, st, "b", b => b.X), 6);
            Assert.Equal(9.375, Pose(sk, st, "only-a", b => b.Y), 6);
            st.Update(1);
            Assert.Equal(100, Pose(sk, st, "b", b => b.X), 6);
            Assert.Equal(0, Pose(sk, st, "only-a", b => b.Y));
            Assert.Null(st.Tracks[0].MixingFrom);
        }

        [Fact]
        public void AnUninterruptedFadeIsAPlainCrossFade()
        {
            var sk = new Skeleton(Doc(false));
            var st = new AnimationState(sk);
            st.SetAnimation(0, "a", true, 0);
            st.Update(0.1);
            st.SetAnimation(0, "c", true, 1);
            st.Update(0.3);
            Assert.Equal(-100 + 200 * 0.3, Pose(sk, st, "b", b => b.X), 6);
            Assert.Equal(180 * 0.3, Pose(sk, st, "b", b => b.Rotation), 6);
        }

        [Fact]
        public void AStateMachineInterruptedMidFadeMovesSmoothly()
        {
            var inst = new OpenBoneInstance(Doc(false));
            var sm = inst.UseStateMachine("sm");
            const double dt = 1.0 / 120;
            inst.Advance(dt);
            sm.SetInput("to", 1.0);
            for (int i = 0; i < 60; i++) inst.Advance(dt);
            sm.SetInput("to", 2.0);
            double prev = inst.Skeleton.FindBone("b").X, maxJump = 0;
            for (int i = 0; i < 180; i++)
            {
                inst.Advance(dt);
                double x = inst.Skeleton.FindBone("b").X;
                maxJump = Math.Max(maxJump, Math.Abs(x - prev));
                prev = x;
            }
            Assert.True(maxJump < 2.5, $"jump of {maxJump}");
            Assert.Equal(100, prev, 6);
        }

        [Fact]
        public void TheFadeWeightFollowsTheCurve()
        {
            var sk = new Skeleton(Doc(false));
            var st = new AnimationState(sk);
            st.SetAnimation(0, "a", true, 0);
            st.Update(0.1);
            var e = st.SetAnimation(0, "c", true, 1, Ease);
            Assert.Same(Ease, e.MixCurve);
            st.Update(0.25);
            Assert.Equal(-100 + 200 * MathUtil.EvalCurve(Ease, 0.25), Pose(sk, st, "b", b => b.X), 6);
        }

        [Fact]
        public void ATransitionCurveEasesTheStateMachineFade()
        {
            var inst = new OpenBoneInstance(Doc(true));
            var sm = inst.UseStateMachine("sm");
            inst.Advance(0);
            sm.SetInput("to", 2.0);
            inst.Advance(0);
            inst.Advance(0.25);
            Assert.Equal(-100 + 200 * MathUtil.EvalCurve(Ease, 0.25), inst.Skeleton.FindBone("b").X, 6);
        }

        [Fact]
        public void AnOvershootingCurveIsClamped()
        {
            var sk = new Skeleton(Doc(false));
            var st = new AnimationState(sk);
            st.SetAnimation(0, "a", true, 0);
            st.Update(0.1);
            st.SetAnimation(0, "c", true, 1, new Curve { Kind = CurveKind.Bezier, X1 = 0.34, Y1 = 1.56, X2 = 0.64, Y2 = 1 });
            st.Update(0.6);
            Assert.True(Pose(sk, st, "b", b => b.X) <= 100 + 1e-9);
        }
    }
}

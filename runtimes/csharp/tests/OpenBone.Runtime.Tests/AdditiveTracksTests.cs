using System;
using System.IO;
using System.Linq;
using Xunit;

namespace OpenBone.Tests
{
    /// <summary>
    /// Additive animation tracks (runtime spec §6). layers: hip &gt; torso &gt; arm; walk keys hip x, torso and arm
    /// rotation; breathe keys torso rotation and scaleY, arm rotation and the chest colour; recoil keys torso rotation,
    /// hip x and the arm's inherit mode.
    /// </summary>
    public class AdditiveTracksTests
    {
        static Document Doc() => DocumentLoader.Load(File.ReadAllBytes(Path.Combine(Conformance.RepoRoot, "conformance", "fixtures", "layers.obone")));
        static readonly string[] Names = { "hip", "torso", "arm" };

        static double[] Pose(OpenBoneInstance inst) =>
            Names.Select(n => inst.Skeleton.FindBone(n)).SelectMany(b => new[] { b.X, b.Y, b.Rotation, b.ScaleX, b.ScaleY }).ToArray();

        static double[] Setup(OpenBoneInstance inst) =>
            Names.Select(n => inst.Skeleton.FindBone(n).Data).SelectMany(d => new[] { d.X, d.Y, d.Rotation, d.ScaleX, d.ScaleY }).ToArray();

        /// <summary>The pose one animation alone gives at <paramref name="t"/> seconds.</summary>
        static OpenBoneInstance Alone(string anim, double t)
        {
            var inst = new OpenBoneInstance(Doc());
            inst.Play(anim, true);
            inst.Advance(0);
            inst.Advance(t);
            return inst;
        }

        static void Close(double[] got, double[] want, int digits = 6)
        {
            Assert.Equal(want.Length, got.Length);
            for (int i = 0; i < got.Length; i++) Assert.Equal(want[i], got[i], digits);
        }

        [Fact]
        public void AddsTheChangeFromTheSetupPoseToTheTracksBelow()
        {
            var inst = new OpenBoneInstance(Doc());
            inst.AnimationState.SetAnimation(0, "walk", true, 0);
            inst.AnimationState.SetAnimation(1, "breathe", true, 0).Additive = true;
            inst.Advance(0);
            inst.Advance(0.4);
            var w = Pose(Alone("walk", 0.4));
            var breathe = Alone("breathe", 0.4);
            var b = Pose(breathe);
            var s = Setup(inst);
            Close(Pose(inst), w.Select((v, k) => v + (b[k] - s[k])).ToArray());
            // The chest colour is not additive: it blends in fully, as on any track.
            Assert.Equal(breathe.Skeleton.Slots[0].Color, inst.Skeleton.Slots[0].Color);
        }

        [Fact]
        public void AlphaScalesTheAddedChange()
        {
            OpenBoneInstance Run(double alpha)
            {
                var inst = new OpenBoneInstance(Doc());
                inst.AnimationState.SetAnimation(0, "walk", true, 0);
                var e = inst.AnimationState.SetAnimation(1, "breathe", true, 0);
                e.Additive = true;
                e.Alpha = alpha;
                inst.Advance(0);
                inst.Advance(0.6);
                return inst;
            }
            Bone Torso(OpenBoneInstance i) => i.Skeleton.FindBone("torso");
            var full = Run(1);
            var half = Run(0.5);
            var walk = Alone("walk", 0.6);
            Assert.Equal((Torso(full).Rotation - Torso(walk).Rotation) / 2, Torso(half).Rotation - Torso(walk).Rotation, 6);
            Assert.Equal((Torso(full).ScaleY - Torso(walk).ScaleY) / 2, Torso(half).ScaleY - Torso(walk).ScaleY, 6);
        }

        [Fact]
        public void OverNothingPosesLikeTheAnimationAlone()
        {
            var inst = new OpenBoneInstance(Doc());
            inst.AnimationState.SetAnimation(0, "breathe", true, 0).Additive = true;
            inst.Advance(0);
            inst.Advance(0.3);
            Close(Pose(inst), Pose(Alone("breathe", 0.3)));
        }

        [Fact]
        public void AFadeBetweenAdditiveEntriesEndsOnTheNewOneWithNoPop()
        {
            var inst = new OpenBoneInstance(Doc());
            inst.AnimationState.SetAnimation(0, "walk", true, 0);
            inst.AnimationState.SetAnimation(1, "breathe", true, 0).Additive = true;
            inst.Advance(0);
            inst.Advance(0.5);
            var before = Pose(inst);
            inst.AnimationState.SetAnimation(1, "recoil", false, 0.2).Additive = true;
            inst.Advance(0);
            Close(Pose(inst), before);
            inst.Advance(0.3);
            // Fade over: walk at 0.8 plus recoil's change at 0.3.
            var w = Pose(Alone("walk", 0.8));
            var r = Pose(Alone("recoil", 0.3));
            var s = Setup(inst);
            Close(Pose(inst), w.Select((v, k) => v + (r[k] - s[k])).ToArray(), 5);
        }

        [Fact]
        public void AnInheritKeySwitchesTheModeOnlyFromAHalfMixedEntry()
        {
            string At(double alpha)
            {
                var inst = new OpenBoneInstance(Doc());
                inst.AnimationState.SetAnimation(0, "walk", true, 0);
                var e = inst.AnimationState.SetAnimation(1, "recoil", false, 0);
                e.Additive = true;
                e.Alpha = alpha;
                inst.Advance(0);
                inst.Advance(0.2);
                return inst.Skeleton.FindBone("arm").Inherit;
            }
            Assert.Equal("noRotation", At(1));
            Assert.Equal("normal", At(0.4));
        }

        [Fact]
        public void IsKeptBySaveStateAndRestoreState()
        {
            var a = new OpenBoneInstance(Doc());
            a.AnimationState.SetAnimation(0, "walk", true, 0);
            a.AnimationState.SetAnimation(1, "breathe", true, 0).Additive = true;
            a.Advance(0);
            a.Advance(0.7);
            var st = a.SaveState().ToString();
            Assert.Contains("\"additive\":true", st);
            var b = new OpenBoneInstance(Doc());
            b.RestoreState(st);
            for (int i = 0; i < 30; i++)
            {
                a.Advance(1.0 / 60);
                b.Advance(1.0 / 60);
            }
            Assert.Equal(Pose(a), Pose(b));
        }

        [Fact]
        public void RootMotionLeavesAdditiveEntriesOut()
        {
            // recoil keys hip x: played normally it moves the game object, added on top it doesn't.
            double Moved(bool additive)
            {
                var inst = new OpenBoneInstance(Doc());
                var rm = new RootMotion(inst.Skeleton, "hip") { Y = false };
                inst.Skeleton.RootMotion = rm;
                inst.AnimationState.SetAnimation(0, "recoil", false, 0).Additive = additive;
                inst.Advance(0);
                inst.Advance(0.2);
                return Math.Abs(rm.Take().X);
            }
            Assert.True(Moved(false) > 1e-6);
            Assert.Equal(0, Moved(true));
        }
    }
}

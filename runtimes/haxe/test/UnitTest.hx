import openbone.Animations;
import openbone.AudioDirector;
import openbone.Earcut;
import openbone.JsNum;
import openbone.Json;
import openbone.MathUtil;
import openbone.OpenBoneInstance;
import openbone.ParticleEmitter;
import openbone.Template;
import openbone.data.DocumentLoader;
import openbone.data.Model;
import openbone.AnimationState;
import openbone.Bone;
import openbone.Skeleton;

/** Porting traps from docs/runtime-spec.md §12 that the suite only covers indirectly. Run from runtimes/haxe. */
class UnitTest {
	static var checks = 0;
	static var failures:Array<String> = [];

	static function main() {
		jsNumberStrings();
		templates();
		rngMatchesMulberry32();
		earcutSquareAndConcave();
		angles();
		binaryDocumentsDecodeLikeTypeScript();
		documentFonts();
		textureFilter();
		setMuteOverridesTheDocumentMix();
		crossFadeChains();
		easedCrossFades();
		meshVertexColors();
		skinKeysAndFades();
		for (f in failures)
			Platform.println("  FAIL " + f);
		Platform.println("Haxe (" + Platform.target() + ") unit tests: " + (checks - failures.length) + "/" + checks + " passed");
		Platform.exit(failures.length > 0 ? 1 : 0);
	}

	static function eq(what:String, got:Dynamic, want:Dynamic):Void {
		checks++;
		var same = got == want || (JsNum.isNum(got) && JsNum.isNum(want) && (got : Float) == (want : Float));
		if (!same)
			failures.push(what + ": got " + Std.string(got) + " expected " + Std.string(want));
	}

	static function near(what:String, got:Float, want:Float, tol = 1e-6):Void {
		checks++;
		if (!(Math.abs(got - want) <= tol))
			failures.push(what + ": got " + got + " expected " + want);
	}

	static function ok(what:String, cond:Bool):Void {
		checks++;
		if (!cond)
			failures.push(what);
	}

	// Three poses of bone "b" (x = -100, 0, +100, rotation 0/90/180; "a" also keys only-a's y = 50), and a state machine
	// "sm" whose number input "to" jumps between them with 1 s transitions eased by EASE (packages/runtime/test/mix-chain.test.ts).
	static final POSES = "{\"format\":\"openbone\",\"version\":1,\"name\":\"poses\",\"width\":800,\"height\":600,\"originX\":400,\"originY\":450,\"background\":null,\"fps\":30,\"images\":[],\"skeleton\":{\"bones\":[{\"id\":\"bone_cqsqj01\",\"name\":\"root\",\"parent\":null,\"length\":0,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"},{\"id\":\"bone_ie6ff02\",\"name\":\"b\",\"parent\":\"bone_cqsqj01\",\"length\":50,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"},{\"id\":\"bone_1llb503\",\"name\":\"only-a\",\"parent\":\"bone_cqsqj01\",\"length\":50,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"}],\"slots\":[],\"skins\":[{\"id\":\"skin_default\",\"name\":\"default\",\"attachments\":{}}],\"ik\":[],\"transform\":[],\"path\":[],\"physics\":[]},\"events\":[],\"animations\":[{\"id\":\"anim_jbde804\",\"name\":\"a\",\"duration\":1,\"timelines\":[{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"x\",\"keys\":[{\"time\":0,\"value\":-100,\"curve\":\"linear\"}]},{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"rotation\",\"keys\":[{\"time\":0,\"value\":0,\"curve\":\"linear\"}]},{\"target\":\"bone\",\"id\":\"bone_1llb503\",\"property\":\"y\",\"keys\":[{\"time\":0,\"value\":50,\"curve\":\"linear\"}]}],\"events\":[]},{\"id\":\"anim_040j605\",\"name\":\"b\",\"duration\":1,\"timelines\":[{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"x\",\"keys\":[{\"time\":0,\"value\":0,\"curve\":\"linear\"}]},{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"rotation\",\"keys\":[{\"time\":0,\"value\":90,\"curve\":\"linear\"}]}],\"events\":[]},{\"id\":\"anim_9sgkc06\",\"name\":\"c\",\"duration\":1,\"timelines\":[{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"x\",\"keys\":[{\"time\":0,\"value\":100,\"curve\":\"linear\"}]},{\"target\":\"bone\",\"id\":\"bone_ie6ff02\",\"property\":\"rotation\",\"keys\":[{\"time\":0,\"value\":180,\"curve\":\"linear\"}]}],\"events\":[]}],\"stateMachines\":[{\"id\":\"sm_ugkpm07\",\"name\":\"sm\",\"inputs\":[{\"id\":\"in_zcbmo08\",\"name\":\"to\",\"type\":\"number\",\"default\":0}],\"bindings\":[],\"layers\":[{\"id\":\"sm_ugkpm07_layer1\",\"name\":\"Layer 1\",\"entry\":\"st_7bcny09\",\"states\":[{\"id\":\"st_7bcny09\",\"name\":\"a\",\"type\":\"animation\",\"animation\":\"anim_jbde804\",\"loop\":true,\"speed\":1,\"x\":160,\"y\":80},{\"id\":\"st_upqjp0a\",\"name\":\"b\",\"type\":\"animation\",\"animation\":\"anim_040j605\",\"loop\":true,\"speed\":1,\"x\":340,\"y\":80},{\"id\":\"st_fmear0b\",\"name\":\"c\",\"type\":\"animation\",\"animation\":\"anim_9sgkc06\",\"loop\":true,\"speed\":1,\"x\":520,\"y\":80}],\"transitions\":[{\"id\":\"tr_it4xt0c\",\"from\":\"@any\",\"to\":\"st_7bcny09\",\"conditions\":[{\"input\":\"in_zcbmo08\",\"op\":\"==\",\"value\":0}],\"duration\":1,\"curve\":[0.42,0,0.58,1],\"exitTime\":null},{\"id\":\"tr_ospby0d\",\"from\":\"@any\",\"to\":\"st_upqjp0a\",\"conditions\":[{\"input\":\"in_zcbmo08\",\"op\":\"==\",\"value\":1}],\"duration\":1,\"curve\":[0.42,0,0.58,1],\"exitTime\":null},{\"id\":\"tr_j3wnv0e\",\"from\":\"@any\",\"to\":\"st_fmear0b\",\"conditions\":[{\"input\":\"in_zcbmo08\",\"op\":\"==\",\"value\":2}],\"duration\":1,\"curve\":[0.42,0,0.58,1],\"exitTime\":null}]}],\"listeners\":[],\"scripts\":[]}],\"scripts\":[]}";
	static final EASE = Curve.makeBezier(0.42, 0, 0.58, 1);

	static function poses(eased:Bool):OpenBoneDocument {
		return DocumentLoader.fromJson(eased ? POSES : StringTools.replace(POSES, "\"curve\":[0.42,0,0.58,1],", ""));
	}

	static function posed(sk:Skeleton, st:AnimationState, bone:String, prop:Bone->Float):Float {
		sk.setToSetupPose();
		st.apply();
		return prop(sk.findBone(bone));
	}

	static function crossFadeChains() {
		// AnimationState: a -> b interrupted half-way by c doesn't jump.
		var sk = new Skeleton(poses(false));
		var st = new AnimationState(sk);
		var anim = sk.doc.findAnimation;
		st.setAnimationData(0, anim("a"), true, 0);
		st.update(0.1);
		st.setAnimationData(0, anim("b"), true, 1);
		st.update(0.5);
		var x = posed(sk, st, "b", b -> b.x), y = posed(sk, st, "only-a", b -> b.y);
		near("chain: a->b half-way x", x, -50);
		near("chain: a->b half-way only-a y", y, 25);
		st.setAnimationData(0, anim("c"), true, 1);
		near("chain: interrupting doesn't move x", posed(sk, st, "b", b -> b.x), x);
		near("chain: interrupting doesn't move y", posed(sk, st, "only-a", b -> b.y), y);
		st.update(0.25); // c at 0.25, a -> b at 0.75: x = 0.75 * (0.75 * 0 + 0.25 * -100) + 0.25 * 100
		near("chain: c at 0.25 over a->b at 0.75", posed(sk, st, "b", b -> b.x), 6.25);
		near("chain: only-a's share", posed(sk, st, "only-a", b -> b.y), 9.375);
		st.update(1);
		near("chain: c's fade over", posed(sk, st, "b", b -> b.x), 100);
		near("chain: only-a back to setup", posed(sk, st, "only-a", b -> b.y), 0);
		ok("chain: released after the fade", st.tracks[0].mixingFrom == null);

		// An uninterrupted fade is the plain cross-fade it always was.
		sk = new Skeleton(poses(false));
		st = new AnimationState(sk);
		st.setAnimationData(0, sk.doc.findAnimation("a"), true, 0);
		st.update(0.1);
		st.setAnimationData(0, sk.doc.findAnimation("c"), true, 1);
		st.update(0.3);
		near("plain fade x", posed(sk, st, "b", b -> b.x), -100 + 200 * 0.3);
		near("plain fade rotation", posed(sk, st, "b", b -> b.rotation), 180 * 0.3);

		// A state machine interrupted mid-fade moves smoothly.
		var inst = new OpenBoneInstance(poses(false));
		var sm = inst.useStateMachine("sm");
		var dt = 1.0 / 120;
		inst.advance(dt);
		sm.setInput("to", 1.0);
		for (i in 0...60)
			inst.advance(dt);
		sm.setInput("to", 2.0);
		var prev = inst.skeleton.findBone("b").x, maxJump = 0.0;
		for (i in 0...180) {
			inst.advance(dt);
			var bx = inst.skeleton.findBone("b").x;
			maxJump = Math.max(maxJump, Math.abs(bx - prev));
			prev = bx;
		}
		ok("state machine chain: jump of " + maxJump, maxJump < 2.5);
		near("state machine chain settles on c", prev, 100);
	}

	static function easedCrossFades() {
		// AnimationState: the fade weight follows the curve.
		var sk = new Skeleton(poses(false));
		var st = new AnimationState(sk);
		st.setAnimationData(0, sk.doc.findAnimation("a"), true, 0);
		st.update(0.1);
		var e = st.setAnimationData(0, sk.doc.findAnimation("c"), true, 1, EASE);
		ok("eased: mixCurve kept", e.mixCurve == EASE);
		st.update(0.25);
		near("eased AnimationState fade", posed(sk, st, "b", b -> b.x), -100 + 200 * EASE.apply(0.25));

		// A transition's curve eases the state machine's fade.
		var inst = new OpenBoneInstance(poses(true));
		var sm = inst.useStateMachine("sm");
		inst.advance(0);
		sm.setInput("to", 2.0);
		inst.advance(0);
		inst.advance(0.25);
		near("eased transition", inst.skeleton.findBone("b").x, -100 + 200 * EASE.apply(0.25));

		// An overshooting curve is clamped to the two poses.
		sk = new Skeleton(poses(false));
		st = new AnimationState(sk);
		st.setAnimationData(0, sk.doc.findAnimation("a"), true, 0);
		st.update(0.1);
		st.setAnimationData(0, sk.doc.findAnimation("c"), true, 1, Curve.makeBezier(0.34, 1.56, 0.64, 1));
		st.update(0.6);
		ok("overshooting curve clamped", posed(sk, st, "b", b -> b.x) <= 100 + 1e-9);
	}

	// Slot "a" (#ff8040) holds a mesh (#ffffff80) with three vertex colours; slot "b" a mesh with two for three vertices.
	static final VERTEX_COLORS = "{\"format\":\"openbone\",\"version\":1,\"name\":\"vc\",\"width\":100,\"height\":100,\"originX\":0,\"originY\":0,\"background\":null,\"fps\":30,\"images\":[{\"id\":\"img\",\"name\":\"img\",\"src\":\"\",\"width\":10,\"height\":10}],\"skeleton\":{\"bones\":[{\"id\":\"b\",\"name\":\"root\",\"parent\":null,\"length\":0,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"}],\"slots\":[{\"id\":\"s1\",\"name\":\"a\",\"bone\":\"b\",\"color\":\"#ff8040\",\"attachment\":\"m\",\"blend\":\"normal\"},{\"id\":\"s2\",\"name\":\"b\",\"bone\":\"b\",\"color\":\"#ffffff\",\"attachment\":\"m\",\"blend\":\"normal\"}],\"skins\":[{\"id\":\"skin_default\",\"name\":\"default\",\"attachments\":{\"s1\":{\"m\":{\"type\":\"mesh\",\"name\":\"m\",\"image\":\"img\",\"vertices\":[0,0,10,0,0,10],\"uvs\":[0,0,1,0,0,1],\"triangles\":[0,1,2],\"hull\":3,\"color\":\"#ffffff80\",\"colors\":[\"#f00\",\"#00ff0080\",\"#0000ffff\"]}},\"s2\":{\"m\":{\"type\":\"mesh\",\"name\":\"m\",\"image\":\"img\",\"vertices\":[0,0,10,0,0,10],\"uvs\":[0,0,1,0,0,1],\"triangles\":[0,1,2],\"hull\":3,\"color\":\"#ffffff\",\"colors\":[\"#f00\",\"#0f0\"]}}}}],\"ik\":[],\"transform\":[],\"path\":[],\"physics\":[]},\"events\":[],\"animations\":[],\"stateMachines\":[],\"scripts\":[]}";

	static function meshVertexColors() {
		// Parsed per vertex and multiplied by the slot × attachment tint; a wrong count is ignored.
		var doc = DocumentLoader.fromJson(VERTEX_COLORS);
		var mesh:MeshAttachment = cast doc.defaultSkin().get("s1", "m");
		eq("vertex colours: parsed", mesh.colors.join(","), "#f00,#00ff0080,#0000ffff");
		var sk = new Skeleton(doc);
		sk.updateWorldTransform();
		var items = sk.drawList();
		eq("vertex colours: items", items.length, 2);
		var h = 128 / 255, q = 64 / 255;
		var tint = [1, h, q, h];
		for (k in 0...4)
			near("vertex colours: color " + k, items[0].color[k], tint[k]);
		var want = [1, 0, 0, h, 0, h, 0, h * h, 0, 0, q, h];
		eq("vertex colours: count", items[0].colors == null ? -1 : items[0].colors.length, 12);
		if (items[0].colors != null)
			for (k in 0...12)
				near("vertex colours: colors " + k, items[0].colors[k], want[k]);
		ok("vertex colours: wrong count ignored", items[1].colors == null);
	}

	// Skin keys and attachment fades (mirrors packages/runtime/test/skin-keys-fades.test.ts): a head slot with a region in
	// the default skin and another in skin "armor"; an eyes slot (alpha 128/255) with two regions. Animations: "skins"
	// keys armor then null (and has an unknown timeline target), "fade" fades eyes -> shut at 1 over 0.4 s, "first" has a
	// first key with a fade and a fade to nothing, "appear" fades in from nothing.
	static final SKIN_FADES = "{\"format\":\"openbone\",\"version\":1,\"name\":\"skins\",\"width\":800,\"height\":600,\"originX\":400,\"originY\":450,\"background\":null,\"fps\":30,\"images\":[{\"id\":\"img_face\",\"name\":\"face\",\"src\":\"data:,\",\"width\":20,\"height\":20},{\"id\":\"img_helmet\",\"name\":\"helmet\",\"src\":\"data:,\",\"width\":20,\"height\":20},{\"id\":\"img_eyes\",\"name\":\"eyes\",\"src\":\"data:,\",\"width\":20,\"height\":20},{\"id\":\"img_shut\",\"name\":\"shut\",\"src\":\"data:,\",\"width\":20,\"height\":20}],\"skeleton\":{\"bones\":[{\"id\":\"bone_root\",\"name\":\"root\",\"parent\":null,\"length\":0,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"},{\"id\":\"bone_head\",\"name\":\"head\",\"parent\":\"bone_root\",\"length\":40,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"}],\"slots\":[{\"id\":\"slot_head\",\"name\":\"head\",\"bone\":\"bone_head\",\"color\":\"#ffffff\",\"attachment\":\"head\",\"blend\":\"normal\"},{\"id\":\"slot_eyes\",\"name\":\"eyes\",\"bone\":\"bone_head\",\"color\":\"#ffffff80\",\"attachment\":\"eyes\",\"blend\":\"normal\"}],\"skins\":[{\"id\":\"skin_default\",\"name\":\"default\",\"attachments\":{\"slot_head\":{\"head\":{\"type\":\"region\",\"name\":\"head\",\"image\":\"img_face\",\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"width\":20,\"height\":20,\"color\":\"#ffffff\"}},\"slot_eyes\":{\"eyes\":{\"type\":\"region\",\"name\":\"eyes\",\"image\":\"img_eyes\",\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"width\":20,\"height\":20,\"color\":\"#ffffff\"},\"shut\":{\"type\":\"region\",\"name\":\"shut\",\"image\":\"img_shut\",\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"width\":20,\"height\":20,\"color\":\"#ffffff\"}}}},{\"id\":\"skin_armor\",\"name\":\"armor\",\"attachments\":{\"slot_head\":{\"head\":{\"type\":\"region\",\"name\":\"head\",\"image\":\"img_helmet\",\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"width\":20,\"height\":20,\"color\":\"#ffffff\"}}}}],\"ik\":[],\"transform\":[],\"path\":[],\"physics\":[]},\"events\":[],\"animations\":[{\"id\":\"anim_skins\",\"name\":\"skins\",\"duration\":2,\"timelines\":[{\"target\":\"skin\",\"id\":\"skeleton\",\"property\":\"skin\",\"keys\":[{\"time\":0.5,\"value\":\"skin_armor\",\"curve\":\"linear\"},{\"time\":1,\"value\":null,\"curve\":\"linear\"}]},{\"target\":\"future\",\"id\":\"x\",\"property\":\"y\",\"keys\":[{\"time\":0,\"value\":1}]}],\"events\":[]},{\"id\":\"anim_fade\",\"name\":\"fade\",\"duration\":2,\"timelines\":[{\"target\":\"slot\",\"id\":\"slot_eyes\",\"property\":\"attachment\",\"keys\":[{\"time\":0,\"value\":\"eyes\",\"curve\":\"linear\"},{\"time\":1,\"value\":\"shut\",\"curve\":\"linear\",\"fade\":0.4}]}],\"events\":[]},{\"id\":\"anim_first\",\"name\":\"first\",\"duration\":2,\"timelines\":[{\"target\":\"slot\",\"id\":\"slot_eyes\",\"property\":\"attachment\",\"keys\":[{\"time\":0.5,\"value\":\"shut\",\"curve\":\"linear\",\"fade\":0.5},{\"time\":1.5,\"value\":null,\"curve\":\"linear\",\"fade\":0.2}]}],\"events\":[]},{\"id\":\"anim_appear\",\"name\":\"appear\",\"duration\":2,\"timelines\":[{\"target\":\"slot\",\"id\":\"slot_eyes\",\"property\":\"attachment\",\"keys\":[{\"time\":0,\"value\":null,\"curve\":\"linear\"},{\"time\":1,\"value\":\"shut\",\"curve\":\"linear\",\"fade\":0.4}]}],\"events\":[]}],\"stateMachines\":[],\"scripts\":[]}";

	static function skinKeysAndFades() {
		var doc = DocumentLoader.fromJson(SKIN_FADES);
		var sk = new Skeleton(doc);
		// Pose at t like a frame does: "image:alpha" per eyes item (alphas relative to the slot's 128/255), image for others.
		function pose(anim:Int, t:Float):String {
			sk.setToSetupPose();
			Animations.apply(sk, doc.animations[anim], t, 1);
			sk.updateWorldTransform();
			var out = "";
			for (d in sk.drawList()) {
				var image = (cast d.attachment : RegionAttachment).image;
				out += d.slot.name() == "eyes" ? image + ":" + JsNum.toString(Math.round(d.color[3] * 255 / 128 * 1000) / 1000) + ";" : image + ";";
			}
			return out;
		}
		function skinId()
			return sk.skin == null ? "none" : sk.skin.id;
		// Skin keys: switch at keys, null is the game's skin, and the setup pose puts it back.
		eq("skin key: armor", pose(0, 0.7), "img_helmet;img_eyes:1;");
		eq("skin key: current skin", skinId(), "skin_armor");
		eq("skin key: null", pose(0, 1.2), "img_face;img_eyes:1;");
		pose(0, 0.7);
		sk.setToSetupPose();
		eq("skin key: setup pose", skinId(), "none");
		sk.setSkin("armor");
		eq("skin key: null is the game's skin", pose(0, 1.2), "img_helmet;img_eyes:1;");
		sk.setToSetupPose();
		eq("skin key: setup pose keeps the game's skin", skinId(), "skin_armor");
		sk.setSkin(null);
		// Fades: p = 0.25 old at full and new at 0.5, p = 0.75 the other way round.
		eq("fade: parsed", doc.animations[1].timelines[0].keys[1].fade, 0.4);
		eq("fade: before", pose(1, 0.9), "img_face;img_eyes:1;");
		eq("fade: p=0.25", pose(1, 1.1), "img_face;img_eyes:1;img_shut:0.5;");
		eq("fade: p=0.75", pose(1, 1.3), "img_face;img_eyes:0.5;img_shut:1;");
		eq("fade: after", pose(1, 1.5), "img_face;img_shut:1;");
		near("fade: slot colour untouched", sk.slots[1].color[3], 128 / 255);
		// A first key with a fade: the slot keeps what it shows before it, fades from it, and fades out to nothing (1 - p).
		eq("fade: before a first key", pose(2, 0.2), "img_face;img_eyes:1;");
		eq("fade: from the setup attachment", pose(2, 0.625), "img_face;img_eyes:1;img_shut:0.5;");
		eq("fade: to nothing", pose(2, 1.6), "img_face;img_shut:0.5;");
		eq("fade: done", pose(2, 1.8), "img_face;");
		// Fading in from nothing: only the new side, at p.
		eq("fade in: before", pose(3, 0.9), "img_face;");
		eq("fade in: p=0.25", pose(3, 1.1), "img_face;img_shut:0.25;");
		eq("fade in: after", pose(3, 1.5), "img_face;img_shut:1;");
	}

	static function jsNumberStrings() {
		eq("String(0.1)", JsNum.toString(0.1), "0.1");
		eq("String(0.1+0.2)", JsNum.toString(0.1 + 0.2), "0.30000000000000004");
		eq("String(1e21)", JsNum.toString(1e21), "1e+21");
		eq("String(123456789012345678901)", JsNum.toString(123456789012345678901.0), "123456789012345680000");
		eq("String(1e-7)", JsNum.toString(1e-7), "1e-7");
		eq("String(1e-6)", JsNum.toString(1e-6), "0.000001");
		eq("String(-2.5)", JsNum.toString(-2.5), "-2.5");
		eq("String(5e-324)", JsNum.toString(5e-324), "5e-324");
		eq("(2.5).toFixed(0)", JsNum.toFixed(2.5, 0), "3");
		eq("(1.005+1e-12).toFixed(2)", JsNum.toFixed(1.005 + 1e-12, 2), "1.01");
		eq("(1.005).toFixed(2)", JsNum.toFixed(1.005, 2), "1.00"); // 1.005 is 1.00499999… in binary
		eq("(-0.0001).toFixed(2)", JsNum.toFixed(-0.0001, 2), "-0.00");
		eq("(0.035).toFixed(2)", JsNum.toFixed(0.035, 2), "0.04");
		eq("Number(f32(0.42).toPrecision(7))", JsNum.roundPrecision(JsNum.f32(0.42), 7), 0.42);
		eq("fround(0.1)", JsNum.f32(0.1), 0.10000000149011612);
		eq("fround(16777217)", JsNum.f32(16777217), 16777216);
		eq("fround(16777219)", JsNum.f32(16777219), 16777220); // tie to even
		eq("fround(3.5e38)", JsNum.f32(3.5e38), Math.POSITIVE_INFINITY);
		eq("float bits 0x3f800001", JsNum.floatFromBits(0x3f800001), 1.0000001192092896);
		eq("Number('0x1f')", JsNum.parse("0x1f"), 31);
		eq("Number(' 12 ')", JsNum.parse(" 12 "), 12);
		eq("Number('1e')", Math.isNaN(JsNum.parse("1e")), true);
		eq("Number('')", JsNum.parse(""), 0);
		eq("Math.round(-2.5)", JsNum.round(-2.5), -2);
	}

	static function templates() {
		var v = new Map<String, Dynamic>();
		v.set("m", 2.349);
		v.set("n", 12345.5);
		v.set("s", "hi");
		v.set("b", true);
		var get = (k:String) -> v.get(k);
		eq("{m:0.00}x", Template.format("{m:0.00}x", get), "2.35x");
		eq("{n:$#,##0.00}", Template.format("{n:$#,##0.00}", get), "$12,345.50");
		eq("{m:+0%}", Template.format("{m:+0%}", get), "+235%");
		eq("plain values", Template.format("{s} {b} {missing} {{", get), "hi true {missing} {");
		eq("}} and {a:{", Template.format("}} {m:{x} }", get), "} {m:{x} }");
		eq("#.##", Template.formatNumber(0.349, "#.##"), ".35");
		eq("#,##0 of a million", Template.formatNumber(1234567.891, "#,##0"), "1,234,568");
		eq("-0.00 sign", Template.formatNumber(-0.001, "0.00"), "0.00");
		eq("no digits pattern", Template.formatNumber(5, "abc"), "5abc");
		eq("plain(1/3)", Template.plain(1.0 / 3), "0.333333");
	}

	static function rngMatchesMulberry32() {
		// Values printed by the TypeScript Rng(1) / hashString.
		var r = new Rng(1);
		eq("rng 1", r.next(), 0.6270739405881613);
		eq("rng 2", r.next(), 0.002735721180215478);
		var h = ParticleEmitter.hashString("fx");
		eq("fnv1a fx", h < 0 ? h + 4294967296.0 : h, 0x4d22c733);
		eq("ToInt32(2^32 + 5)", ParticleEmitter.toInt32(4294967301.0), 5);
		eq("ToInt32(-1.5)", ParticleEmitter.toInt32(-1.5), -1);
	}

	static function earcutSquareAndConcave() {
		eq("earcut square", Json.stringify(Earcut.triangulate([0, 0, 10, 0, 10, 10, 0, 10])), "[2,3,0,2,0,1]");
		eq("earcut quad", Json.stringify(Earcut.triangulate([10, 0, 0, 50, 60, 60, 70, 10])), "[1,0,3,1,3,2]");
	}

	static function angles() {
		eq("wrapDeg(540)", MathUtil.wrapDeg(540), 180);
		eq("wrapDeg(-180)", MathUtil.wrapDeg(-180), 180);
		eq("wrapDeg(-190)", MathUtil.wrapDeg(-190), 170);
		eq("parseHex(#f80)", Json.stringify(MathUtil.parseHex("#f80")), Json.stringify([1, 136 / 255, 0, 1]));
	}

	/** .obonb decoding (float32 → 7 significant digits) matches deserializeBinary in the TypeScript core. */
	static function binaryDocumentsDecodeLikeTypeScript() {
		for (name in ["transforms", "walker"]) {
			var bytes = Platform.readBytes("test/data/" + name + ".obonb");
			var mine:Dynamic = DocumentLoader.decodeBinary(bytes);
			var ts:Dynamic = Json.parse(Platform.readText("test/data/" + name + ".decoded.json"));
			var n = sameTree(name, mine, ts);
			eq(name + " values compared > 100", n > 100, true);
			var doc = DocumentLoader.load(bytes);
			var inst = new OpenBoneInstance(doc);
			inst.play(doc.animations[0].name, true);
			for (i in 0...30)
				inst.advance(1 / 60.0);
			eq(name + " draws", inst.drawList().length > 0, true);
		}
	}

	/** Document fonts load from .obone and .obonb alike, and match by family (any case) and closest weight. */
	static function documentFonts() {
		for (file in ["fonts.obone", "fonts.obonb"]) {
			var doc = DocumentLoader.load(Platform.readBytes("test/data/" + file));
			eq(file + " fonts", doc.fonts.length, 3);
			var regular = doc.fonts[0], bold = doc.fonts[1], light = doc.fonts[2];
			eq(file + " id", regular.id, "f1");
			eq(file + " name", regular.name, "Brand Regular");
			eq(file + " family", regular.family, "Brand Sans");
			eq(file + " data src", regular.src, "data:font/ttf;base64,AAEAAAALAIAAAwAw");
			eq(file + " default weight", regular.weight, 400);
			eq(file + " default style", regular.style, "normal");
			eq(file + " path src", bold.src, "fonts/BrandSans-Bold.ttf");
			eq(file + " weight", bold.weight, 700);
			eq(file + " italic weight", light.weight, 300);
			eq(file + " style", light.style, "italic");
			eq(file + " match 400", doc.findFont("brand sans", 400) == regular, true);
			eq(file + " match 500", doc.findFont(" BRAND SANS ", 500) == regular, true);
			eq(file + " match 600", doc.findFont("Brand Sans", 600) == bold, true);
			eq(file + " match 900", doc.findFont("Brand Sans", 900) == bold, true);
			eq(file + " match 100", doc.findFont("Brand Sans", 100) == light, true);
			eq(file + " other family", doc.findFont("Georgia", 400) == null, true);
		}
		eq("no fonts", DocumentLoader.fromJson('{"format":"openbone","version":1}').fonts.length, 0);
	}

	static function textureDoc(extra:String, atlas:String) {
		return DocumentLoader.fromJson('{"format":"openbone","version":1,"name":"t","width":8,"height":8,"originX":0,"originY":0,"background":null,"fps":30'
			+ extra
			+ ',"images":[{"id":"img","name":"a","src":"a.png","width":4,"height":4}]'
			+ ',"atlas":{"pages":[{"id":"pg","name":"p","src":"p.png","width":8,"height":8}],"regions":[]'
			+ atlas
			+ '},"skeleton":{"bones":[],"slots":[],"skins":[]},"animations":[],"stateMachines":[]}');
	}

	/** textureFilter: "nearest" covers images and atlas pages; an atlas's own filters win for its pages. */
	static function textureFilter() {
		var smooth = textureDoc("", "");
		eq("absent textureFilter", smooth.textureFilter, "linear");
		eq("absent: image smooth", smooth.textureSampling("img").nearest, false);
		eq("absent: page smooth", smooth.textureSampling("pg").nearest, false);
		var pixel = textureDoc(',"textureFilter":"nearest"', "");
		eq("nearest textureFilter", pixel.textureFilter, "nearest");
		eq("nearest: image", pixel.textureSampling("img").nearest, true);
		eq("nearest: page", pixel.textureSampling("pg").nearest, true);
		eq("nearest: page min", pixel.textureSampling("pg").min, "nearest");
		var own = textureDoc(',"textureFilter":"nearest"', ',"filterMin":"mipmapLinearLinear","filterMag":"linear","wrapX":"repeat"');
		eq("atlas filterMin", own.atlas.filterMin, "mipmapLinearLinear");
		eq("atlas filters: page smooth", own.textureSampling("pg").nearest, false);
		eq("atlas filters: mipmaps", own.textureSampling("pg").mipmaps, true);
		eq("atlas filters: wrapX", own.textureSampling("pg").wrapX, "repeat");
		eq("atlas filters: wrapY", own.textureSampling("pg").wrapY, "clamp");
		eq("atlas filters: image nearest", own.textureSampling("img").nearest, true);
		eq("wrap only: nearest", textureDoc(',"textureFilter":"nearest"', ',"wrapY":"repeat"').textureSampling("pg").nearest, true);
		var magOnly = textureDoc("", ',"filterMag":"nearest"');
		eq("filterMag nearest: page", magOnly.textureSampling("pg").nearest, true);
		eq("filterMag nearest: min", magOnly.textureSampling("pg").min, "linear");
		eq("filterMag nearest: image", magOnly.textureSampling("img").nearest, false);
	}

	/** setMute listener actions: parsing (null bus = master, missing muted = toggle) and AudioDirector overrides. */
	static function setMuteOverridesTheDocumentMix() {
		var doc = DocumentLoader.fromJson('{"format":"openbone","version":1,"skeleton":{"bones":[],"slots":[]},'
			+ '"audio":{"master":1,"muted":false,"assets":[],"sounds":[],"buses":[{"id":"bus_a","name":"A","volume":0.5,"muted":true}]},'
			+ '"stateMachines":[{"id":"sm","name":"sm","inputs":[],"layers":[],"listeners":[{"id":"l","name":"l","event":"click","actions":['
			+ '{"type":"setMute","bus":"bus_a","muted":false},{"type":"setMute","bus":null,"muted":"toggle"},{"type":"setMute"},{"type":"futureThing"}]}]}]}');
		var acts = doc.stateMachines[0].listeners[0].actions;
		eq("setMute actions parsed", acts.length, 4);
		eq("setMute bus", acts[0].bus, "bus_a");
		eq("setMute muted false", acts[0].muted, false);
		eq("setMute null bus = master", acts[1].bus, null);
		eq("setMute \"toggle\" = null", acts[1].muted, null);
		eq("setMute missing muted = null", acts[2].muted, null);
		eq("unknown action kept as its type", acts[3].type, "futureThing");
		var got:Array<String> = [];
		var dir = new AudioDirector(doc, c -> got.push(Json.stringify(c.toObject())));
		eq("document-muted bus", dir.isMuted("bus_a"), true);
		eq("master from document", dir.isMuted(null), false);
		eq("unknown bus", dir.isMuted("nope"), false);
		eq("toggle a document-muted bus", dir.setMute("bus_a", null), false);
		eq("override wins", dir.isMuted("bus_a"), false);
		eq("mute master", dir.setMute(null, true), true);
		eq("toggle master", dir.setMute(null, null), false);
		eq("mix commands", got.join(","),
			'{"type":"mix","bus":"bus_a","muted":false},{"type":"mix","bus":null,"muted":true},{"type":"mix","bus":null,"muted":false}');
	}

	static function sameTree(path:String, mine:Dynamic, ts:Dynamic):Int {
		if (Std.isOfType(mine, JObject)) {
			var m:JObject = mine;
			if (!Std.isOfType(ts, JObject)) {
				eq(path + " object", false, true);
				return 0;
			}
			var t:JObject = ts;
			var n = 0;
			for (k in m.keys) {
				if (!t.exists(k)) {
					eq(path + "." + k + " present in TypeScript decode", false, true);
					continue;
				}
				n += sameTree(path + "." + k, m.get(k), t.get(k));
			}
			return n;
		}
		if (Std.isOfType(mine, Array)) {
			var m:Array<Dynamic> = mine, t:Array<Dynamic> = ts;
			if (m.length != t.length) {
				eq(path + " length", m.length, t.length);
				return 0;
			}
			var n = 0;
			for (i in 0...m.length)
				n += sameTree(path + "[" + i + "]", m[i], t[i]);
			return n;
		}
		checks++;
		var same = mine == ts || (JsNum.isNum(mine) && JsNum.isNum(ts) && (mine : Float) == (ts : Float));
		if (!same)
			failures.push(path + ": got " + Std.string(mine) + " expected " + Std.string(ts));
		return 1;
	}
}

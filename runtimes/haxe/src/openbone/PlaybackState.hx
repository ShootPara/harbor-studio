package openbone;

import openbone.Json;
import openbone.data.DocumentLoader;
import openbone.data.Model;

/**
 * Playback state snapshots (runtime/playback-state.ts, docs/runtime-spec.md §13): plain JSON (`JObject` trees) holding
 * everything that moves while an instance plays, the same in every runtime. `OpenBoneInstance.saveState` /
 * `restoreState` / `clone` use it; `Skeleton`, `AnimationState` and `StateMachineInstance` save and restore their parts.
 * Numbers are written at full precision (shortest round-trip form, like JavaScript) by `Json.stringify`.
 *
 * ```
 * { "format": "openbone-playback", "version": 1, "skeleton": {...}, "animationState"?: {...}, "stateMachine"?: {...} }
 * ```
 */
class PlaybackState {
	public static inline final FORMAT = "openbone-playback";

	/** A snapshot as a JSON object: a `JObject` is used as is, a String is parsed. */
	public static function toObject(state:Dynamic):JObject {
		if (Std.isOfType(state, String)) {
			var v:Dynamic = null;
			try {
				v = Json.parse(state);
			} catch (e:Dynamic) {
				throw "Not an OpenBone playback state (invalid JSON)";
			}
			state = v;
		}
		if (!Std.isOfType(state, JObject))
			throw "Not an OpenBone playback state";
		return state;
	}

	/** Throw a clear error for something that isn't a version 1 snapshot. */
	public static function check(o:JObject):Void {
		var sk:Dynamic = o.get("skeleton");
		if (!(o.get("format") == FORMAT) || !Std.isOfType(sk, JObject))
			throw "Not an OpenBone playback state";
		var v:Dynamic = o.get("version");
		if (!(JsNum.isNum(v) && (v : Float) == 1))
			throw "Playback state version " + (v == null ? "undefined" : JsNum.str(v)) + " needs a newer runtime (this one reads version 1)";
	}

	// ---------------- Reading helpers (missing or wrong types fall back) ----------------

	public static function obj(v:Dynamic):JObject {
		return Std.isOfType(v, JObject) ? v : new JObject();
	}

	public static function arr(v:Dynamic):Array<Dynamic> {
		return Std.isOfType(v, Array) ? v : [];
	}

	public static function num(v:Dynamic, def = 0.0):Float {
		return JsNum.isNum(v) ? (v : Float) : def;
	}

	public static function getNum(o:JObject, k:String, def = 0.0):Float {
		return num(o.get(k), def);
	}

	public static function getBool(o:JObject, k:String):Bool {
		return o.get(k) == true;
	}

	public static function getStr(o:JObject, k:String):String {
		var v:Dynamic = o.get(k);
		return Std.isOfType(v, String) ? v : null;
	}

	/** Numbers of a JSON array, at least `n` (missing ones 0). */
	public static function nums(v:Dynamic, n:Int):Array<Float> {
		var a = arr(v);
		return [for (i in 0...(a.length > n ? a.length : n)) i < a.length ? num(a[i]) : 0.0];
	}

	// ---------------- Values ----------------

	/** A number to write: NaN and infinities become null (they are never written as bare tokens). */
	public static inline function jnum(v:Float):Dynamic {
		return Math.isFinite(v) ? v : null;
	}

	public static function curveToJson(c:Curve):Dynamic {
		if (c == null || c.kind == 0)
			return "linear";
		if (c.kind == 1)
			return "stepped";
		return [for (x in c.bezier) (x : Dynamic)];
	}

	public static function curveFromJson(v:Dynamic):Curve {
		return DocumentLoader.curve(v);
	}

	/** Ids of a JSON array of strings. */
	public static function ids(v:Dynamic):Array<String> {
		return [for (x in arr(v)) if (Std.isOfType(x, String)) (x : String)];
	}
}

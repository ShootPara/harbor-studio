package openbone;

import haxe.io.Bytes;
import openbone.AnimationState;
import openbone.AudioDirector;
import openbone.Json;
import openbone.ScriptHost;
import openbone.StateMachineInstance;
import openbone.data.DocumentLoader;
import openbone.data.Model;

/** Receives events, state changes and audio commands from whichever driver is active; override what you need. */
class InstanceListener {
	public function new() {}

	public function event(e:FiredEvent):Void {}

	public function stateChange(layer:String, from:String, to:String):Void {}

	public function audio(c:AudioCommand):Void {}
}

private class StateForward extends AnimationStateListener {
	final owner:OpenBoneInstance;

	public function new(owner:OpenBoneInstance) {
		super();
		this.owner = owner;
	}

	override public function event(e:FiredEvent, track:Int):Void {
		for (l in owner.listenerList())
			l.event(e);
	}

	override public function audio(c:AudioCommand):Void {
		for (l in owner.listenerList())
			l.audio(c);
	}
}

private class MachineForward extends StateMachineListener {
	final owner:OpenBoneInstance;

	public function new(owner:OpenBoneInstance) {
		super();
		this.owner = owner;
	}

	override public function event(e:FiredEvent):Void {
		for (l in owner.listenerList())
			l.event(e);
	}

	override public function stateChange(layer:String, from:String, to:String):Void {
		for (l in owner.listenerList())
			l.stateChange(layer, from, to);
	}

	override public function audio(c:AudioCommand):Void {
		for (l in owner.listenerList())
			l.audio(c);
	}
}

/**
 * High-level handle: one skeleton driven either by an `AnimationState` (play/queue animations) or by a state machine
 * (inputs, listeners, scripts). The usual entry point for players and games (runtime/instance.ts).
 *
 * ```haxe
 * var inst = new OpenBoneInstance(DocumentLoader.load(bytes));
 * inst.play("walk", true);
 * inst.advance(1 / 60);
 * for (it in inst.drawList()) renderer.draw(it);
 * ```
 */
class OpenBoneInstance {
	public final doc:OpenBoneDocument;
	public final skeleton:Skeleton;
	public final animationState:AnimationState;
	public var stateMachine:StateMachineInstance;

	final scriptHost:ScriptHost;
	final listeners:Array<InstanceListener> = [];

	/** `scriptHost`: engine for state machine scripts, or null to ignore scripts. */
	public function new(doc:OpenBoneDocument, ?scriptHost:ScriptHost) {
		this.doc = doc;
		this.scriptHost = scriptHost;
		skeleton = new Skeleton(doc);
		animationState = new AnimationState(skeleton);
		animationState.addListener(new StateForward(this));
	}

	/** Load a .obone or .obonb file's bytes. */
	public static function fromBytes(bytes:Bytes, ?scriptHost:ScriptHost):OpenBoneInstance {
		return new OpenBoneInstance(DocumentLoader.load(bytes), scriptHost);
	}

	public function addListener(l:InstanceListener):Void {
		listeners.push(l);
	}

	public function removeListener(l:InstanceListener):Void {
		listeners.remove(l);
	}

	@:allow(openbone)
	function listenerList():Array<InstanceListener> {
		return listeners.copy();
	}

	/** Play an animation on a track (stops the state machine, if any). */
	public function play(animation:String, loop:Bool, track = 0):TrackEntry {
		if (stateMachine != null)
			stateMachine.dispose();
		stateMachine = null;
		return animationState.setAnimation(track, animation, loop);
	}

	/** Drive the skeleton with a state machine (by name or id; null = the first). */
	public function useStateMachine(?name:String):StateMachineInstance {
		var data = name != null ? doc.findStateMachine(name) : doc.stateMachines.length == 0 ? null : doc.stateMachines[0];
		if (data == null)
			throw name != null ? "State machine \"" + name + "\" not found" : "Document has no state machine";
		if (stateMachine != null)
			stateMachine.dispose();
		animationState.clearTracks();
		stateMachine = new StateMachineInstance(skeleton, data, scriptHost);
		stateMachine.addListener(new MachineForward(this));
		return stateMachine;
	}

	/** Step time by dt seconds and pose the skeleton. */
	public function advance(dt:Float):Void {
		if (stateMachine != null) {
			stateMachine.advance(dt);
			return;
		}
		animationState.update(dt);
		skeleton.setToSetupPose();
		animationState.apply();
		skeleton.update(dt);
		skeleton.updateWorldTransform();
	}

	// ---------------- Playback state ----------------

	/**
	 * A snapshot of the playback (docs/runtime-spec.md §13): the animation tracks or the state machine, physics,
	 * particles, skin and placement, as a JSON object (`Json.stringify` it, or use `saveStateJson`). `restoreState` puts
	 * it back, here or in an instance of the same document in any runtime, and advancing from there gives the same frames.
	 */
	public function saveState():JObject {
		var o = new JObject();
		o.set("format", PlaybackState.FORMAT);
		o.set("version", 1);
		o.set("skeleton", skeleton.saveState());
		if (stateMachine != null)
			o.set("stateMachine", stateMachine.saveState());
		else
			o.set("animationState", animationState.saveState());
		return o;
	}

	/** `saveState()` as JSON text. */
	public function saveStateJson():String {
		return Json.stringify(saveState());
	}

	/**
	 * Put back a snapshot from `saveState` (a `JObject`, or its JSON text) and pose the skeleton from it. A state
	 * machine snapshot starts that machine (its scripts start again); an animation snapshot stops any state machine.
	 * Sounds are left to the host. Throws "Not an OpenBone playback state" or "... needs a newer runtime".
	 */
	public function restoreState(state:Dynamic):Void {
		var st = PlaybackState.toObject(state);
		PlaybackState.check(st);
		var sk:JObject = st.get("skeleton");
		var machine:Dynamic = st.get("stateMachine");
		if (Std.isOfType(machine, JObject)) {
			var id = PlaybackState.getStr(machine, "id");
			var sm = stateMachine != null && stateMachine.data.id == id ? stateMachine : useStateMachine(id != null ? id : "");
			skeleton.restoreState(sk);
			sm.restoreState(machine);
			return;
		}
		if (stateMachine != null) {
			stateMachine.dispose();
			stateMachine = null;
		}
		skeleton.restoreState(sk);
		var anims:Dynamic = st.get("animationState");
		if (Std.isOfType(anims, JObject))
			animationState.restoreState(anims);
		else
			animationState.clearTracks();
		skeleton.setToSetupPose();
		animationState.apply();
		skeleton.updateWorldTransform();
	}

	/** A second instance of the same document (same script host) at exactly the same point of its playback. Listeners aren't copied. */
	public function clone():OpenBoneInstance {
		var copy = new OpenBoneInstance(doc, scriptHost);
		copy.restoreState(saveState());
		return copy;
	}

	/** A bus id for a name or id, "" for the master (null, "" or "master"); null when there is no such bus. */
	function busRef(bus:String):String {
		if (bus == null || bus == "" || bus == "master")
			return "";
		if (doc.audio == null)
			return null;
		for (b in doc.audio.buses)
			if (b.id == bus)
				return b.id;
		for (b in doc.audio.buses)
			if (b.name == bus)
				return b.id;
		return null;
	}

	/**
	 * Mute, unmute or toggle (null) a sound bus by name or id ("music"), or the master with null / "master", from
	 * outside the artboard (game settings, UI buttons). Same as a mute-button listener. Returns the new state, or null
	 * when there is no such bus.
	 */
	public function setBusMuted(bus:String, muted:Null<Bool> = true):Null<Bool> {
		var ref = busRef(bus);
		if (ref == null)
			return null;
		var id = ref == "" ? null : ref;
		return stateMachine != null ? stateMachine.setBusMute(id, muted) : animationState.audio.setMute(id, muted);
	}

	/** Whether a bus (name or id; null / "master" = the master) is muted now; null when there is no such bus. */
	public function isBusMuted(bus:String):Null<Bool> {
		var ref = busRef(bus);
		if (ref == null)
			return null;
		var id = ref == "" ? null : ref;
		return (stateMachine != null ? stateMachine.audio : animationState.audio).isMuted(id);
	}

	/** Pointer event ("down", "up", "move") in skeleton space (y up). */
	public function pointer(type:String, x:Float, y:Float):Void {
		if (stateMachine != null)
			stateMachine.pointer(type, x, y);
	}

	/** Artboard pixels (y down, origin top-left) to skeleton space. */
	public function artboardToSkeleton(px:Float, py:Float):Array<Float> {
		return [px - doc.originX, doc.originY - py];
	}

	/** Stop every sound and release the state machine's scripts. */
	public function dispose():Void {
		if (stateMachine != null)
			stateMachine.dispose();
		animationState.clearTracks();
	}

	public function drawList():Array<DrawItem> {
		return skeleton.drawList();
	}
}

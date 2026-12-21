package openbone;

import openbone.data.Model;

/** One cross-fade that is fading in over an older pose: what it plays and its (eased) weight, 0..1. **/
class MixLink {
	public var animations:Array<AnimationData>;
	public var weight:Float;

	public function new(animations:Array<AnimationData>, weight:Float) {
		this.animations = animations;
		this.weight = weight;
	}
}

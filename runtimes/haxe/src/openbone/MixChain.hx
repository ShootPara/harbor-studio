package openbone;

/**
	Where an animation sits in a chain of cross-fades (a fade interrupted by another fade keeps fading out instead of
	popping). `newer`: the fades started after this one, newest first. `weight`: this one's own eased fade-in weight
	(1 when it isn't fading in).

	Every blending value ends up a weighted mix of the chain and the pose underneath. Going from the newest fade to the
	oldest, a fade that keys the value takes `remaining * weight` of it, and every fade (keying it or not) leaves
	`remaining * (1 - weight)` for the older ones, so values a newer fade doesn't key ease towards the pose underneath.
	Applied oldest first, each animation lerps by its share over what is left. With one fade this is `MixOut`.
**/
class MixChain {
	public var newer:Array<MixLink>;
	public var weight:Float;

	public function new(newer:Array<MixLink>, weight:Float) {
		this.newer = newer;
		this.weight = weight;
	}
}

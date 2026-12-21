package com.openbone.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import com.openbone.android.FontSource
import com.openbone.android.ImageSource
import com.openbone.android.OpenBoneView
import com.openbone.android.SoundSource
import com.openbone.runtime.FiredEvent
import com.openbone.runtime.OpenBoneInstance
import com.openbone.runtime.data.DocumentLoader
import com.openbone.runtime.data.OpenBoneDocument

/**
 * Handle on a playing [OpenBone]: set inputs, fire triggers, switch animation or skin, read the instance.
 * Create it with [rememberOpenBoneState]. Calls made before the composable has loaded are applied once it has.
 */
@Stable
class OpenBoneState internal constructor() {
  internal var view: OpenBoneView? by mutableStateOf(null)
  private val pending = ArrayList<(OpenBoneView) -> Unit>()

  /** The running instance (null until loaded). */
  val instance: OpenBoneInstance? get() = view?.instance

  private fun run(action: (OpenBoneView) -> Unit) {
    val v = view
    if (v?.instance != null) action(v) else pending += action
  }

  internal fun attached(v: OpenBoneView) {
    view = v
    if (v.instance == null) return
    val todo = pending.toList()
    pending.clear()
    todo.forEach { it(v) }
  }

  /** Set a state machine input (bool, number or string). */
  operator fun set(input: String, value: Any) = run { it[input] = value }

  /** Current value of a state machine input. */
  operator fun get(input: String): Any? = view?.get(input)

  fun fire(trigger: String) = run { it.fire(trigger) }

  /** Play an animation on a track (stops the state machine). */
  fun play(animation: String, loop: Boolean = true, track: Int = 0) = run { it.play(animation, loop, track) }

  /** Run a state machine (null = the document's first). */
  fun useStateMachine(name: String? = null) = run { it.useStateMachine(name) }

  fun setSkin(skin: String?) = run { it.setSkin(skin) }

  fun setText(slot: String, text: String?) = run { it.setText(slot, text) }

  /** Step time by hand (also while paused). */
  fun advance(seconds: Double) = run { it.advance(seconds) }
}

/** Remember an [OpenBoneState] across recompositions. */
@Composable
fun rememberOpenBoneState(): OpenBoneState = remember { OpenBoneState() }

/**
 * Plays an OpenBone document in Compose: a state machine (touch drives its pointer listeners) or an animation,
 * advanced on the frame clock while [playing], with its sounds.
 *
 * ```kotlin
 * val knight = rememberOpenBoneState()
 * OpenBone(
 *   bytes = remember { assets.open("knight/knight.obone").readBytes() },
 *   images = ImageSource.assets(assets, "knight"),
 *   stateMachine = "knight",
 *   state = knight,
 *   onEvent = { e -> if (e.name == "footstep") playStep() },
 *   modifier = Modifier.fillMaxWidth().height(240.dp),
 * )
 * Button(onClick = { knight.fire("attack") }) { Text("Attack") }
 * ```
 *
 * Exactly one of [bytes] or [document] is used ([document] first). Changing it, or the sources, loads it again.
 * [stateMachine] runs that machine (null: the first one, unless [animation] is given); [animation] plays an
 * animation instead. [inputs] are set on the state machine whenever they change.
 */
@Composable
fun OpenBone(
  modifier: Modifier = Modifier,
  bytes: ByteArray? = null,
  document: OpenBoneDocument? = null,
  images: ImageSource = ImageSource.embedded,
  sounds: SoundSource = SoundSource.embedded,
  fonts: FontSource = FontSource { sounds.load(it) },
  stateMachine: String? = null,
  animation: String? = null,
  loop: Boolean = true,
  skin: String? = null,
  inputs: Map<String, Any> = emptyMap(),
  fit: OpenBoneView.Fit = OpenBoneView.Fit.CONTAIN,
  speed: Double = 1.0,
  playing: Boolean = true,
  audio: Boolean = true,
  state: OpenBoneState = rememberOpenBoneState(),
  onEvent: ((FiredEvent) -> Unit)? = null,
  onStateChange: ((layer: String, from: String?, to: String) -> Unit)? = null,
) {
  val event by rememberUpdatedState(onEvent)
  val change by rememberUpdatedState(onStateChange)
  val doc = remember(document, bytes) { document ?: bytes?.let { DocumentLoader.load(it) } }
  AndroidView(
    modifier = modifier,
    factory = { context ->
      OpenBoneView(context).apply {
        onEvent { e -> event?.invoke(e) }
        onStateChange { l, f, t -> change?.invoke(l, f, t) }
      }.also { state.view = it }
    },
    update = { v ->
      v.fit = fit
      v.speed = speed
      v.isPlaying = playing
      v.isAudioEnabled = audio
    },
    onRelease = { v ->
      if (state.view === v) state.view = null
      v.release()
    },
  )
  val view = state.view
  // Load (again) when the document, its sources or what plays change.
  LaunchedEffect(view, doc, images, sounds, fonts, stateMachine, animation, loop) {
    val v = view ?: return@LaunchedEffect
    if (doc == null) return@LaunchedEffect
    v.load(doc, images, sounds, fonts)
    if (animation != null) v.play(animation, loop) else if (doc.stateMachines.isNotEmpty()) v.useStateMachine(stateMachine)
    if (skin != null) v.setSkin(skin)
    for ((k, value) in inputs) v[k] = value
    state.attached(v)
  }
  LaunchedEffect(view, skin) { if (skin != null && view?.instance != null) view.setSkin(skin) }
  LaunchedEffect(view, inputs) { if (view?.instance != null) for ((k, value) in inputs) view[k] = value }
}

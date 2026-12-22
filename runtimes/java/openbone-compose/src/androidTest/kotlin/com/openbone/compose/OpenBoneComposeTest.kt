package com.openbone.compose

import androidx.compose.foundation.layout.size
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** The composable loads a document, runs its state machine, takes inputs and triggers through its state, and plays. */
@RunWith(AndroidJUnit4::class)
class OpenBoneComposeTest {
  @get:Rule val compose = createComposeRule()

  private fun bytes(name: String) = InstrumentationRegistry.getInstrumentation().context.assets.open(name).readBytes()

  @Test
  fun runsTheStateMachineAndTakesInputs() {
    val doc = bytes("button.obone")
    val state = OpenBoneState()
    val playing = mutableStateOf(true)
    compose.setContent {
      OpenBone(bytes = doc, state = state, playing = playing.value, audio = false, modifier = Modifier.size(200.dp))
    }
    compose.waitUntil(5_000) { state.instance?.stateMachine != null }
    val sm = state.instance!!.stateMachine!!
    val input = sm.data.inputs.first { it.type == "bool" }
    state[input.name] = true
    compose.waitForIdle()
    assertEquals(true, state[input.name])
    // Time moves while playing.
    val before = state.instance!!.skeleton.clock
    compose.mainClock.advanceTimeBy(500)
    compose.waitUntil(5_000) { state.instance!!.skeleton.clock > before }
    assertTrue(state.instance!!.skeleton.clock > before)
    assertNotNull(state.view)
  }
}

# Trim action and sound clips

Choose **Create practice copy** and open the first shot. The blue **walk** bar spans frames 0 through 47. Pick **Shot 01** beside **Episode** to fit the shot. Use **+** to zoom further. Drag the left grip six frames to the right, then release. The visible action now starts on frame 6. Its source continues from the original sixth frame at the same playback rate. The actor's existing pose keys keep their original times. **Ctrl Z** restores the entire placement in one undo step.

- **Drag an edge** to change the visible range. The label gives the first and last visible frames and their count. **Escape**, lost pointer capture or switching windows during a drag cancels the preview. Keep the pointer beyond the side of a zoomed track to scroll.
- **Keyboard** users can Tab to a clip. Press **Shift + Left/Right** for the start or **Ctrl + Left/Right** for the end. Each press uses the frame step from **Timing → Snap frames**. Press Enter to inspect the action or sound. **Mixer → Edit** exposes exact audio numbers. Select the divider and use Up or Down to adjust track height.
- **Action** trimming holds the speed of fitted actions, repeat cycles and travel. A source offset lets a later drag reveal hidden frames. The first playable source frame, shot boundary and a minimum of one displayed frame bound the range. An overlap, protected key or broken join cancels the edit. Resolve the conflict in the action editor first.
- **Sound** trimming leaves the external recording untouched. The left edge changes the source trim at the existing speed. The right edge changes exposure. A fresh analysis confirms the source length and refreshes the waveform and automatic mouth keys. Dialogue corrections and gestures keep their episode positions. Move manual corrections out of a discarded head range in **Record** first. Review any corrections which extend beyond a shortened ending. Extension can reveal those corrections again.
- **Pose** commits only the numeric fields you changed. A placement adjustment can leave an arm swing or automatic nod running. Press the key button without changing any values to key all visible numeric channels.

## Data and compatibility

[Studio](../apps/editor/src/studio.js) handles pointer capture, keyboard commands and the single revision edit. [Trim calculations](../apps/editor/src/timeline-trim.mjs) operate on half-open intervals. The editor shows an inclusive final frame for clarity. Example for a 48-frame Fit placement of a 24-frame source, trimmed seven frames at the start, with no travel.

```json
{"start":7,"end":48,"timing":"speed","speed":0.5,"sourceDuration":24,"sourceOffset":3.5}
```

The v1 plan accepts optional numeric `sourceOffset` (nonnegative fractional source frames before loop wrapping) and `travelOffset` (signed stage X pixels applied from clip start). Missing values default to zero. [Plan validation](plan.mjs) and [project validation](storage.mjs) reject invalid values. [Visual evaluation](visual.mjs) applies the same timing to preview and export. For an automated trim, retain the original event ID and use its owning shot and actor. Keep all other clip fields unchanged. A protected action must be unlocked in a separate edit. Older builds ignore these offsets. Use 1.1 or later for edited projects.

## Check

From the studio directory run `node --test production/timeline-trim.test.mjs` for timing and validation. After building the editor, run `py production/timeline-check.py` with Node on PATH and Playwright, Edge and FFmpeg available. This starts an isolated profile and intercepts static page requests inside Playwright. No additional web server is required. Set `HARBOR_TEST_RUNTIME` and `HARBOR_TEST_NODE` for the packaged host. The default frontend is `apps/editor/dist`. Override it with `HARBOR_FRONTEND`. Screenshot output defaults to `%TEMP%\HarborTimelineShots`.


# Dialogue, movies and VEGAS

## Voice casting

### Start from a script

Choose a character and a free frame, then **+ Sound → Voice tools → Generate speech**. OpenAI is preferred. Pick a stock voice, enter the script and choose **Send and generate**. The app uses the full [GPT-Realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1) with the local OpenAI key. It never retries with a cheaper model or sends the line to another service automatically. **Save casting** remembers a deliberate provider and voice choice. A previous ElevenLabs casting stays available independently.

Listen to the take and check the words. The transcript is a guide. **Use in final** makes this exact reading eligible for final export. **Keep as draft** lets you animate now and decide later. Click the draft in the timeline, play the line and choose **Use in final** or record a replacement. Save any edits first. Approval is undoable and preserves alternatives. Final lock is a separate cleanup operation. Approved synthetic speech keeps its AI attribution. Disclose generated speech to listeners.

![Reviewing an OpenAI reading for the final cut](../docs/screenshots/openai-reading.png)

### Start from your own performance

Click a recorded or imported dialogue clip and choose **Change my voice with ElevenLabs**. You can also select **Change my voice** in Voice tools. Pick a character voice from the directory or enter the ID. The starting conversion model is Multilingual Speech to Speech v2. Listen for breaths, hesitations, emphasis and natural variations in pace. Compare the result with the original before accepting. The selected recording goes to Voice Changer, with its trim and playback speed. Keep speed at 1 for the original timing. No transcription or script regeneration is involved. The original stays available until final lock.

OpenAI readings and previous conversions are excluded from the recording picker. Legacy imports have no reliable provenance, so check them before sending. ElevenLabs text to speech remains an explicit draft option.

Before sending a draft, place the playhead on a free frame for that character. A conversion uses the selected cue. Review the result in the same window. For example, when a 73-frame reading arrives for a 72-frame line, **Trim and accept** plays 72 frames and keeps the entire source. Check the ending for clipped speech. **Download full take** saves a separate copy. **Discard** releases the controls. A rejected edit leaves the result open for another acceptance attempt or download. Download before closing the app or reopening a changed project. [See the comparison](../docs/VOICE-CHECK.md).

The [editor](../apps/editor/src/studio.js) measures the result with the host and submits one revision-checked edit. [Retakes](../apps/editor/src/dialogue.js) and [MCP replacements](commands.mjs) use the same [gesture rule](acting.mjs). Only explicitly generated events without a manual or locked flag are replaceable. Existing projects need no migration.

The host reads ELEVENLABS_API_KEY from the environment. For a local key file, set elevenlabsFile in the profile's provider-files.json to an absolute local path outside the repository. Use a line named ELEVENLABS_API_KEY in that file. Never put credentials into a prompt, the project or the library. Optional Voices Read and Models Read permissions enable browsing. With directory permission denied, enter exact IDs. The paid endpoint still enforces voice, model and generation permissions. Text to Speech and Speech to Speech are independent permissions. Credit exhaustion and permission failures need different remedies. No paid action is automatically retried.

In studio.js each actor's casting entry stores a provider-specific voice and settings per operation. Legacy voiceId, voiceName, voiceProvider, ttsModel and convertModel stay readable. A restricted lookup can validate only at generation. providers.mjs sends a trimmed voice performance or a text line, checks returned sound by decoding it, and returns the measured duration. Reopening an edited project during a request prevents stale adoption. Playback and manual import remain available without provider access.

## Direct a line

1. In Harbor Post, open the second shot, select Tavi and choose **Record**. Select frame 17 below the waveform, set the end to 19, choose E and press **Hold mouth**. The amber correction covers frames 17 and 18. Play the line to check it. Save the line, reopen and confirm the edit. Undo reverses the committed edit.
2. Choose **Enable input** and select the microphone. Hold the record button while speaking. Space and Enter work with the button focused. Escape or losing focus cancels capture. Release to analyze and save. If the line overruns its reservation, listen, trim to fit, enlarge the reservation or extend the shot. Trim keeps the original bytes. On a write failure keep the dialog open and use **Retry save**. Unsaved capture lives in memory until the dialog closes.
3. Under **Acting and manual corrections**, choose channels and regenerate, or add a timed manual action. Click an event, change its range and apply the range. Lock, suppress or delete individual actions there. Retakes preserve manual and locked work. Check out-of-range corrections before approving. The active take and its alternatives travel with the project until final audio lock. See [host and lock behavior](HOST.md).
4. Use **Mixer** to check gain and mute. Preview solo is transient. Use **Export** to check the episode or queue a frame, review movie, final movie or VEGAS folder. A review can include labeled drafts. Final movies and VEGAS handoffs require resolved media. Job progress and failures stay with the project in the host queue. Retry uses the original scope against the current revision.

## Formats and ownership

| Owner | Contract |
| --- | --- |
| [Dialogue editor](../apps/editor/src/dialogue.js) and [acting](acting.mjs) | A line owns its active source, history, frame reservation, generated mouth keys, acting events and manual overrides. Half-open cue-local ranges use integer frames. The editor checks the revision before adopting a take. Existing cues without optional analysis and acting settings remain editable. |
| [Provider adapters](providers.mjs) | Each editor request needs explicit consent. Voice discovery, speech and conversion use [ElevenLabs](https://elevenlabs.io/docs/api-reference/speech-to-speech/convert) or [OpenAI Realtime speech](https://developers.openai.com/api/docs/guides/realtime-conversations). Conversion submits only the selected dry segment. [Image creation](https://developers.openai.com/api/reference/resources/images/methods/generate) and [reference edits](https://developers.openai.com/api/reference/resources/images/methods/edit) validate PNG integrity, dimensions up to 4096 per side and alpha. An opaque result carries a warning. An invalid response does not replace art. Keys come from OPENAI_API_KEY or ELEVENLABS_API_KEY. An optional machine-local provider-files.json under the host profile can point openaiFile at a private absolute file. Keep that file out of the project and archives. Check provider usage before resubmitting an interrupted generation. |
| [Media](media.mjs) and [visual evaluator](visual.mjs) | analyze takes embedded data, fps, trim in seconds and speed. It measures played samples and returns duration, waveform and editable mouth keys. checkEpisode additionally decodes required media and checks installed encoders. render streams RGBA frames with backpressure and mixes stereo 48 kHz PCM in 16,384-sample blocks. Sample offsets are differences of rounded absolute frame boundaries. Saved gains multiply. A missing take, missing image, invalid rate, short source or failed verification prevents publication. A narrow retry omits unrelated shot dependencies. |
| [Host](host.mjs) | A render uses the queued working version. Shot selection makes frame numbers local. An episode range is [start,end). Each delivery gets a unique path after decoding and verification. Cancellation removes job files and preserves prior deliveries. FFmpeg and ffprobe are required externally. The tested build is 7.1.1 essentials, with libx264 and AAC. |

Review width is at most 960 px. Final picture uses project dimensions, H.264 4:2:0 and AAC stereo. Verification checks stream type and timing, every decoded frame count, RGB signatures at cuts and key boundaries, and expected active and quiet intervals. Allow one 1,024-sample AAC packet of tail padding. VEGAS WAVs use 16-bit PCM, with a 4 GiB file limit. Their sum must agree with the reference within two integer counts. Use shorter ranges if needed.

## VEGAS Pro 19 handoff and verification

Set project dimensions, progressive rate and 48 kHz stereo from manifest.json. Place picture.mp4 and mix.wav at zero. For per-shot assembly, place shot files at manifest start frames, mute mix.wav and align dialogue.wav, music.wav and sfx.wav at zero. The manifest gives relative frames and sample offsets, absolute episode frames, non-drop timecodes and exclusive ends.

**Verified on VEGAS Pro 19 build 651**, using a disposable Harbor Post handoff at 1920 × 1080, 24 fps. Both the full picture with reference audio and per-shot picture with stems were saved as new projects, closed and reopened. Cuts at frames 96 and 168 matched samples 192,000 and 336,000. All five tracks ended at frame 240. Reopened snapshots at frames 0, 95, 96, 167, 168 and 239 had mean RGB differences between 5.876 and 8.289 on a 255-point scale versus decoded picture. **Wave (Microsoft)** produced exactly 480,000 stereo sample pairs for each playback path. The reference was bit-exact. The stem sum differed by at most one PCM count, RMS 0.303. Avoid Scott Studios Wave for this comparison. That template ended 4,864 samples early in the first trial.

For an independent rerun, export a fresh full Harbor Post VEGAS folder. In PowerShell 7.4+ from studio, run the commands below with the two actual paths. The [script launcher](vegas-check.ps1) refuses an existing VEGAS process, creates a private copy and runs the [test script](HarborVegasCheck.cs) in that instance using the [documented scripting option](https://help.magix-hub.com/video/vegas/en/content/topics/scripting_in_vegas.htm). The script makes test projects only. Production export delivers media and a manifest. Keep the printed test folder for inspection.

```powershell
.\production\vegas-check.ps1 -Handoff 'C:\path\to\Harbor Post-vegas-folder'
node production/vegas-check.mjs 'C:\path\to\printed-integration-folder'
```

## Source checks

Run `node --test production/media.test.mjs production/dialogue-ui.test.mjs production/providers.test.mjs` from studio using Node 24. All seven checks passed. The Edge recorder test simulated device denial, release outside the button, cancellation, write failure and retry using the supplied line. It did not capture a physical microphone. Provider checks used local transport doubles, including a transparent 1024 × 1024 PNG, truncated and corrupt payloads, private-key lookup and incomplete speech. These checks do not establish live generation quality or cost.

For the local timing probe, run `node production/media-benchmark.mjs "C:\path\to\rhubarb.exe"` with [Rhubarb 1.14.0](https://github.com/DanielSWolf/rhubarb-lip-sync/releases/tag/v1.14.0). On the three-second practice line at 24 fps, the measured –50 dBFS activity included [14,44) and frame 71. Median end-to-end time over three trials was 67 ms for [OpenBone](openbone-lipsync.mjs), 3,051 ms for Rhubarb English and 2,812 ms with the script hint. Both Rhubarb runs opened one frame later and marked a two-frame tail. The hint added a closure at 28. OpenBone matched the active interval and marked one tail frame. The practice line includes a manual rest on [70,72). Rhubarb occupied about 156 MiB unpacked and is excluded from the installed runtime. All three were offline with zero per-request charge. One line and a signal threshold do not measure phoneme accuracy, conversion quality or correction effort across voices.

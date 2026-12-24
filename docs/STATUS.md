# Harbor Studio 1.2.0 · [Windows x64 installer](https://github.com/ShootPara/harbor-studio/releases/download/v1.2.0/Harbor-Studio-1.2.0-x64-setup.exe)

24 December 2026 · [Make a short](DIRECTOR-CHECKS.md) · [Trial results and open review](DIRECTOR-VALIDATION.md) · [Install and recover](BUILD-WINDOWS.md)

**Artwork documentation on main** · [Design, import and verification](artwork/README.md) · [Runnable example](artwork/example.md). For artist specifications share both the [artist brief](artwork/Harbor-Studio-Artist-Brief.pdf) and [illustrated BOM DIA! guide](artwork/BOM-DIA-Artwork-Guide.pdf). These are repository resources. The released 1.2.0 installer is unchanged.

Use **Home → Make a short** for manual direction. In Codex, request Harbor Director and describe a scene with the prepared capybaras or Harbor Post cast. Keep the editor open while rendering. Background episodes, targeted revisions, manual editing and spoken dialogue are supported. A request for silence or no voices is local to that cut.

The setup is unsigned. The guide, skill and shows are installed under `%LOCALAPPDATA%\Harbor Studio\runtime`. Example movies and editable ZIPs from qualification are local development artifacts. Use **File → Import ZIP** to bring an example into a new project. Keep an independent 1.1.3 profile backup for rollback. Reconnect an old MCP session to discover the two additional tools.

**Application qualification passed for the prepared shows.** The installed rebuild at `963b518` protects earlier title cards during end-card edits and preserves splash timing and size across repeated revisions. The editor suite passed 830 tests and the production suite passed 75. Installed UI, MCP, restoration, rollback and final MP4 and VEGAS export checks passed.

The corrected compiler reproduced all 14 earlier projects exactly from their saved directions. Those films retain their original review scores and limitations. Continuous synchronized viewing of the films remains unverified. The [GitHub release](https://github.com/ShootPara/harbor-studio/releases/tag/v1.2.0) includes the installer and SHA-256 checksum. Level 3 remains deferred.

---

# Previous release · Harbor Studio 1.1.3 · Windows x64

24 December 2026 · [Download](https://github.com/ShootPara/harbor-studio/releases/tag/v1.1.3) · [Install and recover](BUILD-WINDOWS.md) · [Practice episode](../production/PRACTICE.md)

The per-user setup is unsigned. The installed program opened from its desktop shortcut and the live MCP service reported 1.1.3 and reopened the same Harbor Post project at saved revision 1. The release executable matched the build with its NSIS marker and all 67 runtime files matched staging. The earlier working profile was backed up before installation.

## Changes

- **Dialogue in 1.1.3** — Use the full OpenAI model to generate a reading and choose **Use in final** immediately or from a saved draft. Choose **Change my voice with ElevenLabs** on a human performance. Approval leaves alternatives intact. [Workflow and screenshot](../production/MEDIA.md)

- **Take review in 1.1.2** — Compare both readings, download the full take, trim playback explicitly or retry a failed edit without another generation. A draft that starts on existing dialogue for the speaker is blocked before submission. Retakes keep unmarked authored gestures in both the editor and MCP. [Screenshot and comparison](VOICE-CHECK.md)

- **Restart recovery** — A clean source checkout exposed an intermittent Windows sharing error during the 1.1.0 restart test. Version 1.1.1 keeps the previous session file intact and retries the local file operation for about 2.7 seconds before reporting a persistent error. A regression injects three sharing failures, checks the replacement and reopens the saved project.
- **Timeline** — Trim action and sound clips by dragging their edges or using the keyboard. Zoom into a shot without changing the dock height. Sparse pose edits leave unaffected motion channels alone. [Controls and examples](../production/TIMELINE.md)
- **Characters** — Register limbs and pivots independently in different views. Compare artwork against a revised PSD, map renamed or moved layers, preview selected replacements and undo the batch together. [Artwork guide](../production/VISUAL.md)
- **Voice casting** — Save separate model choices and settings for draft readings and voice conversion. Enter IDs manually with a restricted directory. Permission and credit errors have separate remedies. The host decodes returned speech before offering it. [Audio guide](../production/MEDIA.md)
- **Automation** — 41 MCP tools use protocol v1. [Tool guide](../production/HOST.md) · [Fields](../production/CONTRACT.md)

## What passed

| Check | Evidence |
| --- | --- |
| Source checks | The workspace version check passed. TypeScript and 830 inherited tests in 113 files passed. 58 studio tests passed. A subset of 22 tests passed against the installed runtime. |
| Editing | The Edge walkthrough used the built frontend and a disposable profile. Timeline checks covered four sizes from 640 × 480 through 1280 × 720 at simulated 1.5 device scale, forced colors, focus, keyboard edits, drag cancellation, locks, Undo and Redo. A real layered PSD fixture exercised selective replacement and restored the prior bindings on Undo. |
| Harbor Post | [Three independent reconstructions](HARBOR-ROUTES.md) matched the reference on all 240 full-HD frames per route. Three separate movie exports produced identical decoded picture and audio hashes. |
| Dockside | Two shots, imported art, camera and sound matched at all 192 preview frames at 480 × 270. The ZIP reopened with its own ID and delivered 192 frames of 1080p24 and 384,000 decoded stereo sample frames. |
| Longer episode | A 36-shot, two-minute 1080p24 render on the installed runtime completed in 57.845 seconds. At the sampled boundaries the Node host used 82–94 MiB of resident memory, with a 105 MiB observed peak during progress updates. This excludes FFmpeg and other processes. Output had 2,880 frames and 5,760,000 decoded sample frames. The scratch directory was empty afterward. |
| Recording | A physical USB microphone was available to Edge. A brief capture through the editor and installed 1.0 host reopened with 45 frames, 13 mouth keys and one alternative. The isolated profile was discarded. This verifies capture and persistence, not speech intelligibility or native WebView2 permission prompts. |
| Delivery | VEGAS Pro 19 saved and reopened the full-picture and shot assemblies. Twelve picture checks passed. Maximum absolute stereo PCM error over 480,000 pairs was zero for the reference and one count for shot assembly. |
| Upgrade and rollback | During the 1.1.0 upgrade test the native Windows app opened a fresh isolated profile without development tools on PATH. After 1.0 → 1.1 installation, the project retained all three shots and sound events. Reinstalling 1.0 with the matching profile copy restored the same identity and revision. The final setup returned the workstation to 1.1. |

## Limits and next checks

ElevenLabs voice and model lookup, three draft readings and three conversions succeeded with the updated permissions. The [six requests](VOICE-CHECK.md) reported 205 credits in total. One short line cannot establish a general model preference or remaining balance. Two live OpenAI readings matched the test script. The installed 1.1.3 host and built editor passed with replayed MP3 and WAV responses in an isolated Edge profile. An approved OpenAI reading survived ZIP readback byte for byte and final 1080p export passed. Native WebView2 download handling and a provider request initiated from a native window remain unverified.

A studio actor can have multiple articulated views and one active baked rig view. A rig bake is limited to two seconds and 32 MiB. Separately import new PSD layers that have no existing binding. Keep an independent copy of source artwork and audio before final dialogue lock.

A second clean Windows machine, physical removal of a working library drive, hardware DPI changes, native screen reader and touch input remain unverified. The current machine already has WebView2, FFmpeg and VEGAS. Portable storage failure tests used local paths.

## Reproduce

Start with the [Windows build commands](BUILD-WINDOWS.md). The Python checks use Python 3.10+, Playwright and installed Edge. Run these separately from the source root after building and installing. Each uses disposable projects. The microphone check defaults to the bundled audio fixture. Add `--microphone` only for an intentional, brief local recording.

```powershell
$env:HARBOR_TEST_RUNTIME = Join-Path $env:LOCALAPPDATA 'Harbor Studio\runtime'
$env:HARBOR_TEST_NODE = Join-Path $env:HARBOR_TEST_RUNTIME 'node.exe'
node --test production/host.test.mjs production/art-check.test.mjs
py production/timeline-check.py
py production/casting-check.py
py production/harbor-routes.py
py production/episode-check.py
py production/input-check.py
& $env:HARBOR_TEST_NODE production/long-check.mjs
```

The [screenshots script](../production/screenshots.py) uses the offline practice project. The Dockside walkthrough saves additional screenshots in `dist/checks`. Its transparent otter is an original generated test asset from the 1.0 image comparison. [Earlier release report](RELEASE-1.0.md) · [Historical build records](HISTORY.md)

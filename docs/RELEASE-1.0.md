> Historical workstation report. Local evidence files and installation paths refer to the original development machine. For the current release see [Status](STATUS.md).

# Harbor Studio 1.0.0 · 24 December 2026

Windows setup, two movies and editable projects · [Build and recovery](BUILD-WINDOWS.md) · Open work in the implementation plan

Start **Harbor Studio** from the desktop. Try **Create practice copy**, advance one frame, choose **Camera**, change Zoom to 1.1 and press **Key camera**. Only the Camera row gains a key. Undo removes it. Select **Actor** to return to the character. In an open project, **File → Projects** leads back to project selection.

Dockside in the compact editor

## What changed for directors

| Task | Behavior in 1.0 |
| --- | --- |
| Direct a shot | Add shots with **+** beside the Shots tab. The pinned command names its actor or camera and frame. **Episode** fits the full timeline. **Shot 01** fits the current shot. Zoom further with **+**. Resize the timeline independently. The two-minute fixture’s three adjacent 12-frame actions each widened from 5 to 151 pixels at 1366 × 768. Measurement · Fitted shot |
| Animate imported artwork | Flat characters show supported controls. **Build cutout** takes separate aligned layers and editable pivots. Test an arm, apply it and choose Wave. Use **Rig → Use in shot** to bake a cycle. A two-bone setup survived saving and reopening. Undo restored the cutout and its shoulder pivot. [Guide](../production/VISUAL.md) · Conversion test |
| Direct dialogue | Closing Record returns to the same frame. Retakes keep manual corrections. Explicit eye holds outrank generated blinks. Overlapping lines for one actor are rejected. Review discarded takes under **Review**. A final lock retires alternatives permanently. Save a ZIP and keep source recordings first. Recorder · [Media guide](../production/MEDIA.md) |
| Share control with an agent | Locked poses, camera and gestures require explicit unlocking. Plan replacement checks protected descendants. Continue carries the current pose and drawing. Dragging an attached prop uses stage coordinates. [41-tool guide](../production/HOST.md) · [Contract](../production/CONTRACT.md) |
| Review work | Lesson search filters the list. Revision adoption displays both previews. The mixer is separate from final approval. Export validates source media and reports render issues. Revision comparison · Review |

## Installed evidence

The per-user upgrade from 0.6.2 preserved the regular Harbor Post project at saved revision 1. Before installation the app closed normally and the databases were copied and hash checked in `%LOCALAPPDATA%\AnimationStudio\Backups\pre-1.0.0-062`. Keep any library on another volume separately. Ten existing projects were listed in the isolated upgrade test. The final setup refresh corrected the practice guide. All 66 runtime files matched staging. The installed executable matched the release binary with Tauri’s NSIS bundle marker. The desktop shortcut and live bridge opened Harbor Post.

| Evidence | Result |
| --- | --- |
| Build | 42 version files consistent, TypeScript passed, 830 inherited tests and 47 studio tests passed. 19 tests repeated on the installed runtime are a subset. |
| Earlier defects | 12 animation checks passed. Media checks restored a manual mouth and protected blink after lock, restart and checkpoint restore. Malformed raster and conflicting dialogue were refused. |
| Editor | Edge walkthrough used the built frontend and isolated installed host. Desktop · Camera at 900 × 600. Live MCP over an unsaved correction matched manual editing and plan import through Undo, Redo, Save and reopen. |
| Dockside | Three independent routes built a two-shot episode with Tavi, a timed smile, dialogue, an imported transparent otter, a moving camera and a sound effect. Evaluated pixels matched on all 192 frames at 480 × 270. Audio sources, timing, gain and mouth keys matched. The ZIP reopened under a fresh ID and rendered 1080p24 with 384,000 decoded audio sample frames. |
| Harbor Post | 240 frames at 1080p24. ZIP restore, plan preview, apply and retry matched 10 evaluated frames and three audio sources. VEGAS Pro 19 reopened both assemblies. 12 picture checks and two 480,000-pair PCM comparisons passed. Maximum difference was zero for the continuous picture and one PCM count for shot assembly. |

To repeat Dockside from `studio`, run `py production/episode-check.py` with Edge, Playwright, the built frontend, installed runtime and original Flare fixture in place. Set `HARBOR_DEMO_OUTPUT` to a new folder to retain the delivery. Run `py production/parity-check.py` separately. From the project root run `py Checks/Release-100/long.py` and `py Checks/Release-100/rig.py` sequentially. They use port 5180, fresh profiles and no live generation. The rig fixture uses Pillow. Preserve prior release folders when repeating delivery tests.

## Artwork and spending

[Decoder](../production/decode.mjs), [provider intake](../production/providers.mjs), [project validation](../production/storage.mjs) and [export](../production/media.mjs) now handle the original metadata-bearing PNG through save, reopen and render. The application stores original generated artwork and a small receipt under the profile’s **Generated Artwork** directory. Review that directory separately when backing up. HTTP 429 quota and transient rate responses stop without automatic retries. The owner controls the provider limit externally. No dollar amount is hardcoded.

Two authorized generation requests used the same text. Flare took 18.688 seconds and reported 3,191 tokens. Sunburst took 39.171 seconds and reported 1,825. Both returned usable 1024-square transparent images and added a cap. Only Flare put the patch on the character’s left knee. Dockside uses that result. These were inference requests. No model training occurred. Actual charges and remaining balance were unavailable. One prompt cannot establish error rates or justify a production default.

## Remaining acceptance work

- Keep the plan open for complete Harbor Post recreation by all three routes and advanced-control parity. Dockside covers a smaller case. The editor still needs direct clip-edge trimming and broader layered PSD remapping. Articulated cutouts support one registered view. Rig bakes are limited to two seconds and 32 MiB. A single flat image needs separate art for independent limbs.
- Real microphone capture, ElevenLabs conversion, speech model comparison and broader image evaluation remain unverified. The recording tests used simulated input. The demo uses the existing project’s Sound clips.
- Test long renders under memory pressure, removable-drive loss on hardware, clean-machine prerequisites, installer downgrade, display scaling and assistive technology. The installer is unsigned. Keep the 0.6.2 setup with its matching data copy for recovery. Never roll back over the live database.


> Historical workstation report. Local evidence files and installation paths refer to the original development machine. For the current release see [Status](STATUS.md).

# Harbor Studio · Installed Windows build

**24 December 2026 · 1.0.0 installed** · [Open the app](BUILD-WINDOWS.md) · [Current results and limits](RELEASE-1.0.md) · Release files

The installed build fixes the reproduced checkpoint, lock, import and playback failures below. It adds a revised timeline, actor and camera controls, layered cutouts and an additional verified two-shot movie. Check the current release record before relying on advanced rigging, recording or provider workflows.

---

# Archived builds and review findings

The following 0.6.2 and earlier procedures, paths, warnings and test totals describe those versions.

**23 December 2026 · 0.6.2** · [Launch, build and repair](BUILD-WINDOWS.md) · Implementation plan · Decision history

**24 December review · Production use on hold.** Visual walkthrough · Reproductions and assessment. Avoid final audio lock in 0.6.2. The lock can change manual animation in named checkpoints. Some edits bypass locks. Some images visible in the editor fail export, and the editor can produce clips that fail plan reimport. Use independent copies. The positive release results below describe the specific pilot and earlier checks. Retain the pinned upstream copy.

## Delivery

- Use the desktop or Start menu shortcut **Harbor Studio**. Installer · Practice film · Editable ZIP · Structured plan · VEGAS folder · Checks.
- **Open practice film** creates a fresh project. **Start first lesson** creates an empty episode. Keep project recovery, the shared library and user settings under `%LOCALAPPDATA%\HarborStudio`. Use the per-user installer to repair the private runtime under `%LOCALAPPDATA%\Harbor Studio`.
- 0.6.0 was the first installed pilot. 0.6.1 expanded authoring, final lock and the bridge. 0.6.2 adds portable scratch, revision comparison, generated starter actions, guided artwork, more lessons, explicit sound replacement and import validation. Previous setups are in sibling version folders. Preserve the ZIP and data copy matching each build.

## Implementation map

| Plan | Owner in this tree | Workflow and acceptance boundary |
| --- | --- | --- |
| 1A–1B | [Desktop](../apps/desktop/src-tauri/src/lib.rs), [package](../production/package.mjs), [host](../production/host.mjs), [storage](../production/storage.mjs), [RPC](../production/rpc.mjs) | Tauri runs a private Node 24 host. UI and MCP share revision checks, request receipts, project state, checkpoints, undo and redo. Session discovery uses an authenticated loopback port. One active project per profile. [Guide](../production/HOST.md) |
| 1C–1F | [Editor](../apps/editor/src/studio.js), [rig](../apps/editor/src/rig.tsx), [renderer](../production/visual.mjs), [pilot](../production/sample.mjs) | Direct the three shots in the stage. The advanced editor embeds the rig source with a bounded PNG bake. Reopen the rig to revise its skeletal work. [Visual reference](../production/VISUAL.md) |
| 2A–2C | [Sheet](../apps/editor/src/sheet.js), [compiler](../production/plan.mjs), [drawing](../apps/editor/src/drawings.js), [actions](../apps/editor/src/actions.js) | Frame-accurate sheet, sparse imports with manual conflicts, local keys, repeat and fit timing, joins, held cels, registered views, mapped mouth and eye art, authored actions and compatible starters. |
| 2D–2E | [Commands](../production/commands.mjs), [archive](../production/archive.mjs), [scratch](../production/scratch.mjs) | Shot continuation, fixed or ripple trims, camera controls, prop attachments, templates, saved usage, portable library, ZIP exchange and owner-checked temporary storage. |
| 3A–3D | [Recorder](../apps/editor/src/dialogue.js), [acting](../production/acting.mjs), [artwork](../apps/editor/src/artwork.js), [providers](../production/providers.mjs), [storage](../production/storage.mjs) | Per-character takes, regenerated mouth and gesture ranges, registered drawings, optional provider candidates, preview solo, retired take cleanup and history rebase. [Audio workflow](../production/MEDIA.md) |
| 4A–4C | [Render and verification](../production/media.mjs), [native VEGAS check](../production/HarborVegasCheck.cs), [installed check](../production/release-check.mjs) | Review notes, queued pinned output, cancel, retry against current revision, episode or range delivery, per-shot picture, aligned stems, offline practice and a local MCP registration. |

## Verified 0.6.2 results

| Verification | Observed on this PC |
| --- | --- |
| Build and install | All 42 versions agreed. TypeScript passed. The NSIS package installed silently. The SHA-256 of the setup is `C7D5C8F1F80ABD67E4F8BB2B37764002B7B54E79FDF97D7CC6A06277C50A0D77`. |
| Automated suites | 830 of 830 inherited tests and 36 of 36 studio tests passed. The 14 host tests passed again against the installed runtime. They are a subset of the 36. |
| Install and recovery | The separate test profile retained seven projects through upgrade. The extracted 0.6.1 runtime reopened all seven in a disposable copy of the pre-upgrade database. This exercises data rollback. An actual Windows installer downgrade remains untested. The regular profile launched from its desktop shortcut with an independent copy of Harbor Post saved at frame zero. |
| Portable project and MCP | 41 tools discovered. The ZIP restored with a fresh ID and identical shots and audio. The plan preview, apply and repeated request reproduced ten evaluated frames and all three source streams. Installed check |
| Three routes for one performance | [Performance correction test](../production/parity-check.py) removed the speaking actor’s two expression keys from three independent copies of the same material. Manual editing, MCP poses and plan import restored matching performances. The manual route also received an MCP edit while unsaved, then Undo, Redo, Undo, Save and reopen. The test separately asserted manual ownership and imported timing metadata before comparing the complete shots, cues, audio, sheet, rate and mix. Results |
| Picture and sound | ffprobe confirmed 240 frames at 24 fps, 1080p H.264 and stereo 48 kHz AAC, ten seconds each. VEGAS Pro 19 saved and reopened the full movie and individual shots. Both yielded frames 0, 95, 96, 167, 168 and 239. Maximum mean absolute RGB difference was 8.289 on a 255 scale. The decoded full WAV matched exactly. The sum of the three stems differed by at most one 16-bit count. Native check |

## Acceptance and open work

- Version consistency, TypeScript and 830 inherited tests in 113 files passed. Studio checks use `node --test --test-concurrency=3 production/*.test.mjs`. Coverage includes multi-client transport, stale writes, replay, crash recovery, blocked cleanup and shared audio, blocked or misdirected storage, drawing and motion boundaries, dialogue correction, consent handling and provider errors. UI fixtures simulate recording and provider responses. The installed test uses `HARBOR_TEST_NODE` and `HARBOR_TEST_RUNTIME` against the bundled files.
- [Integrated Edge checks](../production/ui-smoke.py) use a disposable localhost host. Desktop size · 900 × 600 · Recorder · Drawing · Artwork · Clip editor. These are webview frontend checks. Windows inspection separately verified startup from the installed shortcut with development tools off PATH, live MCP movement from X 350 to 570, a happy expression and a manual Undo to neutral at X 350.
- Movie verification uses a 240-frame, 1920 × 1080, 24 fps test with 48 kHz sound. Validate the viewing MP4 with ffprobe, inspect decoded cut frames and listen to the result. AAC decoding can return 256 extra padding sample frames. The aligned WAVs contain exactly 480,000 stereo sample frames. Use **Wave (Microsoft)** in VEGAS Pro 19 build 651. Scott Studios Wave shortened this test by 4,864 sample frames. The two native verification projects are test assemblies. The regular application exports an editorial package.
- Live development model discovery returned both 2.6 image models and both 2.1 Realtime candidates. Two same-prompt art requests, one per image model, ended in decoder errors. No output from either attempt was accepted. Request billing could not be established. PNG integrity checks were strengthened and tested on valid and malformed fixtures. There is no production provider winner. Real-time speech, ElevenLabs casting and conversion still need a live comparison using authorized inputs and available quota. The OpenBone mouth analyzer is the offline default. The one-line timing probe is insufficient for a production-quality lip-sync accuracy claim.
- The machine already had FFmpeg, WebView2 and VEGAS. A separate clean Windows machine, real disconnected removable drive, microphone hardware, long or high-resolution episodes, full device scaling and assistive technology remain unverified. Cross-machine storage tests used isolated local paths. No publisher signature or automatic update service is included.
- **Scope limits.** Rig playback uses a loop of up to two seconds per bake, limited to 32 MiB. Limb gestures require actual rig motion. Registered facial overlays on animated bakes may need manual cels. Automatic anatomical binding, arbitrary mesh-following substitutions, full layered package remapping and broad motion retargeting remain partial. The JSON host allows 256 MiB per request, ZIP expansion up to 512 MiB and 10,000 entries. Plan input is structured. Arbitrary prose needs translation by an agent. The guided course covers core workflows, with additional procedures in the guides. A fresh manual recreation of every performance and complete manual/MCP parity across all advanced controls remain unproven. Microphone capture, provider approval and irreversible lock remain local UI actions.
- After any schema or adapter change, rerun the suites against the installed runtime. Repeat the full delivery check only against a disposable `HarborUITest-Installed` profile and a fresh output folder. The release script creates projects, changes the active project, and writes artifacts. Do not point it at production data.

## Earlier baseline

The original branch `studio/main`, now `main`, starts at OpenBone `dbaec30ac5a7193b2c17cb81d38e9b36e1074ff6`. Retain the working changes. The local setup configures PowerShell for this machine. The following commands ran from this working tree with Node 24.24.0, pnpm 10.34.10 and stable Rust/Cargo 1.100.1 for x64 MSVC.

| Check | Result |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile` and `cargo fetch --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --target x86_64-pc-windows-msvc --quiet` | Locked dependencies installed |
| `cargo check --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --quiet -j 4` | Passed |
| `pnpm.cmd version:check` and `pnpm.cmd typecheck` | 42 version entries agree and TypeScript passed |
| `pnpm.cmd test --maxWorkers=4` | All 830 tests in 113 files passed after resolving the Windows LF and Python environment issues. Passed again after the UI edits. |
| `pnpm.cmd build` and `pnpm.cmd --filter @openbone/desktop tauri build --bundles nsis --ci` | Vite built with warnings recorded in the plan. The release build and NSIS packaging succeeded, including after the UI edits. |

The generated program is `apps/desktop/src-tauri/target/release/openbone-desktop.exe`. The unsigned setup artifact is `apps/desktop/src-tauri/target/release/bundle/nsis/OpenBone_0.5.0_x64-setup.exe` with SHA-256 `1E0280095510E144580AB24142CF33E78A9121FA71DFA1760C13ACB195379854`. These are developer outputs with upstream identity. That baseline installer was left uninstalled. The current Harbor Studio build above supersedes it and includes its own identity, profile, host and MCP launcher.

## First UI corrections

Open the built editor in an isolated browser profile and choose **Animate** on the Walker example. Resize from 1440 × 900 to 900 × 600. The fitted view keeps the subject visible. Manual zoom retains its focal point. The file name stays in the header. Resize the bottom splitter with Shift+Up, then Down. It stops at the stage minimum and reverses by 16 px. Toggle **Auto-key** and inspect its pressed state. Focus **Length** and check that the input receives edit keys.

| Owning files | Behavior |
| --- | --- |
| [App](../apps/editor/src/App.tsx), [workspace](../apps/editor/src/panels/Workspace.tsx), [styles](../apps/editor/src/styles.css) | The bottom dock spans the working area. Splitter bounds and keyboard operation follow measured available space. Preferred dock sizes survive a smaller screen. |
| [Viewport](../apps/editor/src/panels/Viewport.tsx) | New view preferences include the previous stage dimensions. Legacy camera preferences remain readable. Use **Fit** once if an old preference was already cropped. |
| [Toolbar](../apps/editor/src/panels/Toolbar.tsx), [timeline](../apps/editor/src/panels/Timeline.tsx) | The header identifies the file and modified state. The keying toggle is distinct from microphone recording. Timeline shortcuts yield to focused fields. |

Chromium checks on the compiled frontend covered 1440 × 900, 1280 × 720 and 900 × 600, splitter limits, zoom, tab switching, focused input, Auto-key and reload. At 900 × 600 the visible track area grew from 74 to 188 px and maximum dock overflow fell from 61 to 0 px. Before · After · 1280 px · 1440 px

These changes affect the editor and local view preferences. They leave the document and MCP formats unchanged. See the installed results and remaining device checks above.

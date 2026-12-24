# Harbor Studio for Windows

## Open the installed application

**1.2.0, 24 December 2026 · [Windows x64 release](https://github.com/ShootPara/harbor-studio/releases/tag/v1.2.0).** [Release checks and known limits](STATUS.md). Use **Resume** to return to your last project. Keep original artwork and recordings independently. Users still on 0.6.2 should update before locking dialogue.

Use **Start → Harbor Studio** or run `%LOCALAPPDATA%\Harbor Studio\HarborStudio.exe`. [Download the unsigned installer](https://github.com/ShootPara/harbor-studio/releases/download/v1.2.0/Harbor-Studio-1.2.0-x64-setup.exe). The published 1.1.3 release is the previous build. The executable, sample and private runtime live together. Moving the EXE alone breaks the installation.

Choose **Make a short** on Home or **Brief** inside a project to use [Director Mode](../production/DIRECTOR.md). The **Guide** tab replays the first-film exercise. Ask Codex to interpret a sentence. For manual production, choose the show, cast, movement, title and sound in the dialog. The brief itself is a note in manual mode.

1. Choose **Create practice copy**. Each click creates a separate editable copy of Harbor Post. Start first lesson instead for an empty episode. **Learn** opens the guided steps in an existing project.
2. Pick the first shot and drag Tavi. Use the episode ruler to move to a different frame. **Actor → Action** places a local clip. Select the clip to change its speed, travel or join. Choose **Shot 01** beside **Episode** to fit the current shot, then use the zoom buttons for finer timing. **Camera** changes the pinned key button to **Key camera**. Choose **Timing** for keys, markers, work range and comparison with the saved frame. Space toggles playback. Left and right arrows step. The shot frame starts at zero after every cut.
3. In shot two choose **Record**. Scrub the waveform, hold a mouth shape and save the line. Use **Draw cel** to paint a replacement at a frame. Drawings use 640-square canvases anchored at the feet. Use **Views** for additional art and mouth/eye shapes. **Rig** opens the advanced OpenBone editor. Keep the original layered art. The editable rig source and rendered cycle travel in the episode.
4. **Sheet** edits timecoded rows or previews a structured import. Written notes describe intent. They need a director or an agent to convert them into shot, actor and audio objects. Importing the [worked plan](https://github.com/ShootPara/harbor-studio/releases/download/v1.1.3/Harbor-Post.plan.json) in a new empty episode produces three shots at 24 fps. Review the preview before applying a replacement plan.
5. **Review** records frame notes. **Export** checks the episode and queues a frame, review movie, final MP4 or VEGAS handoff. Keep the studio open while exporting. A job pins the requested revision. An interrupted job can be retried on the current revision. The export panel names the actual result path. Default output goes to `%LOCALAPPDATA%\HarborStudio\Exports`.

## Save, recover and move work

The data folder **HarborStudio** has no space. The application folder **Harbor Studio** has a space. Project changes go to a local SQLite store. Ctrl S advances the saved state. File → Create checkpoint adds a named restore point. Choose Review recovery or Version history to preview the last saved state. A restore creates another revision. Ctrl Z and Ctrl Y navigate changes. Use **Review → Review final dialogue** when alternatives are present. Final lock permanently retires discarded takes from the affected history. The accepted source replaces retired audio while preserving manual performance and timing in the tested checkpoints. Keep an independent ZIP before locking if you want a separate archive.

Use **File → Export working ZIP** for a portable copy including embedded media. **Import ZIP** in the desktop UI creates a new project identity. Keep the full [practice ZIP](https://github.com/ShootPara/harbor-studio/releases/download/v1.1.3/Harbor-Post.zip) intact. Library → Browse assets → Library and temporary storage selects a removable catalogue and a dedicated scratch parent. Reconnect by library ID after drive-letter changes. Do not remove active drives during a render. The collection is independent of the editable project copy.

For repair, close Harbor Studio, wait for its session file to disappear and back up the complete data folder and any separate portable library. Run the matching setup again. For rollback use the previous installer you retained with its own pre-upgrade data copy in an isolated `HARBOR_HOME`. Avoid opening a newer database with an older program. Keep the newer copy untouched.

## Agent and provider setup

The MCP registration name is **harbor-studio**. The repository’s .mcp.json runs the source bridge with Node 24 from this directory. For ordinary edits, open a project. For a new film, studio_launch can open the installed editor and studio_director can start work with an empty profile. New MCP configuration may require a new Codex session. Other clients can run `%LOCALAPPDATA%\Harbor Studio\runtime\node.exe` with the absolute path to `runtime\mcp.mjs` as the sole argument. The adjacent `Harbor-MCP.cmd` is a stdio launcher. Ask for `studio_status`, then `studio_inspect`, and supply a fresh request ID and the expected revision for every edit. Retry only identical requests. The packaged `tools-v1.json` is the generated schema. [Command guide](../production/HOST.md) · [Fields](../production/CONTRACT.md) · [Drawing and rig controls](../production/VISUAL.md) · [Audio and VEGAS](../production/MEDIA.md).

OpenAI and ElevenLabs are optional. Use the local process environment variables `OPENAI_API_KEY` and `ELEVENLABS_API_KEY`. The studio also accepts a local provider-files.json in the profile with openaiFile and elevenlabsFile pointing to absolute paths outside Git. A provider key takes precedence when set in the process environment. [Voice permissions and setup](../production/MEDIA.md). No key is in the installer. Confirm each generation deliberately. API access, generation limits, compatible voices and charges depend on the provider. Keep a local copy of accepted source art. **+ Sound → Voice tools** handles casting. Use **Mixer → Edit** for track timing or to replace an event from a file or a pasted path. Successful image requests save the original file and a model and token receipt under `Generated Artwork` in the profile. Provider quota and temporary rate errors stop without automatic retry. The app does not measure the balance or enforce a fixed dollar limit. No online service is required to make a movie manually.

## Rebuild from the working tree

Use Windows x64 with Visual Studio 2022 C++ tools, Windows SDK, WebView2, stable MSVC Rust/Cargo, Node 24.24.0 and pnpm 10.34.10. FFmpeg and ffprobe must be available on PATH or in `C:\Program Files\ffmpeg\bin` with libx264 and AAC enabled. VEGAS Pro 19 is required only to verify that editor's workflow. The release uses Node's built-in SQLite, the Windows Canvas native library, original artwork, the original three practice clips, five Director recordings and the bundled OFL title font. [Asset credits](../production/PRACTICE.md).

Run from the directory containing package.json. Use an LF checkout and a real Python 3 interpreter for the inherited ZIP test. With build tools already on PATH, skip the first two lines. They support an optional private tool installation.

```powershell
$toolsRoot = Join-Path $env:LOCALAPPDATA 'AnimationStudio\BuildTools'
$env:Path = "$toolsRoot\python-test\Scripts;$toolsRoot\node-v24.24.0-win-x64;$toolsRoot\pnpm-10.34.10;$env:USERPROFILE\.cargo\bin;$env:Path"
$env:CARGO_BUILD_JOBS = 5
pnpm.cmd install --frozen-lockfile
pnpm.cmd version:check
pnpm.cmd typecheck
pnpm.cmd test --maxWorkers=4
node --test --test-concurrency=3 production/*.test.mjs
pnpm.cmd --filter @openbone/desktop tauri build --bundles nsis --ci
```

Tauri runs `production/package.mjs` and the editor build before packaging. Check the resulting setup in `apps/desktop/src-tauri/target/release/bundle/nsis`. Copy the studio setup to the matching folder in `dist/windows` and install it for the current user. The upstream executable and installer belong to the baseline. They do not launch the studio host.

The test-only `HARBOR_HOME` variable isolates databases and bridge discovery. For the installed host suite set `HARBOR_TEST_RUNTIME` to the installed runtime directory and `HARBOR_TEST_NODE` to its node.exe, then run `node --test production/host.test.mjs production/art-check.test.mjs`. For the performance comparison, run `py production/parity-check.py` using Python with Playwright and Edge installed. The check serves the built frontend at 127.0.0.1 on port 5180 and starts the installed host and bridge in a fresh temporary profile. It expects this release’s practice plan in place. See [status](STATUS.md) for actual results and remaining limits.

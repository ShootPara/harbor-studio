# Harbor Post from three starting points

This check rebuilds the ten-second practice film through the editor, a live MCP client and a single episode plan. The projects have distinct IDs. Each one stays editable. The packaged practice copy is opened by the comparison helper only after the three projects have been created.

## Reproduce on Windows

Use the repository root containing `package.json`. Install the Windows x64 build dependencies in [the Windows guide](BUILD-WINDOWS.md). For this check you need Node 24 with its adjacent license file, pnpm, FFmpeg with ffprobe and H.264/AAC support, Microsoft Edge and Python 3.10 or newer. The Python dependency is Playwright. The commands below stage a private runtime from source without replacing a desktop installation.

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd --filter @openbone/editor build
node production/package.mjs
py -m pip install playwright
$env:HARBOR_TEST_RUNTIME = (Resolve-Path apps/desktop/src-tauri/runtime).Path
py production/harbor-routes.py
```

For installed-runtime verification, use the same frontend build and run the last command in a new shell with `HARBOR_TEST_RUNTIME` unset. That selects `%LOCALAPPDATA%\Harbor Studio\runtime`. Set `HARBOR_FRONTEND` only to test a different directory containing the built `index.html`. Use matching frontend and runtime revisions. The editor needs the sparse pose keying introduced in 1.1.

[The driver](../production/harbor-routes.py) runs the built editor in headless Edge on loopback at `http://localhost:5180` using IPv6. Stop another development server on that address before running. The host and stdio bridge share a new temporary profile. The driver checks the host process ID, clears both provider variables for those processes and uses the bundled practice WAVs. The three movies and test projects are discarded on exit. Save the console output to keep the comparison report.

## Performance to recreate

All ranges start at zero and exclude the end. Set 1920 × 1080 at 24 fps. Give Tavi a right-facing view, Y of 942 and scale of 1.15 in both shots.

| Episode frames | Direction |
| --- | --- |
| 0–95 | **On the pier** uses the pier set. Key X at 350 on frame 0 and 940 on frame 48. Key the arm at 90° on frame 48. Hold through 95. At frame 0 choose **Action → Walk**, repeat the generated 24-frame source across 48 frames at normal speed and place it. |
| 96–167 | **There it is!** uses a fresh Tavi at X 780. Key the camera at X −160, Y −88 and Zoom 1.8. Use neutral at local 0 and happy at 24. Load the practice line, accept analyzed mouth keys and hold X on [70,72). Add blink [7,11), brow [12,22) and nod [16,32) with amounts 1, 1 and 7 respectively. The nod peaks on the expression change. |
| 168–239 | **The lighthouse** uses the tower set without actors. Start the fog signal at the cut at gain 0.35. Lay the music across the whole episode from frame zero at gain 0.24 with a 0.6-second fade out. |

The manual path starts at **New project** and enters the three directions in Sheet. The MCP path creates a shot and media skeleton, then makes individual pose, walk, expression, camera, lipsync, mouth, gesture and audio level edits. The plan path starts from an empty shot, checks a dry run and applies one replacement transaction. Both programmatic paths ask the character action generator for a fresh Walk recipe. The editor places its procedural Walk starter with Repeat enabled. Movement, timing and resulting pixels are compared independently of route-specific IDs and manual ownership flags.

## Checks and results

[The evaluator](../production/harbor-routes.mjs) uses the selected runtime. It compares every resolved camera, actor performance and full-resolution RGBA frame with the practice film. The driver verifies saves and reopening, cue owners, cut ranges, sheet content, source audio bytes, timing, levels, lip keys and corrections. It exports a separate final movie for each project and compares SHA-256 hashes of decoded YUV picture and stereo PCM across the three routes. The renderer checks cut and key boundaries, expected audio activity and silence, and permits at most 1,024 sample frames of codec padding. A failed assertion or failed job stops the run.

The installed 1.1.0 runtime and matching frontend passed for all 240 frames on each route. All three deliveries had 11 checked picture signatures, including frames 47/48, 95/96, 119/120, 167/168 and 239. Maximum mean absolute RGB signature error was 6.456 against a threshold of 15. Each AAC decode yielded 480,256 stereo sample frames at 48 kHz, including 256 padding frames. Decoded picture and sound matched across the three exports. These are within-run comparisons. Different codec versions can change encoded output.

This fixture tests the full practice performance with built-in procedural Tavi and no replacement cels, external library assets or recorded input. Physical microphone testing, VEGAS assemblies, asset migration and multi-view rigs have separate checks.


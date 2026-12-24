# Director Mode on Windows

Harbor Studio 1.2.0 · Local release candidate · [Windows setup](BUILD-WINDOWS.md) · [Commands and scene settings](../production/DIRECTOR.md) · [Status](STATUS.md)

## Make a short from a brief

Open the project folder in Codex. Use the [Harbor Director skill](../production/skills/harbor-director/SKILL.md) in a fresh session. The matching skill and the command guide travel with the Windows installation under `%LOCALAPPDATA%\Harbor Studio\runtime`. A session with the older tool list can use the bundled CLI. If the skill is outside the client's search path, point the client to that SKILL.md explicitly.

> Use Harbor Studio to make a short. Two capybaras walk from the jungle to the dry lookout. Let the small one arrive first. Finish on a close-up of the larger one. Footsteps only.

Expect two guests, a dry destination and a close-up. A clear request to finish defaults to a complete film. Ask to see the storyboard first or work together if you want to stop and make decisions. Codex selects the scene settings. The app holds the editable work and renders the review and delivery. A disconnected client can reconnect to the job. The editor must stay open during a render. A client that cannot inspect sound should leave that review open.

Try a speaking shot separately.

> Have Tavi walk to the end of the pier, point and say “There it is!” Cut to the lighthouse and play one fog signal. No music.

The included line uses the prepared reading with mouth animation. Open the result and choose Record for a different line, or use the existing casting and performance workflows. The spring's original music, footsteps and splashes are available independently. A voice exclusion belongs to the current brief only.

To direct manually, open **Make a short** from Home, then choose a show, cast, location, action, sound and title. Choose **Create storyboard**. Use **Render review**, watch and listen, and apply the cut to open the editable episode. The brief records intent. Manual controls determine the action. **Brief → Guide** replays the first exercise. **Brief → Jobs** lets you reopen a reviewed job or deliver an accepted cut. Save any manual change before asking Codex to revise that episode.

For a follow-up, select the last arrival in a spring episode and open **Brief → Current episode**. Set a delay and a large splash. The preview should retain your camera and other actors. Apply, undo, redo and reopen the episode. To change an end card, click its title track. A locked dependency or a stale revision should stop the change. Keep the original ZIP before handing a copy to another editor.

For a second correction, another delay adds to the pause already there. In a structured change, omit size to keep the existing splash or omit delay to leave its timing alone. Changing the ending preserves earlier title cards. Resolve competing end cards in the editor before retrying.

## Verify an installation

Run from the studio root after following the Windows toolchain instructions. Use a matched frontend build. The regression drivers allocate disposable profiles. Do not use a personal session for a test. Run browser checks individually because they share a local server port.

```powershell
$env:HARBOR_TEST_RUNTIME = Join-Path $env:LOCALAPPDATA 'Harbor Studio\runtime'
$env:HARBOR_TEST_NODE = Join-Path $env:HARBOR_TEST_RUNTIME 'node.exe'
$env:HARBOR_PARITY_PLAN = (Resolve-Path 'dist/windows/1.1.3/upload/Harbor-Post.plan.json').Path
node --test --test-concurrency=3 production/*.test.mjs
py production/director-ui.py
py production/parity-check.py
py production/harbor-routes.py
py production/episode-check.py
py production/timeline-check.py
py production/casting-check.py
```

For a fresh checkout, set HARBOR_PARITY_PLAN to an untouched 1.1.3 Harbor Post plan from the prior release. The [installed UI driver](../production/director-ui.py) exercises saved variants, spoken Tavi staging, preview, camera preservation, revision, undo and title editing. Its review acknowledgements are synthetic. The [job tests](../production/director-jobs.test.mjs) cover launch dependencies, isolation, interrupted work, duplicate requests, stale candidates, linked media and restored originals. The [motion tests](../production/director-stage.test.mjs) measure horizontal stance drift before the camera transform. The tolerance is 0.0000001 stage unit between consecutive planted positions in the authored cycle.

For a decoded review of a selected export, run the helper from the studio root. It writes to a fresh Review folder, checks frame bounds and preserves the source. The contact numbers below refer to the first delivered 16-second spring film. Use the actual absolute frames from the current project on another cut.

```powershell
$movie = 'dist/windows/1.2.0/Director/BOM DIA.mp4'
& ./production/director-review.ps1 -Movie $movie -ContactFrame 151,182,213,244
```

Watch the movie and compare the full stereo mix, nine-frame strips, two-second excerpts, overview and last frame. A generated review folder never sets the job's approval flags. The unchanged frame rate and the source SHA-256 are in review.json.

For live trials, each fresh session gets one brief and an empty profile. The installed CLI reads a JSON call from standard input and uses the same stdio bridge as MCP clients. It also accepts a JSON file. The [skill](../production/skills/harbor-director/SKILL.md) specifies the review sequence. Record the preview run ID, input, digest and attempt count before each change. Preserve the reviewed movie, final movie, project ZIP, manifest, any corrections and review notes. A successful technical export alone cannot qualify a film. Use an independent reviewer to check the cut, title, performance and actual sound.

The portable examples in the local version folder can be opened with **File → Import ZIP**. Re-render the restored episode before changing it to compare the original output. Keep the matching application version because procedural artwork uses the installed renderer. State from an active job, machine paths and local settings do not travel in a project ZIP.

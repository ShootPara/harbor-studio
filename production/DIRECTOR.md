# Director Mode · Harbor Studio 1.2.0

When someone asks for artist specifications or a commission brief, share both the [artist brief](https://raw.githubusercontent.com/ShootPara/harbor-studio/main/docs/artwork/Harbor-Studio-Artist-Brief.pdf) and [illustrated BOM DIA! guide](https://raw.githubusercontent.com/ShootPara/harbor-studio/main/docs/artwork/BOM-DIA-Artwork-Guide.pdf). For new artwork or a storyboard, follow the [artwork guide](https://github.com/ShootPara/harbor-studio/blob/main/docs/artwork/README.md). For a new cast, keep the shot list and plan the missing artwork separately. Publishing a character to the library does not extend the prepared show catalogue.

**Make a short** from Home or Brief. Choose Morning at the spring or Harbor Post. Enter a brief, choose actors and action settings and stage the cut. Watch the full preview with sound before confirming it. Deliver creates a new folder containing the final MP4, editable ZIP and verification manifest. A separate background job leaves your work open. Open the saved episode to edit its timeline, titles and audio. Continue using Record, voice generation, conversion, lipsync and mixer as usual. The prepared spoken line is optional. No paid requests occur in this workflow.

For ordinary sentences use Codex with the installed Harbor MCP server. See the bundled [skill](skills/harbor-director/SKILL.md). The client interprets the text. The editor and compiler require the resolved choices. In an existing workspace with a cached tool list, the included CLI uses the installed stdio bridge directly.

## Tool contract

All calls use studio_director with an action below. Supply the session returned by studio_launch or studio_status. All writes need fresh requestId values, reused only with identical payloads after losing a reply. Read the run first after interruption. A dry run makes no durable change. Jobs wait for the client at review. Closing the app during a render requires checking the failed job and resuming.

| Action | Inputs and result |
| --- | --- |
| catalogue, list, get | List shows and asset revisions, list jobs, or inspect runId and its candidate without embedded bytes. The CLI returns project details only with inspect true. |
| stage | brief and spec for a new cut, or brief, projectId, expectedRevision and change for a saved cut. Optional mode finish, storyboard or collaborate. Add dryRun true for preflight. For a new attempt on a staged job also supply runId and digest. Maximum three attempts per job. |
| preview | runId, digest. Default full review. Optional preset frame with shotId and frame, or start and end range for a partial check. Partial checks do not replace full review. |
| commit | runId, digest and review with picture and sound true and specific notes from actual playback. Returns projectId and revision. |
| deliver | runId, digest, optional absolute outputDir. Poll get until delivered. Read run.delivery.movie, zip and manifest. |
| pause, resume, cancel | runId. Resume interrupted work before another attempt. Cancel stops the run and leaves committed work intact. |

The get result contains run.id, digest, stage, attempt and revision. If stale, inspect and replan from the latest project. Check failure messages before retrying. Never approve missing evidence. Delivered describes successful technical publication. Check the decoded movie against the request before handing it over.

### Choices for spec

Use show spring or harbor, optional name and duration in seconds (8–60, default 16), music and effects booleans, exact title string or empty, titleStyle with x, y, size, color (#RRGGBB), episode-local start and exclusive end in whole frames (for the last 2 seconds of a 10-second film use 192 and 240). Natural fit on the 1920 × 1080 stage, 24 fps. Use Latin text up to 48 characters. Camera zoom 1–1.14. Voice exclusions are specific to each request.

- spring has 1–6 guests plus hosts with six seats total. guest-a is small, guest-b is larger. Use guests, hosts, destination spring or lookout, path bank or ridge, steam, pause or closeup with role ID. enterOrder and sitOrder are arrays of every arriving role exactly once. Seat indices start at 0. spacing is 320–425. phase is 0–1.
- harbor uses pierAction point, wave, nod or idle. lighthouse defaults on. signal plays one fog signal. dialogue true includes the project-owned Tavi reading “There it is!” with mouth keys. For a different reading use the regular dialogue editor and casting tools. Never pass invented speech as a prepared recording.

For a revision, change may include title, titleStyle, or role (last or one guest), delay in frames and size normal or large. Keep the character's settled hold long enough. The clip, water and attached splash cues change together. A protected actor, conflicting lock, missing place or unavailable role requires a correction to the direction. Do not remove manual work to make the command pass.

Delays add to the existing pause. Two changes of eight frames each add sixteen frames. A delay alone keeps the splash size. Changing size alone keeps the timing. To edit a final card, use `{"title":"GOODBYE!"}` for the change, or `{"title":""}` to remove it. A title revision targets the card that ends at the last frame boundary, preserving earlier cards and their font. Resolve overlapping ranges, hidden endings or multiple endings in the editor before retrying.

### Example from PowerShell

```powershell
$runtime = Join-Path $env:LOCALAPPDATA 'Harbor Studio\runtime'
'{"action":"stage","brief":"Two capybaras stop at the overlook.","spec":{"show":"spring","guests":2,"hosts":0,"destination":"lookout","music":false,"effects":false}}' | & "$runtime\node.exe" "$runtime\director-cli.mjs" -
```

The result is a staged job and digest. Changing guests to 7 returns a capacity or guest-count error without a new project. Source modules include director/jobs.mjs, compile.mjs, stage.mjs, art.mjs, titles.mjs, links.mjs and templates.mjs. New projects with Director data use archive format 2. Keep an independent profile copy before upgrading. Older applications need their matching backup. Ordinary v1 archives still open.

### Reuse and media intake

Use register with a unique name, a full show spec and requestId. The catalogue lists variants separately. Supply variantId when staging and override only selected defaults. A variant uses one of the installed shows. No new artwork is inferred. The spring characters and sets are original procedural artwork evaluated in stage units. Their cycles are stored as editable clips, keys and markers. The five packaged WAVs in shows were made for Harbor using Sound. The single foghorn is specific to Director Mode. The practice episode keeps its original soundtrack. Lilita One is distributed with its OFL in shows. Its quadratic contours are also shipped as glyphs.mjs to keep the preview independent of system font selection.

With a deliberately chosen file, import takes path and requestId. Use an absolute local PNG, JPEG, WebP, WAV, MP3 or FLAC no larger than 32 MiB. Check media.id, bytes, digest and duration or dimensions. Adopt with action adopt, mediaId, projectId, expectedRevision, requestId, shotId, a fresh id, and optionally x/y for art or start/duration in frames and bus music or sfx for sound. The target must be active. Save the resulting working revision. Use discard with mediaId and requestId for a staged item that is no longer needed. A missing or changed source requires a new selection.

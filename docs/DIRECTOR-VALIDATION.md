# Director Mode validation · 24 December 2026

[Operating guide](DIRECTOR-CHECKS.md) · [Structured calls](../production/DIRECTOR.md) · [Build](BUILD-WINDOWS.md)

## Application qualification · passed for the prepared workflows

On 24 December the owner prioritized software capability and protection of editable work over polishing the demonstration films. This decision covers the Windows application and its source on main. The separate creative consistency scorecard remains open. The films, their scores and the previous candidate's evidence are preserved below.

**Current build.** Source `963b518c6be6aa2d235129410f3455dd57f066fe`, unsigned 1.2.0 x64 installer SHA-256 `b5fabacbc1c3dcb0f01e740740233146eb5cfb0ed9753d80df177110d293bac2`. This supersedes the earlier local installer of the same version. Check the digest to distinguish them. All 86 installed runtime files matched staging. The prior installer and project database were backed up before updating. The working database hash was unchanged afterward.

An independent code review reproduced two editing defects. The supervisor changed the shared compiler and added [regression tests](../production/director-integration.test.mjs).

| User action | Correction and evidence |
| --- | --- |
| Revise, restyle or remove the end card | The old compiler replaced the entire title track. The new compiler resolves the unique visible ending by its frame range even after template IDs change. Earlier titles, locks, order and embedded font survive. Ambiguous endings and conflicting ranges fail before applying a change. |
| Delay an arrival twice or change its splash | Repeated delays now extend the generated pause. Two eight-frame adjustments matched one sixteen-frame change in keys, clip ranges, footsteps and audio. A size-only edit kept the contact frame and a delay-only edit kept the current size. |

**Checks on the corrected source and installation**

- The version check matched 41 files. Type checking and 830 editor tests in 113 files passed. An initial ZIP test invoked the Windows Python alias. Selecting the interpreter in the Windows guide resolved it without changing the test.
- All 75 production tests passed with the installed host paths selected. These include interruption and retry, stale candidates, cancellation, selection preservation, locked edits and staged media recovery. The Director UI driver checked a rejected over-capacity request, storyboard and pause, review playback loading, two commits, a manual camera edit, Undo and Redo, accented title persistence and optional speech. The parity driver matched UI, MCP and plan edits, including unsaved work.
- One isolated desktop instance launched through the installed CLI with both shows. The release driver checked the 43-tool catalogue, preflight, restore under a distinct ID, plan replay, final MP4 and VEGAS handoff. The desktop closed afterward. This checks export files without opening VEGAS. A separate rollback check read the previous project from a matching backup and confirmed that the older reader rejected the newer format.
- Replaying the 12 saved specs and two changes against their saved camera baselines through the installed compiler, storage validation, Director review and episode preflight reproduced the full project objects in the 14 original ZIPs, including embedded media. This compatibility check reused the existing decisions. It did not repeat the live creative trials or change those films. Local evidence is under `Checks/Director-Mode/qualification` in the parent workspace.

**Remaining limits.** The original viewer review and fresh two-batch requirement for a changed build still apply to formal creative qualification. Separate machines, physical removable drives and paid provider calls were outside this application check. No new model, unfamiliar cast generator or Level 3 work was introduced.

## Scope of the earlier film trials

The Level 2 brief workflow directs two prepared shows. The editor compiles and renders ordinary editable episodes. Codex chooses the show, action and sound settings and reviews the result. All production trials used regular Codex sessions with a separate Windows profile for each film. Each revision reused the intended project after a manual camera change. No level-three generation, public release, or production-model default was enabled. The new app has no dependency on a hosted planner API. The prepared sound library was produced in advance.

## Candidate history

We retained earlier attempts even when the actors, shows or prompts were replaced. Source, logs, individual briefs, reviewer records and movies are separate. The evidence root is `Checks/Director-Mode` in the parent workspace. None of its session profiles belong in source control.

| Local candidate | Actual outcome | Corrective action |
| --- | --- | --- |
| Initial, setup 4163D89C | Six initial briefs reached preview. C1 completed. D1 was effectively silent despite the declared horn. The saved variant test used a stale frontend. Sol sessions lacked audio input. The batch failed. | Rebuilt the editor, added a separate Sound foghorn for Director, checked decoded amplitude and avoided a music restart on near-length cuts. The original practice material is intact. |
| v2, 90939921 | Twelve films and two revisions delivered with Sol Medium direction and supervisor mix review. All restored. Numerical scores were 8–9. The last guest could hold its forefeet over water. The pier continued beyond the frame. | Changed the pause anchor to account for the shadow and feet. New pier cuts have a visible deck edge and a tower in the direction of the point. |
| v3, DF219F15 | Twelve films and two revisions delivered with Astra High. All 4,440 frames played in Edge with zero reported drops. ZIP restores matched. Two staged title corrections and one earlier role correction were recorded. Scores were 8–10. The B1 ripple crossed the rim onto sand during a hold, so this pair did not qualify. | Position a paused wader using the pool ellipse, lane, scale and ripple radius. Cover four durations in the stance test. |

Two earlier UI runs timed out or observed an incomplete change under load. Unmodified episode and timeline checks subsequently passed. Parity initially pointed to a missing local fixture. The default now selects the retained 1.1.3 upload plan, with an environment override for other checkouts.

## Models and review controls

The owner chose regular sessions. Persistent mode was never used. Implementation split the jobs, asset handling, motion and client work across independent workers. Shared contracts, integration and release verification stayed with the supervisor. Further sessions prepared held-out wording, tested the editor, reviewed clips and checked the camera edit. Hosts and profiles were isolated. No credentials were supplied to the production workers. The small local coding pilot was not used for cross-module integration or acceptance.

Sol 6.2 Medium and Astra 6.3 High received the same four public prompts, follow-up and two prohibited or impossible requests for a separate planning comparison. Both produced five executable supported proposals and correctly declined the missing backflip and locked contact. No false abstentions or invented moves occurred on this seven-item sample. Sol used two tool turns. Astra reported 11 seconds, two shell calls and two clock reads. Comparable model-only elapsed times, tokens, fees and cost per accepted film are unavailable. Live trials on different builds are not a controlled speed comparison.

The independent visual and audio controls used identical files. Terra 6.1 Medium and Astra 6.3 High both detected the covered greeting and accepted the clean title. Terra correctly abstained from two audio judgments because it did not receive audio here. Astra accepted the clean music and effects and rejected the version containing speech. Across accessible stimuli there were no false alarms or misses. Sol sessions also could not hear audio. This is the basis for using audio-capable Astra High on the last two candidates. It does not establish universal model or modality availability.

## Recovery and limits

The previous installer was extracted into an isolated folder. The 1.1.3 runtime read the previous project from a copy of the backed-up project database. The 1.2 runtime read identical content, imported a Director ZIP and wrote new content. The prior reader rejected that database. The prior runtime read the original project again from a separate matching backup. This exercises data recovery without replacing the working installation during the rollback test. It does not exercise a Windows uninstaller, another computer, physical removable media or a live provider.

Two concurrent cold launch calls made two windows sharing a single verified session owner. Each returned both shows. Existing MCP clients may retain their old tool list until reconnected. The installed CLI obtains a fresh stdio connection. The automated release driver compared the installed catalogue, checked plan replay, ZIP restoration and final and VEGAS exports. It did not open a new project inside VEGAS. The suite also tests interrupted rendering and commit replay, background work, conflicts, cancellations and rejected stale results.

The shipped shows are bounded. A show variant saves settings for prepared characters and actions. New art, arbitrary choreography, an unlimited catalogue of dialogue or automatic casting for an unfamiliar character are outside this workflow. The included voice is a prepared line. Use the ordinary dialogue and recording tools for different speech. This release uses an embedded title typeface and a supported Latin glyph set. Keep the matching app with a ZIP that uses procedural artwork.

## Installed candidate v4 · 1.2.0

Code commit `dc4cf5fdfe7077a8670320abbe82a842331ef9b0`. Unsigned x64 setup SHA-256 `0ae6f99a331197857da1788ad33a56529b2ddff72a8877ed0f44cc8813c9a753`. All 86 staged runtime files matched the installation. The 41 original tools remain alongside studio_launch and studio_director. The local release folder is `dist/windows/1.2.0` in the studio checkout.

The [operating guide](DIRECTOR-CHECKS.md) lists commands and environment variables. Version checking covered 41 files. Type checking and 830 tests in 113 files passed on the preceding editor build. The final change affected production staging and its test. On the installed candidate the 73 production tests passed twice, including the paused wader at four durations. The Director UI, parity, timeline, episode, Harbor routes and casting drivers passed. All three Harbor routes decoded to identical picture and audio. Casting used test providers. Repeated rollback and planning checks passed. The prior candidate supplied the concurrent launch and VEGAS export evidence on unchanged paths.

### What the two batches delivered

The private evidence is in `Checks/Director-Mode/v4` in the parent workspace. Open `Watch.html` there to compare the actual cuts in one window. Each button loads its movie, original request and corresponding archive. The sanitized `index.json` lists the artifact and runtime hashes, show files, model configuration, attempts, timings, per-film checks, contact frames, title ranges and playback measurements. The index and review reports are also beside the local examples.

Fresh Astra High sessions received plain briefs, the installed guide and skill, and a shared script for transport, capture and logging. Each supplied its own JSON choices. A, C and E started closed. B, D and F started idle. A separate tester's editor script changed and saved the camera before the R sessions. No creative hints or manual repairs were supplied. The app ran locally using the installed bridge. The harness orchestrated the tests. This does not measure automatic skill discovery in every client.

| Case | First batch | Second batch |
| --- | --- | --- |
| A | 16 s, four guests, two hosts, music and effects, BOM DIA! | 16 s, same cast count, independent title timing |
| B | 13 s, smaller arrives first, larger sits first, effects only | 12 s, same order, BOA TARDE! |
| C | 12 s, silent dry lookout and middle guest close-up | 14 s, silent ridge route and close-up |
| D | 10 s, point, lighthouse, horn and AT LAST! | 10 s, same beats |
| E | 20 s, two arrivals, one host, pause, TAKE YOUR TIME! | 14 s, solitary visitor, silent close-up, A MOMENT ALONE |
| F | 10 s, nod, spoken line, lighthouse, LAND AHEAD! | 12 s, wait without gesture, tower and horn over music |
| R | 19-frame hesitation, larger contact at frame 263 | 20-frame hesitation, larger contact at frame 264 |

Batch one delivered four of six initial films on their first staged attempt. Batch two delivered five of six. D1, D2 and F1 each used one automatic adjustment to clear the lantern or railing with the title. Thus 9/12 initial films (75%) used the first staged cut and 3/12 (25%) used one repair. Both follow-ups used their first cut, bringing the technical total to 11/14 first cuts. All 14 reached verified export. There were no blocked exports, reported stale successes or manual rescues in v4. These counts measure staged deliveries. They exclude dry runs and ordinary validation before staging and do not imply viewer acceptance.

The jobs took 41.60–128.99 seconds from creation to last update, median 84.93 seconds. This interval includes review waits and excludes initial interpretation and subsequent external checks. The movies total 72,857,916 bytes and archives 4,363,673 bytes. Each restored in a new empty store, accepted a name change and Undo, and re-rendered with identical decoded picture and PCM hashes. The comparator used the installed renderer without the original catalogue. Reproduction still requires the matching rendering code.

The camera change survived both follow-ups. The test reopened each, verified the target and affected cues against the manually edited baseline, checked Undo and Redo, saved and reopened again. The two original deliveries remained intact. The independent ZIP comparison matched 1,795 unaffected actor poses per revision, music source PCM, start, gain and fades. Both revisions moved only the last guest's contact from frame 244, with its linked action and sounds. All 14,228 measured successive planted positions in the capybara cycles differed by at most 6.36 × 10⁻¹³ stage unit after excluding the camera. This is a horizontal stance measurement. It does not measure Tavi, surface penetration or draw order.

### Review boundary

Edge played all 4,584 frames at 1×, 1920 × 1080, 24 fps, with 4,584 frame callbacks and zero reported drops. Its audio graph recorded levels on the same clock through a private stream. The source mixes cover 9,168,000 stereo sample frames at 48 kHz with zero reported clipped samples. Reviewers examined decoded sheets, individual motion sequences and listened separately to full decoded mono review copies. They did not continuously watch the synchronized picture and sound in real time. Review flags on the test jobs document the sampled checks. They cannot certify that final viewing requirement.

Visible weaknesses include a brief lead of the forefeet over the pool before spray in B1, a sharp point in D and a ripple crossing the foreground guest's back in E1 around 10.4 seconds. The E1 overlap is a drawing-order defect. Both guests remain distinct with separate seats. In R1 spray extends above the bank near 11.4 seconds. Maintain the contact and use current body depth to occlude the far ripple if revising this renderer. A new build would need a new qualifying pair.

### Earlier film review decision

Independent Astra High reviewers gave one 8, eleven 9s and two 10s, with no zero in any dimension. Both original requests and both revisions scored 9. E1 scored 8 for the ripple overlap and the long quiet tail. The independent reports are `critic1.md` and `critic2.md` in the evidence folder. Reviewers saw no disqualifying defect in the portions examined. The supervisor checked E1 frame 249 and R1 frame 273 directly and retained the finish caveat.

**Level 2 is installed for use with prepared shows. Formal qualification remains open.** Neither batch counts as a full pass under the stipulated viewing rule. Review the exact locked movies with uninterrupted picture and sound together, especially the entries, crossing and pauses, and record any disagreements against the same rubric. A change to the candidate or scoring rules requires fresh trials. Keep Level 3 deferred.

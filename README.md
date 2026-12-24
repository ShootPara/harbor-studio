<p align="center"><img src="apps/desktop/harbor.png" width="80" alt="Harbor Studio sailboat"></p>
<h1 align="center">Harbor Studio</h1>
<p align="center"><strong>A Windows animation studio for directing 2D episodes, from the first pose to the final cut.</strong></p>
<p align="center"><a href="https://github.com/ShootPara/harbor-studio/releases/latest">Download for Windows</a> · <a href="docs/BUILD-WINDOWS.md">Getting started</a> · <a href="docs/STATUS.md">Release notes</a> · <a href="production/HOST.md">MCP guide</a></p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/bom-dia-still.webp">
    <img src="docs/screenshots/bom-dia.webp" width="704" alt="BOM DIA! Four capybaras walk out of the jungle and join two friends in a steaming hot spring.">
  </picture>
</p>
<p align="center"><strong>BOM DIA!</strong> · Made in Harbor Studio · <a href="https://github.com/ShootPara/harbor-studio/releases/download/v1.2.0/BOM-DIA.mp4">Download with sound</a> (16 seconds, 1080p MP4)</p>

## Planning artwork with an artist or an agent

**Hiring an illustrator?** Send the [two-page artist brief](docs/artwork/Harbor-Studio-Artist-Brief.pdf) and [illustrated BOM DIA! breakdown](docs/artwork/BOM-DIA-Artwork-Guide.pdf) with your storyboard. The first covers a speaking character. The second shows the capybaras, facial layers, sets and water effects from the film above.

**Creating or importing the art?** Follow the [storyboard-to-character guide](docs/artwork/README.md) and [working cutout example](docs/artwork/example.md) to plan the drawings, map parts, check movement and reuse a character in another shot.

## Direct a short from a brief

[Download the Windows x64 installer](https://github.com/ShootPara/harbor-studio/releases/download/v1.2.0/Harbor-Studio-1.2.0-x64-setup.exe) for Harbor Studio 1.2.0. After installation, choose **Make a short** or ask Codex to direct a film. Try “Have two capybaras walk to the dry lookout. Close in on the smaller one. Footsteps only.” Open the result and adjust the camera by hand. [Director workflow and client skill](production/DIRECTOR.md) · [Windows setup](docs/BUILD-WINDOWS.md) · [Verification](docs/STATUS.md)

![Directing Tavi on the pier with the shot list, actor inspector and episode timeline](docs/screenshots/direct.png)

## Make your first cut

Install the Windows x64 setup and choose **Create practice copy**. Harbor Post is a ten-second film with three shots, a spoken line, music and a fog signal. The practice copy is yours to change.

1. **Direct the walk.** Click the blue walk clip. Adjust its timing, preview the join or drag an edge. Press **Ctrl Z** to undo the change.
2. **Change the reading.** Select the second shot. Choose **Record → Focus on timing**, scrub the waveform and hold a mouth shape over a few frames.
3. **Watch the cut.** Press **Space** for playback. **Export** creates a review movie, a finished MP4 or a VEGAS handoff with aligned WAV stems.

The editor, practice film, timeline and local audio analysis work offline. Movie export needs FFmpeg and ffprobe. AI artwork and voice tools are optional and use separately configured provider accounts.

| Edit an action | Direct a performance |
| --- | --- |
| [![Action timing and preview](docs/screenshots/action.png)](production/TIMELINE.md) | [![Waveform and editable mouth holds](docs/screenshots/performance.png)](production/MEDIA.md) |
| [Trim clips without restarting their motion](production/TIMELINE.md) | [Record a take and adjust dialogue](production/MEDIA.md) |

## Direct the dialogue

**Start with text.** Open **+ Sound → Voice tools** at a free frame. Generate an OpenAI reading, listen, then choose **Keep as draft** or **Use in final**. A saved draft can be approved later without recording again.

**Start with a performance.** Click a recorded line and choose **Change my voice with ElevenLabs**. Compare the new voice with your original delivery before accepting.

[Voice workflow](production/MEDIA.md) · [Provider checks](docs/VOICE-CHECK.md)

![Reviewing an OpenAI reading before approving it](docs/screenshots/openai-reading.png)

## Bring your own character

Import a transparent pose, register additional views and give each view its own moving parts. Mark a shoulder pivot, test the turn and try a generated wave. For detailed work, open the built-in OpenBone editor. You can review changed PSD layers before replacing bound artwork. [Character and rig guide](production/VISUAL.md)

![Dockside, a two-shot project using an imported transparent character and keyed camera](docs/screenshots/dockside.png)

## Direct by hand, by plan or through MCP

The [timecoded sheet](docs/screenshots/sheet.png), editor and 41 MCP tools work on the same project. A client can read the current shot, propose a change, edit a pose or queue a render. You can inspect and undo its edits. [Operation reference](production/CONTRACT.md) · [Three-route comparison](docs/HARBOR-ROUTES.md)

The [release downloads](https://github.com/ShootPara/harbor-studio/releases/latest) include **Harbor Post** and **Dockside** as movies and working archives. Choose **Import ZIP** to create an independent editable copy. Keep your original layered art and recordings.

## Build and maintain

- [Build the desktop app, install and recover projects](docs/BUILD-WINDOWS.md)
- [Test results, known limits and verification commands](docs/STATUS.md)
- [Practice assets and runtime credits](production/PRACTICE.md)

Harbor Studio builds on [OpenBone](https://github.com/UXCentury/open-bone) at `dbaec30ac5a7193b2c17cb81d38e9b36e1074ff6`. The [upstream overview](OPENBONE.md) covers its editor, animation runtimes and examples. The original [MIT license](LICENSE) and source history are retained.

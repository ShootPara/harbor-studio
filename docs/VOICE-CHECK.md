# Comparing ElevenLabs readings in Harbor Studio

24 December 2026 · Windows x64 · [Using Voice tools](../production/MEDIA.md)

For a cheap, quick draft, try **Flash v2.5**. For this performed line, **Multilingual Speech to Speech v2** kept the words clearest. These are starting points. Choose both models separately for each character.

![Comparing the original and a converted take that extends one frame beyond the cue](screenshots/voice-review.png)

## What was compared

The installed 1.1.1 provider adapter read the voice and model directories using a local key. The Codex ElevenLabs MCP connection authenticated separately. All six requests used George. The draft prompt was “There it is!” and each conversion used the same bundled practice dialogue at normal speed, zero trim and 72 frames at 24 fps. No microphone recording was submitted. Time is one observed request in milliseconds. Credits come from the response headers.

| Operation | Model ID | ms | Credits | Frames | Listening notes |
| --- | --- | ---: | ---: | ---: | --- |
| Draft | `eleven_flash_v2_5` | 537 | 5 | 26 | Clear, brisk reading |
| Draft | `eleven_multilingual_v2` | 704 | 10 | 20 | Clear, shortest reading |
| Draft | `eleven_v4` | 1,002 | 10 | 31 | More animated delivery |
| Convert | `eleven_english_sts_v2` | 1,679 | 60 | 73 | Higher, distorted voice, words difficult to verify |
| Convert | `eleven_multilingual_sts_v2` | 1,965 | 60 | 73 | Most intelligible match to the line |
| Convert | `eleven_voice_changer_v2` | 2,234 | 60 | 74 | Less distinct initial consonant |

The six calls reported 205 credits. The account usage counter did not change during the check, so the remaining balance is unconfirmed. All results decoded. A single short phrase does not establish error rates, latency distributions or a reliable ranking for other characters, languages or performances. Studio leaves model selection to the director.

## Checking the editor without incurring charges

With the [editor built](BUILD-WINDOWS.md), Edge and Python Playwright installed, run `py production/casting-check.py` from the repository root. It creates an isolated profile, intercepts generation and uses the real host to analyze, save and reopen the project. The default fixtures are local WAV files. The screenshot shows the replay interface.

To repeat the local MP3 check, set `HARBOR_VOICE_FIXTURES` to a private working directory containing `eleven_flash_v2_5.mp3` and `eleven_multilingual_sts_v2.mp3` from this comparison. This writes a screenshot and a project with embedded media to that directory. Keep them outside source control when they contain private content.

Both checks exercised permission denial, manual IDs, separate casting settings, an injected edit failure, retry without regeneration, Undo, a blocked overlapping draft and a conversion trimmed to 72 frames. Reopening retained the complete converted source, original alternative, manual mouth hold, blink, brow and nod. The MP3 replay yielded nine mouth keys. The local working ZIP passed readback and rendered to a 10-second, 240-frame 1080p movie. Preflight correctly flagged timing for review. The new voice files and edited project stay local.

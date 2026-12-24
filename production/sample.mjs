import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { analyze } from './media.mjs'
export async function pilot() {
  const actor = (id, x) => ({
    id,
    name: 'Tavi',
    kind: 'tavi',
    x,
    y: 942,
    scale: 1.15,
    view: 'right',
    rotation: 0,
    keys: [],
    clips: [],
    attach: [],
    cels: [],
  })
  const walk = actor('tavi-pier', 350),
    talk = actor('tavi-line', 780)
  walk.keys = [
    { frame: 0, x: 350 },
    { frame: 48, x: 940, arm: 90 },
    { frame: 95, x: 940, arm: 90 },
  ]
  walk.clips.push({ id: 'walk', name: 'walk', start: 0, end: 48, repeat: 2, bridge: 0, keys: [] })
  talk.keys = [
    { frame: 0, expression: 'neutral' },
    { frame: 24, expression: 'happy' },
  ]
  const audio = []
  for (const [id, bus, shotId, gain, name] of [
    ['line', 'dialogue', 'line', 1, 'There it is!'],
    ['sfx', 'sfx', 'tower', 0.35, 'Fog signal'],
    ['bed', 'music', null, 0.24, 'Morning tide'],
  ]) {
    const src =
      'data:audio/wav;base64,' +
      (await readFile(new URL('./sample/' + id + '.wav', import.meta.url))).toString('base64')
    const meta = await analyze(src, 24)
    audio.push({
      ...meta,
      id,
      bus,
      shotId,
      gain,
      name,
      src,
      trim: 0,
      speed: 1,
      fadeOut: id === 'bed' ? 0.6 : 0,
      start: 0,
      overrides: [],
      ...(id === 'line'
        ? {
            actorId: talk.id,
            text: name,
            overrides: [{ id: 'hold-rest', start: 70, end: 72, shape: 'X', manual: true }],
            acting: [
              { type: 'blink', start: 7, end: 11, amount: 1 },
              { type: 'brow', start: 12, end: 22, amount: 1 },
              { type: 'nod', start: 16, end: 32, amount: 7 },
            ],
          }
        : { mouth: [] }),
    })
  }
  const shot = (id, name, duration, actors, background = 'pier', camera = { x: 0, y: 0, zoom: 1 }) => ({
    id,
    name,
    duration,
    actors,
    background,
    camera,
  })
  return {
    id: randomUUID(),
    name: 'Harbor Post',
    width: 1920,
    height: 1080,
    fps: 24,
    shots: [
      shot('pier', 'On the pier', 96, [walk]),
      shot('line', 'There it is!', 72, [talk], 'pier', { x: -160, y: -88, zoom: 1.8 }),
      shot('tower', 'The lighthouse', 72, [], 'tower'),
    ],
    audio,
    mix: {},
    notes: [],
    practice: true,
    sheetDuration: 240,
    sheetInterval: 96,
    sheet: [
      {
        id: 'pier-row',
        start: 0,
        end: 96,
        direction: 'Tavi crosses the pier, stops and points right.',
        dialogue: '',
        sound: 'Morning tide under the episode.',
      },
      {
        id: 'line-row',
        start: 96,
        end: 168,
        direction: 'Close shot. Hold happy eyes from frame 24.',
        dialogue: 'There it is!',
        sound: '',
      },
      {
        id: 'tower-row',
        start: 168,
        end: 240,
        direction: 'Cut to the lighthouse.',
        dialogue: '',
        sound: 'Fog signal.',
      },
    ],
  }
}

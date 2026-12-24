# A first character test from two PNG layers

[Artwork guide](README.md) · [Artist brief](Harbor-Studio-Artist-Brief.pdf) · [Illustrated breakdown](BOM-DIA-Artwork-Guide.pdf)

Use this as a small test of a new character before preparing the full cast. It exercises the same plan merge, validation, pose calculation, drawing, character capture and placement functions as the studio. It uses two simple colored shapes in memory and a simulated library lookup. It never starts the app or writes a project.

## What to measure

Use square canvases with transparency. The body has a shoulder at (320, 200) and no front arm. On a second canvas the arm hangs down from that exact shoulder to a hand at (320, 300). At 90 degrees the hand must move 100 units to the right of the shoulder. A hand-held prop should go with it.

In **Build cutout** you can set both points visually. For structured plans, cutout coordinates use a height of 640, positive Y down, bottom center at (320, 640). For an untrimmed source of width W and height H with pixel point (u, v), use `x = 320 + (u - W/2) * 640/H` and `y = v * 640/H`. Apply the same conversion to the tip. For a 1280 × 1280 source, (640, 400) becomes (320, 200). Stage placement uses separate coordinates.

## Run in a source checkout

With [the development dependencies](../BUILD-WINDOWS.md) installed, run `node --input-type=module` with the following JavaScript on standard input from the repository root. Alternatively save the block as a temporary `.mjs` file in that root and run it with Node. This uses the source tree, not the installed app’s working profile.

```js
import assert from 'node:assert/strict'
import {createCanvas, loadImage} from '@napi-rs/canvas'
import {applyPlan} from './production/plan.mjs'
import {validate} from './production/storage.mjs'
import {capture, change} from './production/commands.mjs'
import {registerActions, pose, hand, prepare, draw} from './production/visual.mjs'

function layer(color, x, y, w, h) {
  const c = createCanvas(640, 640)
  const g = c.getContext('2d')
  g.fillStyle = color
  g.fillRect(x, y, w, h)
  return c.toDataURL('image/png')
}
const body = layer('#14665b', 240, 180, 90, 460)
const arm = layer('#aa0022', 315, 195, 10, 110)
const actor = registerActions({
  id: 'pilot-01', name: 'Pilot', kind: 'image', view: 'front',
  x: 960, y: 900, height: 640, scale: 1, src: body,
  views: {front: {src: body}},
  cutout: {view: 'front', arm: {src: arm, x: 320, y: 200, tipX: 320, tipY: 300}},
  keys: [{frame: 0, arm: 0}, {frame: 12, arm: 90}, {frame: 23, arm: 0}],
  clips: [], cels: [], attach: []
}, 24)
const shot = id => ({id, name: id, duration: 24, background: 'blank', actors: []})
const project = {id: 'test', name: 'Test', width: 1920, height: 1080, fps: 24,
  shots: [shot('first'), shot('second')], audio: [], mix: {}}
const plan = {version: 1, shots: [{id: 'first', actors: [actor]}]}
const result = validate(applyPlan(project, plan))
const pilot = result.shots[0].actors[0]
assert(pilot.starterActions.some(a => a.recipe === 'wave'))
assert(!pilot.starterActions.some(a => a.recipe === 'walk'))
const cache = await prepare(result, loadImage)
const ctx = createCanvas(1920, 1080).getContext('2d')
for (const [frame, x, y] of [[0, 960, 560], [12, 1060, 460], [23, 960, 560]]) {
  const point = hand(pose(pilot, frame, 24), pilot)
  assert(Math.hypot(point.x - x, point.y - y) < 0.01)
  draw(ctx, result, frame, cache)
  assert.deepEqual([...ctx.getImageData(x, y, 1, 1).data], [170, 0, 34, 255])
}
const asset = capture(result, {type: 'character', id: 'pilot', name: 'Pilot',
  shotId: 'first', actorId: pilot.id, revision: 1})
const library = {run: () => ({assets: [{...asset, libraryId: 'demo'}]})}
const placed = validate(await change(result, {command: 'place', shotId: 'second',
  id: 'pilot-02', libraryId: 'demo', assetId: 'pilot', assetRevision: 1}, library))
const copy = placed.shots[1].actors[0]
assert.equal(copy.id, 'pilot-02')
assert.equal(copy.cutout.arm.tipY, 300)
assert.equal(copy.keys.length, 0)
assert.equal(placed.shots[0].actors[0].keys.length, 3)
console.log('PASS: arm follows the shoulder, Wave available, Walk absent, clean second placement')
```

## Adapt it to a production drawing

1. Replace the two fixture data URLs with the real full-canvas PNGs. For local Node code, use `'data:image/png;base64,' + readFileSync(path).toString('base64')` with `readFileSync` imported from `node:fs`. Measure both pivots and endpoints on the delivered artwork. Replace the fixture’s color and location assertions with checks against the approved reference.
2. Match the actual frame rate and use a fresh actor ID and an existing unlocked shot ID. For a new image actor, include the returned starter data if you use this source helper. The plan merge itself does not run the cutout editor. Omit the demonstration keys when building a neutral master.
3. Send only the `plan` object in the [studio_plan request](../../production/HOST.md) alongside the current project ID, expected revision, fresh request ID and dry-run flag. Never substitute the two-shot fixture project for an existing episode. A new merge must not erase other angles or manually edited controls.
4. Verify the actual stage, a real library capture and a second placement as described in [the artwork guide](README.md#6-stage-and-reuse-the-artwork). The simulated lookup above cannot establish persistence or prove that an artist’s drawings line up.

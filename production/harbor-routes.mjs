// Launched by harbor-routes.py with the selected runtime as cwd. Use its exact
// evaluator, artwork and packaged sample as an independent reference.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const runtime = file => pathToFileURL(path.resolve(file))
const { createCanvas } = createRequire(runtime('host.mjs'))('@napi-rs/canvas')
const { draw, camera, performancePose, registerActions } = await import(runtime('visual.mjs'))
const { pilot } = await import(runtime('sample.mjs'))
const { analyze } = await import(runtime('media.mjs'))

if (process.argv[2] === 'walk') {
  const actor = JSON.parse(fs.readFileSync(0, 'utf8'))
  const spec = registerActions(actor, 24).starterActions.find(action => action.recipe === 'walk')
  assert.ok(spec && spec.sourceDuration === 24 && spec.origin === 'starter')
  process.stdout.write(spec.generatedSpec)
} else if (process.argv[2] === 'measure') {
  const media = {}
  for (const name of ['line', 'sfx', 'bed']) {
    const src = 'data:audio/wav;base64,' + fs.readFileSync('sample/' + name + '.wav').toString('base64')
    media[name] = { src, ...await analyze(src, 24) }
  }
  process.stdout.write(JSON.stringify(media))
} else {
  const routes = JSON.parse(fs.readFileSync(0, 'utf8'))
  const reference = await pilot()
  const view = () => {
    const canvas = createCanvas(1920, 1080)
    return (p, frame) => {
      draw(canvas.getContext('2d'), p, frame, new Map())
      return canvas.data()
    }
  }
  const sample = view(), candidate = view()
  let start = 0
  for (const [i, target] of reference.shots.entries()) {
    for (let local = 0; local < target.duration; local++) {
      const frame = start + local
      const expected = sample(reference, frame)
      for (const [route, p] of Object.entries(routes)) {
        const shot = p.shots[i]
        const tag = route + ' at frame ' + frame
        assert.deepEqual(camera(shot, local), camera(target, local), 'Camera ' + tag)
        for (const [j, actor] of shot.actors.entries()) {
          const acting = performancePose(p, shot, actor, local, frame)
          assert.deepEqual(acting, performancePose(reference, target, target.actors[j], local, frame), 'Pose ' + tag)
          if (i === 0) {
            if (local === 6 || local === 30) assert.ok(acting.liftR > 30, 'Walk swing ' + tag)
            if (local >= 48) assert.ok(acting.x === 940 && acting.arm === 90, 'Point ' + tag)
          } else if (i === 1) {
            assert.equal(acting.expression, local < 24 ? 'neutral' : 'happy', 'Face ' + tag)
            assert.equal(acting.blink, local >= 7 && local < 11, 'Blink ' + tag)
            assert.equal(acting.brow, local >= 12 && local < 22 ? 1 : 0, 'Brow ' + tag)
            if (local === 24) assert.equal(acting.head, 7, 'Nod ' + tag)
            if (local >= 70) assert.equal(acting.mouth, 'X', 'Correction ' + tag)
          }
        }
        assert.ok(candidate(p, frame).equals(expected), 'Uncompressed pixels ' + tag)
      }
    }
    start += target.duration
  }
  assert.equal(start, 240)
  console.log('Compared every camera, actor performance and 1920 x 1080 RGBA frame to the practice film (240 frames x 3 routes).')
}

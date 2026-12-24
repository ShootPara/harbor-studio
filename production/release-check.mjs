// Exercise installed host, bridge, archive, presets and import on the disposable UI session.
import { Client } from '../packages/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { StdioClientTransport } from '../packages/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { randomUUID as id } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
const runtime = path.join(process.env.LOCALAPPDATA, 'Harbor Studio', 'runtime')
const home = process.env.HARBOR_HOME
assert.equal(path.resolve(home), path.join(process.env.TEMP, 'HarborUITest-Installed'))
const release = path.resolve('dist/windows/1.2.0')
const outputDir = path.join(release, 'Harbor Post')
fs.mkdirSync(outputDir, { recursive: true })
const client = new Client({ name: 'release-test', version: '1.2.0' })
await client.connect(
  new StdioClientTransport({
    command: path.join(runtime, 'node.exe'),
    args: [path.join(runtime, 'mcp.mjs')],
    env: { HARBOR_HOME: home },
  }),
)
const call = async (op, args = {}) => {
  const r = (await client.callTool({ name: 'studio_' + op, arguments: args })).structuredContent
  if (!r?.ok) throw Error(op + ' ' + r?.code + ' ' + r?.message)
  return r
}
const tools = (await client.listTools()).tools
const expected = JSON.parse(fs.readFileSync(path.join(runtime,'tools-v1.json'))).tools
assert.deepEqual(tools.map(t=>t.name),expected.map(t=>t.name))
for(const name of ['studio_plan','studio_create','studio_status','studio_director','studio_launch'])assert.ok(tools.some(t=>t.name===name))
const result = { toolCount: tools.length, checks: [] }
const report = (msg) => {
  console.log(msg)
  result.checks.push(msg)
}
const load = (module) => import(pathToFileURL(path.join(runtime, module)).href)
try {
  const old = await call('projects')
  report('Project count after upgrade ' + old.projects.length)
  const { pilot } = await load('sample.mjs')
  const { draw, prepare } = await load('visual.mjs')
  const { createCanvas, loadImage } = await load('node_modules/@napi-rs/canvas/index.js')
  const project = await pilot(),
    projectId = project.id
  const r = await call('create', { project, requestId: id() })
  const target = { projectId, expectedRevision: r.revision }
  const { issues } = await call('preflight', { projectId })
  assert(!issues.some((i) => i.severity === 'error'), JSON.stringify(issues))
  report('Preflight passed')
  const zip = await call('zip', { ...target, outputDir })
  const open = await call('unzip', { path: zip.path, requestId: id(), asNew: true })
  const restored = (await call('inspect', { includeMedia: true })).project
  assert.notEqual(restored.id, projectId)
  assert.deepEqual(restored.audio, project.audio)
  assert.deepEqual(restored.shots, project.shots)
  report('Verified ZIP fully restored under an independent ID')
  const plan = {
    version: 1,
    replace: true,
    fps: 24,
    ...Object.fromEntries(
      ['audio', 'shots', 'mix', 'sheet', 'sheetInterval', 'sheetDuration', 'notes'].map((k) => [k, project[k]]),
    ),
  }
  fs.writeFileSync(path.join(outputDir, 'Harbor Post.plan.json'), JSON.stringify(plan, null, 2))
  const empty = {
    id: id(),
    name: 'Plan import',
    fps: 24,
    width: 1920,
    height: 1080,
    audio: [],
    mix: {},
    shots: [{ id: 'empty', name: 'Empty', duration: 24, actors: [] }],
  }
  await call('create', { project: empty, requestId: id() })
  const change = { projectId: empty.id, expectedRevision: 1, requestId: id(), plan }
  await call('plan', { ...change, dryRun: true, requestId: id() })
  await call('plan', change)
  assert((await call('plan', change)).replayed)
  const compiled = (await call('inspect', { includeMedia: true })).project
  const cutFrames = [0, 47, 48, 95, 96, 119, 120, 167, 168, 239]
  const frames = async (p) => {
    const c = createCanvas(480, 270),
      ctx = c.getContext('2d'),
      cache = await prepare(p, loadImage)
    return cutFrames.map((f) => {
      draw(ctx, { ...p, width: 480, height: 270 }, f, cache)
      return c.toBuffer('image/png')
    })
  }
  const originals = await frames(project),
    replay = await frames(compiled)
  assert(originals.every((a, i) => a.equals(replay[i])))
  assert(project.audio.every((c, i) => c.src === compiled.audio[i].src))
  report('Plan preview, commit and identical retry matched 10 evaluated frames and 3 audio sources')
  await call('open', { projectId })
  for (const preset of ['final', 'vegas']) {
    const { jobId } = await call('render', { ...target, preset, outputDir, requestId: id() })
    let job
    for (let i = 0; i < 180; i++) {
      await sleep(1000)
      job = (await call('status')).jobs.find((j) => j.id === jobId)
      if (['completed', 'failed', 'cancelled'].includes(job.state)) break
    }
    assert.equal(job.state, 'completed', job.message)
    result[preset] = job.result.verification
    const artifact = path.join(outputDir, preset === 'final' ? 'Harbor Post.mp4' : 'VEGAS')
    if (!fs.existsSync(artifact)) fs.renameSync(job.result.path, artifact)
    report('Verified ' + preset + ' delivery')
  }
  const archive = path.join(outputDir, 'Harbor Post.zip')
  if (!fs.existsSync(archive)) fs.renameSync(zip.path, archive)
  fs.writeFileSync(path.join(outputDir, 'verification.json'), JSON.stringify(result, null, 2))
} finally {
  await client.close()
}

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
process.chdir(path.join(import.meta.dirname, '..'))
const runtime = 'apps/desktop/src-tauri/runtime'
fs.mkdirSync(runtime, { recursive: true })
const copy = (source, to) => fs.cpSync(source, path.join(runtime, to), { recursive: true, dereference: true })
copy(process.execPath, 'node.exe')
copy(path.join(path.dirname(process.execPath), 'LICENSE'), 'Node-LICENSE.txt')
for (const item of ['director','shows','skills','director-cli.mjs']) copy('production/'+item,item)
for (const f of ['DIRECTOR.md','HOST.md', 'CONTRACT.md', 'VISUAL.md', 'PRACTICE.md', 'MEDIA.md', 'TIMELINE.md']) copy('production/' + f, f)
const { rpc } = await import('./rpc.mjs')
const schema = await rpc({ id: 1, jsonrpc: '2.0', method: 'tools/list' })
fs.writeFileSync(runtime + '/tools-v1.json', JSON.stringify(schema.result, null, 2))
fs.writeFileSync(runtime + '/Harbor-MCP.cmd', '@echo off\r\n"%~dp0node.exe" "%~dp0mcp.mjs"\r\n')
copy('LICENSE', 'OpenBone-LICENSE.txt')
for(const part of ['lib','package.json','LICENSE']) copy('node_modules/pngjs/'+part,'node_modules/pngjs/'+part)
for (const mod of ['canvas', 'canvas-win32-x64-msvc']) {
  const name = '@napi-rs/' + mod
  const d = 'node_modules/.pnpm/@napi-rs+' + mod + '@0.1.100/node_modules/' + name
  fs.mkdirSync(runtime + '/node_modules/@napi-rs/' + mod, { recursive: true })
  for (const file of fs.readdirSync(d))
    if (fs.statSync(d + '/' + file).isFile()) copy(d + '/' + file, 'node_modules/' + name + '/' + file)
}
for (const name of ['line', 'bed', 'sfx']) copy('production/sample/' + name + '.wav', 'sample/' + name + '.wav')
for (const file of [
  'acting',
  'archive',
  'commands',
  'decode',
  'host',
  'mcp',
  'media',
  'openbone-lipsync',
  'plan',
  'providers',
  'rpc',
  'sample',
  'scratch',
  'storage',
  'visual',
])
  copy('production/' + file + '.mjs', file + '.mjs')
const { createCanvas } = createRequire(path.resolve(runtime, 'host.mjs'))('@napi-rs/canvas')
const logo = createCanvas(1024, 1024),
  ctx = logo.getContext('2d')
ctx.fillStyle = '#122436'
ctx.beginPath()
ctx.roundRect(0, 0, 1024, 1024, 224)
ctx.fill()
ctx.beginPath()
ctx.moveTo(215, 667)
ctx.lineTo(520, 113)
ctx.lineTo(520, 667)
ctx.fillStyle = '#65dfcf'
ctx.fill()
ctx.beginPath()
ctx.moveTo(580, 253)
ctx.lineTo(862, 667)
ctx.lineTo(580, 667)
ctx.fillStyle = '#ffbd63'
ctx.fill()
ctx.fillStyle = '#eefffc'
ctx.beginPath()
ctx.roundRect(153, 726, 718, 99, 50)
ctx.fill()
fs.writeFileSync('apps/desktop/harbor.png', logo.toBuffer('image/png'))

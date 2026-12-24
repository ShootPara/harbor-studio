import { Client } from '../packages/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { StdioClientTransport } from '../packages/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
const runtime = path.join(process.env.LOCALAPPDATA, 'Harbor Studio', 'runtime')
if (!process.env.HARBOR_HOME?.includes('HarborUITest-Installed')) throw Error('Isolated profile required.')
const client = new Client({ name: 'harbor-desktop-tests', version: '1.1.2' })
await client.connect(
  new StdioClientTransport({
    command: path.join(runtime, 'node.exe'),
    args: [path.join(runtime, 'mcp.mjs')],
    env: { HARBOR_HOME: process.env.HARBOR_HOME },
  }),
)
const api = async (op, args = {}) => {
  const r = (await client.callTool({ name: 'studio_' + op, arguments: args })).structuredContent
  if (!r.ok) throw Error(r.message)
  return r
}
try {
  const { projectId, revision, selection } = await api('status')
  console.log('tools', (await client.listTools()).tools.length, 'revision', revision, 'selection', selection)
  const params = { projectId, expectedRevision: revision, requestId: crypto.randomUUID() }
  const op = process.argv[2]
  if (op === 'pose')
    console.log(
      'Changed to',
      (
        await api('pose', {
          ...params,
          shotId: 'pier',
          actorId: 'tavi-pier',
          frame: 0,
          pose: { x: 570, expression: 'happy' },
        })
      ).revision,
    )
  if (op === 'undo') console.log('Undone', (await api('undo', params)).revision)
  if (op === 'movie') {
    const { jobId } = await api('render', { ...params, preset: 'final' })
    for (let i = 0; i < 120; i++) {
      await sleep(1000)
      const j = (await api('status')).jobs.find((x) => x.id === jobId)
      if (j.state === 'completed') {
        console.log(j.result.path, JSON.stringify(j.result.verification).slice(0, 550))
        break
      }
      if (j.state === 'failed' || i === 119) throw Error(j.message || 'Timed out')
    }
  }
  if (op === 'zip') console.log((await api('zip', { projectId, expectedRevision: revision })).path)
} finally {
  await client.close()
}

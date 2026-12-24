// Minimal installed stdio MCP client for shells and agents with cached schemas.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import path from 'node:path'
const arg=process.argv[2]
if (!arg) {
  console.log('Pass JSON via stdin (-) or a JSON file. Use {"action":"catalogue"} to get started. See DIRECTOR.md.')
  process.exit(0)
}
const args=JSON.parse(readFileSync(arg==='-'?0:arg,'utf8').replace(/^\uFEFF/,''))
const client=spawn(process.execPath,[path.join(import.meta.dirname,'mcp.mjs')],{stdio:['pipe','pipe','inherit'],windowsHide:true})
const lines=createInterface({input:client.stdout})[Symbol.asyncIterator]()
let serial=0
async function send(method,params){
  client.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++serial,method,params})+'\n')
  const response=await lines.next()
  if(response.done)throw Error('Bridge closed. Reconnect and check the run list.')
  const msg=JSON.parse(response.value)
  if(msg.error)throw Error(msg.error.message)
  return msg.result
}
async function tool(name,input={}){
  const r=await send('tools/call',{name,arguments:input})
  const data=r.structuredContent
  if(!data.ok)throw Error(JSON.stringify(data))
  return data
}
try{
  await send('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'harbor-director',version:'1'}})
  client.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n')
  const status=await tool('studio_launch')
  if(!status.directorVersion)throw Error('Upgrade the running copy of Harbor Studio for Director Mode.')
  const {wait=true,inspect=false,...input}=args
  input.sessionId=status.sessionId
  if(!['list','get','catalogue'].includes(input.action)&&!input.requestId)input.requestId=randomUUID()
  let data=await tool('studio_director',input)
  const until=Date.now()+600000
  while(wait && ['previewing','delivering'].includes(data.run?.stage)){
    if(Date.now()>until)throw Error('Still processing. Use get on '+data.run.id)
    await sleep(900)
    data=await tool('studio_director',{sessionId:status.sessionId,action:'get',runId:data.run.id})
  }
  if(!inspect)delete data.project
  console.log(JSON.stringify({...data,requestId:input.requestId}))
  if(data.run?.stage==='failed')process.exitCode=1
}finally{client.stdin.end()}

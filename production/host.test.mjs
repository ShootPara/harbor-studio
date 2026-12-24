import {test} from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import fs from "node:fs"
import os from "node:os"
import {once} from "node:events"
import {spawn} from "node:child_process"
import {setTimeout as sleep} from "node:timers/promises"
import {Client} from "../packages/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js"
import {StdioClientTransport} from "../packages/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js"
import {StreamableHTTPClientTransport} from "../packages/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js"
import {acting} from "./acting.mjs"
import {openStore,requestHash} from "./storage.mjs"
import {actorPose} from "./visual.mjs"
import {openScratch} from "./scratch.mjs"
import {sha,zip} from "./archive.mjs"

const runtime=process.env.HARBOR_TEST_RUNTIME||import.meta.dirname
const exe=process.env.HARBOR_TEST_NODE||process.execPath
const base=()=>({id:"project-a",name:"Harbor",width:320,height:180,fps:24,mix:{},audio:[],
  shots:[{id:"pier",name:"Pier",duration:96,background:"pier",camera:{x:0,y:0,zoom:1},
    actors:[{id:"tavi",kind:"tavi",name:"Tavi",x:100,y:720,keys:[],clips:[],cels:[],attach:[]}]}]})
async function setup(t) {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),"harbor-host-test-"))
  const session=path.join(home,"session.json")
  const env={...process.env,HARBOR_HOME:home}
  const launch=()=>spawn(exe,[path.join(runtime,"host.mjs"),String(process.pid)],{env,stdio:["ignore","ignore","inherit"],windowsHide:true})
  const clients=[]
  let child,live
  const stop=async()=>{
    if(child?.exitCode==null && child?.signalCode==null && child) {
      const closed=once(child,"close")
      child.kill("SIGKILL")
      await closed
    }
  }
  async function start() {
    await stop()
    child=launch()
    for(let i=0;i<200;i++) {
      if(fs.existsSync(session)){
        const info=JSON.parse(fs.readFileSync(session))
        if(info.pid===child.pid) {
          live={...info,base:"http://127.0.0.1:"+info.port,headers:{authorization:"Bearer "+info.token}}
          return
        }
      }
      await sleep(30)
    }
    throw Error("Host failed to start")
  }
  t.after(async()=>{
    await Promise.all(clients.map(c=>c.close()))
    await stop()
    fs.rmSync(home,{recursive:true,force:true,maxRetries:5})
  })
  await start()
  const api=async(op,params={})=>{
    const res=await fetch(live.base+"/api",{method:"POST",headers:live.headers,body:JSON.stringify({op,...params})})
    return res.json()
  }
  async function connect(http=false) {
    const c=new Client({name:"harbor-acceptance",version:"1.0.0"})
    clients.push(c)
    const transport=http?new StreamableHTTPClientTransport(new URL(live.base+"/mcp"),{requestInit:{headers:live.headers}}):
      new StdioClientTransport({command:exe,args:[path.join(runtime,"mcp.mjs")],env})
    await c.connect(transport)
    const tools=await c.listTools()
    assert(tools.tools.some(row=>row.name==="studio_pose"))
    return async(op,args={})=>{
      const result=await c.callTool({name:"studio_"+op,arguments:args})
      const value=result.structuredContent
      assert.deepEqual(value,JSON.parse(result.content[0].text))
      assert.equal(result.isError,!value.ok)
      return value
    }
  }
  return {connect,api,start,launch,home,live}
}
test("one editor, authenticated loopback, two concurrent stdio clients and Streamable HTTP",async t=>{
  const {api,launch,live,connect,start}=await setup(t)
  const second=launch()
  assert.equal((await once(second,"exit"))[0],0)
  assert.equal((await fetch(live.base+"/api",{method:"POST"})).status,401)
  assert.equal((await fetch(live.base+"/api",{method:"POST",headers:{origin:"https://invalid.example",...live.headers}})).status,403)
  assert.equal((await fetch(live.base+"/sample/line.wav")).status,200)
  const [a,b,c]=await Promise.all([connect(),connect(),connect(true)])
  for(const client of [a,b,c]) assert.equal((await client("status")).sessionId,live.sessionId)
  const {projectId}=await a("create",{requestId:"new",project:base()})
  assert.equal(projectId,"project-a")
  const req={requestId:"key",projectId,expectedRevision:1,shotId:"pier",actorId:"tavi",frame:6,pose:{arm:48}}
  const [x,y]=await Promise.all([a("pose",req),b("pose",req)])
  assert.equal(x.revision,2)
  assert.equal(y.revision,2)
  assert(x.replayed||y.replayed)
  assert.equal((await b("pose",{...req,requestId:"other"})).code,"REVISION_CONFLICT")
  assert.equal((await b("pose",{...req,frame:7})).code,"REQUEST_CONFLICT")
  const {project}=await api("get")
  assert.deepEqual(project.shots[0].actors[0].keys,[{arm:48,frame:6}])
  project.shots[0].actors[0].keys[0].arm=65
  assert.equal((await api("edit",{project,projectId,requestId:"manual",expectedRevision:2})).revision,3)
  assert.equal((await c("inspect")).project.shots[0].actors[0].keys[0].arm,65)
  assert.equal((await c("undo",{projectId,requestId:"undo",expectedRevision:3})).revision,4)
  assert.equal((await a("inspect")).project.shots[0].actors[0].keys[0].arm,48)
  await start()
  const after=await b("status")
  assert.notEqual(after.sessionId,live.sessionId)
  assert.equal(after.revision,4)
  assert.equal(after.savedRevision,1)
  assert.equal((await b("pose",req)).replayed,true)
  assert.equal((await a("redo",{projectId,requestId:"redo",expectedRevision:4})).revision,5)
  assert.equal((await b("save",{projectId,requestId:"save",expectedRevision:5})).savedRevision,5)
  await start()
  assert.equal((await a("open",{projectId})).savedRevision,5)
  assert.equal((await b("inspect")).project.shots[0].actors[0].keys[0].arm,65)
})
test("checkpoints, bulk rollback, lock strips retired audio, verified ZIP and corruption rejection",async t=>{
  const {api,home,start}=await setup(t)
  const p=base()
  p.audio=[{id:"cue",name:"Test",bus:"dialogue",shotId:"pier",actorId:"tavi",start:0,duration:24,
    src:"data:audio/wav;base64,"+fs.readFileSync(path.join(runtime,"sample","line.wav")).toString("base64")}]
  const original=p.audio[0].src
  const {projectId}=await api("create",{project:p,requestId:"create"})
  const args={projectId,expectedRevision:1}
  const point=await api("checkpoint",{...args,name:"Original"})
  assert.equal(point.checkpoint.name,"Original")
  const edit={...args,plan:{version:1,shots:[{id:"pier",name:"Revised"}]}}
  assert.equal((await api("applyPlan",{...edit,dryRun:true})).committed,false)
  const bad=await api("applyPlan",{...args,plan:{version:1,shots:[{id:"pier",duration:-1}]}})
  assert.equal(bad.code,"INVALID_PLAN")
  assert.equal((await api("checkpoints")).checkpoints.length,2)
  assert.equal((await api("applyPlan",edit)).revision,2)
  assert.equal((await api("zip")).code,"UNSAVED")
  p.shots[0].name="Revised"
  const takes=[{src:original,takeId:"old"}]
  p.audio[0].src="data:audio/wav;base64,"+fs.readFileSync(path.join(runtime,"sample","sfx.wav")).toString("base64")
  const altered=await api("lock",{projectId,project:p,expectedRevision:2})
  assert.equal(altered.code,"LOCK_CHANGED")
  p.audio[0].takes=takes
  const replace=await api("edit",{projectId,project:p,expectedRevision:2})
  assert.equal(replace.revision,3)
  delete p.audio[0].takes
  const req={projectId,project:p,expectedRevision:3,requestId:"lock"}
  const lock=await api("lock",req)
  assert.equal(lock.savedRevision,4,lock.message)
  assert.equal(lock.canUndo,true)
  assert.equal(lock.lastLock.retired,1)
  assert.equal(lock.pendingCleanup,0)
  await start()
  assert.equal((await api("lock",req)).replayed,true)
  assert.equal((await api("status")).savedRevision,4)
  assert.equal((await api("create",{project:{...p,shots:base().shots,audio:[{...p.audio[0],src:original}]},requestId:"create"})).code,"RETIRED_REQUEST")
  const undo=await api("undo",{projectId,expectedRevision:4})
  assert.equal(undo.project.shots[0].name,"Pier")
  assert.equal(undo.project.audio[0].src,p.audio[0].src)
  const redo=await api("redo",{projectId,expectedRevision:5})
  assert.equal(redo.savedRevision,6)
  const preview=await api("preview",{checkpointId:point.checkpoint.id})
  assert.equal(preview.project.audio[0].src,p.audio[0].src)
  const marker=original.slice(70000,70064)
  assert(!p.audio[0].src.includes(marker))
  assert(!fs.readFileSync(path.join(home,"projects.sqlite")).includes(marker))
  const packed=await api("zip")
  assert(packed.ok)
  const same=await api("unzip",{path:packed.path})
  assert.equal(same.project.id,p.id)
  const fork=await api("unzip",{path:packed.path,asNew:true})
  assert.notEqual(fork.project.id,p.id)
  assert.equal(fork.project.audio[0].src,p.audio[0].src)
  fs.truncateSync(packed.path,100)
  assert.equal((await api("unzip",{path:packed.path,asNew:true})).code,"INVALID_ARCHIVE")
  assert.equal((await api("list")).projects.length,2)
})
test("library relocation, immutable revisions, distinct transitive usage and a wrong library",async t=>{
  const {api,home}=await setup(t)
  const {libraryId,libraryRoot}=await api("status")
  const pub=asset=>api("publish",{asset})
  assert.equal((await pub({id:"lamp",name:"Lamp",revision:1})).revision,1)
  assert.equal((await pub({id:"lamp",name:"Lamp",revision:1})).code,"ASSET_CONFLICT")
  assert.equal((await pub({id:"lamp",name:"Lamp",revision:2})).revision,2)
  assert.equal((await pub({id:"pier",name:"Set",dependencies:[{assetId:"lamp",revision:1}]})).revision,1)
  const p=base()
  p.shots[0].actors.push(...["a","b"].map(id=>({id,libraryId,assetId:"pier",assetRevision:1})))
  await api("create",{project:p})
  const moved=path.join(home,"Moved")
  fs.renameSync(libraryRoot,moved)
  assert.equal((await api("library")).code,"LIBRARY_OFFLINE")
  assert.equal((await api("mount",{path:moved,libraryId:"different"})).code,"LIBRARY_MISMATCH")
  assert.equal((await api("mount",{path:moved,libraryId})).libraryId,libraryId)
  const lamps=await api("library",{query:"lamp",allRevisions:true})
  assert.equal(lamps.assets.length,2)
  for(const item of lamps.assets) {
    assert.equal(item.projectCount,1)
    assert.deepEqual(item.usedBy,["pier"])
  }
})
test("per-cue lock preserves shared audio, rejects unreadable takes and retires the last use",async t=>{
  const {api}=await setup(t)
  const project=base()
  const src=name=>"data:audio/wav;base64,"+fs.readFileSync(path.join(runtime,"sample",name+".wav")).toString("base64")
  const raw=src("sfx"),converted=src("line")
  const cue={id:"one",bus:"dialogue",start:0,duration:24,src:converted,takes:[{src:raw,takeId:"old"}]}
  const other={id:"two",bus:"sfx",start:32,duration:24,src:raw,takes:[{src:raw,takeId:"same"}]}
  project.audio=[cue,other]
  const {projectId}=await api("create",{project})
  delete cue.takes
  const first=await api("lock",{projectId,project,expectedRevision:1,cueId:"one"})
  assert.equal(first.lastLock.shared,1)
  assert.equal(first.lastLock.retired,0)
  assert.equal(first.project.audio[1].takes.length,1)
  other.src="data:audio/wav;base64,YWJj"
  await api("edit",{projectId,project,expectedRevision:2})
  delete other.takes
  const failed=await api("lock",{projectId,project,expectedRevision:3,cueId:"two"})
  assert.equal(failed.code,"TAKE_UNREADABLE")
  assert.equal((await api("get")).project.audio[1].takes.length,1)
  other.src=converted
  other.takes=[{src:raw}]
  await api("edit",{projectId,project,expectedRevision:3})
  delete other.takes
  const second=await api("lock",{projectId,project,expectedRevision:4,cueId:"two"})
  assert.equal(second.lastLock.retired,2)
  assert.equal(second.project.audio[0].src,converted)
  assert.equal(second.pendingCleanup,0)
})
test("durable pending retirement survives a blocked cleanup and restart without deleting raw-as-final",async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),"harbor-lock-test-"))
  let store=openStore(home)
  t.after(()=>{store.db.close();fs.rmSync(home,{recursive:true,force:true,maxRetries:5})})
  const project=base()
  const src=name=>"data:audio/wav;base64,"+fs.readFileSync(path.join(runtime,"sample",name+".wav")).toString("base64")
  const accepted=src("line")
  project.audio=[{id:"raw",origin:"recording",start:0,duration:24,takeId:"raw-1",src:accepted,takes:[{src:accepted},{src:src("sfx")}]}]
  for(const op of ["create","lock"]) {
    if(op==="lock")delete project.audio[0].takes
    const a={op,projectId:project.id,expectedRevision:1,project}
    store.mutate(a,project,requestHash(a))
  }
  const count=()=>store.db.prepare("SELECT COUNT(*) AS n FROM media").get().n
  assert.equal(count(),2)
  store.db.exec("CREATE TEMP TRIGGER stop_cleanup BEFORE DELETE ON media BEGIN SELECT raise(ABORT,'retry'); END")
  assert.equal(store.cleanup(project.id),1)
  assert.equal(store.meta(project.id).savedRevision,2)
  store.db.close()
  store=openStore(home)
  assert.equal(store.state(store.meta(project.id)).pendingCleanup,0)
  assert.equal(store.read(project.id).audio[0].src,accepted)
  assert.equal(count(),1)
})
test("lock stops pending renders and refuses a stale export",async t=>{
  const {api}=await setup(t)
  const {project}=await api("pilot")
  const {projectId}=await api("create",{project})
  const args={projectId,expectedRevision:1,preset:"review"}
  const running=await api("render",{...args,requestId:"first"})
  const queued=await api("render",{...args,requestId:"second"})
  assert(running.jobId && queued.jobId)
  const locked=await api("lock",{projectId,project,expectedRevision:1,cueId:"line"})
  assert.equal(locked.savedRevision,2,locked.message)
  const status=await api("status")
  assert.equal(status.jobs.find(j=>j.id===queued.jobId).state,"cancelled")
  assert(!status.jobs.some(job=>["running","queued","cancelling"].includes(job.state)))
  assert.equal((await api("render",{...args,requestId:"stale"})).code,"REVISION_CONFLICT")
})
test("acting is deterministic, range-aware and preserves manual and locked keys",()=>{
  const kept=[{id:"locked",type:"blink",start:10,end:16,locked:true},{id:"manual",type:"nod",start:4,end:17,manual:true}]
  const cue={id:"line",duration:112,acting:kept,waveform:[0,.1,.8,.5,.2,1]}
  cue.acting=acting(cue,24)
  assert(cue.acting.length>2)
  assert.deepEqual(acting(cue,24),cue.acting)
  const filtered=acting(cue,24,{channels:[]})
  assert.deepEqual(filtered,[kept[1],kept[0]])
  const changed=acting(cue,24,{channels:["nod"],seed:5,start:20,end:48})
  assert.deepEqual(changed.filter(e=>e.type!=="nod"),cue.acting.filter(e=>e.type!=="nod"))
})
test("pilot dialogue generation and manual hold, duplicate render retry, pinned frame output, scratch cleanup",async t=>{
  const {api,connect}=await setup(t)
  const mcp=await connect()
  const {project}=await api("pilot")
  assert(project)
  const {projectId}=await api("create",{project})
  const req={projectId,cueId:"line"}
  const mouth=await mcp("mouth",{...req,requestId:"hold",expectedRevision:1,event:{id:"hold",shape:"B",start:4,end:8}})
  assert.equal(mouth.revision,2,mouth.message)
  const lips=await mcp("lipsync",{...req,requestId:"lips",expectedRevision:2})
  assert.equal(lips.revision,3,lips.message)
  const acts=await mcp("acting",{...req,requestId:"acts",expectedRevision:3,options:{channels:["blink"]}})
  assert.equal(acts.revision,4,acts.message)
  const cue=(await mcp("inspect",req)).project.audio[0]
  assert.equal(cue.overrides[0].shape,"B")
  assert(!cue.src)
  assert(cue.mouth.length)
  const args={projectId,requestId:"png",expectedRevision:4,shotId:"line",frame:5,preset:"frame"}
  const render=await mcp("render",args)
  assert.equal((await mcp("render",args)).jobId,render.jobId)
  let status,job
  for(let i=0;i<100;i++) {
    status=await api("status")
    job=status.jobs.find(j=>j.id===render.jobId)
    if(job.state==="completed"||job.state==="failed") break
    await sleep(50)
  }
  assert.equal(job.state,"completed",job.message)
  assert.equal(job.result.revision,4)
  assert(fs.existsSync(job.result.path))
  assert.deepEqual(fs.readdirSync(status.scratchDir),[])
})
test("MCP selection intent, template, reusable set, action, expression, performance timing and mix",async t=>{
  const {api,connect}=await setup(t)
  const mcp=await connect()
  const {project}=await api("pilot")
  const {projectId}=await mcp("create",{project,requestId:"pilot"})
  const {libraryId,openSerial}=await mcp("status")
  assert.equal(openSerial,1)
  const actor={shotId:"pier",actorId:"tavi-pier"}
  assert.equal((await mcp("select",{projectId,...actor,frame:12})).selection.serial,1)
  await api("select",{projectId,...actor,frame:24})
  assert.equal((await mcp("status")).selection.serial,1)
  assert.equal((await mcp("select",{projectId,...actor,frame:96})).code,"INVALID_RANGE")
  const previous={projectId,expectedRevision:1}
  for(const type of ["character","set","pose","expression","template","action"]) {
    const res=await mcp("capture",{...actor,...previous,id:type,libraryId,type,name:"Harbor "+type,requestId:"add-"+type,revision:1})
    assert(res.ok,res.message)
  }
  const request={id:"episode-2",name:"Episode 2",requestId:"episode-2",libraryId,assetId:"template",assetRevision:1}
  const fork=await mcp("from_template",request)
  assert.equal(fork.projectId,"episode-2",fork.message)
  assert.equal((await mcp("inspect")).project.audio.length,0)
  assert.equal((await mcp("from_template",request)).replayed,true)
  await mcp("open",{projectId})
  assert.equal((await api("status")).openSerial,3)
  let rev=1
  async function write(tool,args) {
    const r=await mcp(tool,{...args,projectId,expectedRevision:rev,requestId:"mcp"+rev})
    assert.equal(r.revision,rev+1,r.message)
    rev++
  }
  const shotId="tower"
  for(const type of ["set","character","pose","expression","action"]) {
    await write("place",{id:"use-"+type,shotId,libraryId,assetId:type,assetRevision:1,actorId:"use-character",start:0,end:48})
  }
  const selected={shotId,actorId:"use-character"}
  await write("actor",{...selected,settings:{view:"left"}})
  await write("pose",{...selected,frame:10,pose:{view:"leftProfile"}})
  await write("expression",{...selected,frame:10,expression:"sad"})
  await write("continue",{shotId,frame:10,id:"next",name:"New shot",duration:48})
  await write("mix",{channel:"music",settings:{muted:true}})
  await write("take",{cueId:"line",settings:{speed:1.2,trim:.05}})
  const {project:p}=await mcp("inspect")
  assert.equal(p.shots[2].backgroundRef.assetId,"set")
  assert.equal(p.shots[2].actors[0].clips[0].assetRevision,1)
  assert.equal(p.shots.at(-1).id,"next")
  assert.equal(p.shots.at(-1).actors[0].expression,"sad")
  assert.equal(p.mix.music.muted,true)
  assert.equal(p.audio[0].speed,1.2)
  assert.equal(p.audio[0].reviewTiming,true)
  assert((await mcp("guide")).guide.includes("Harbor Studio 1.0"))
})
test("lock never inserts a later cue into earlier edits and preserves historical placement",async t=>{
  const {api}=await setup(t)
  for(const partial of [true,false]) {
    const p=base()
    p.id+="-"+partial
    const {projectId}=await api("create",{project:p})
    const mark=async n=>(await api("checkpoint",{name:"At "+n,projectId,expectedRevision:n})).checkpoint.id
    const from=async checkpointId=>(await api("preview",{checkpointId})).project
    const empty=await mark(1)
    const src=name=>"data:audio/wav;base64,"+fs.readFileSync(path.join(runtime,"sample",name+".wav")).toString("base64")
    p.audio.push({id:"line",src:src("line"),start:7,duration:18,shotId:"pier",actorId:"tavi",gain:.4,bus:"dialogue"})
    await api("edit",{projectId,expectedRevision:1,project:p})
    const original=await mark(2)
    p.shots.push({id:"later",duration:60,actors:[{id:"new"}]})
    Object.assign(p.audio[0],{shotId:"later",actorId:"new",start:14,duration:24,gain:.8,src:src("sfx")})
    await api("edit",{projectId,expectedRevision:2,project:p})
    const lock=await api("lock",{projectId,expectedRevision:3,project:p,cueId:partial?"line":undefined})
    assert.equal(lock.lastLock.retired,1)
    assert.deepEqual((await from(empty)).audio,[])
    const prior=(await from(original)).audio
    assert.equal(prior.length,1)
    assert.deepEqual(prior[0],{...p.audio[0],start:7,duration:18,gain:.4,shotId:"pier",actorId:"tavi"})
  }
})
test("MCP final approval keeps the exact OpenAI performance, is undoable and follows only that take",async t=>{
  const {api,connect}=await setup(t)
  const mcp=await connect()
  const {project}=await api("pilot")
  const line=project.audio[0]
  Object.assign(line,{takeId:"reading",origin:"synthetic",provider:"openai",model:"test-model",voiceId:"test-voice",
    transcript:line.text,placeholder:true,takes:[{takeId:"original",origin:"recording",src:line.src}]})
  const {projectId}=await mcp("create",{project,requestId:"draft"})
  const inspect=async()=> (await mcp("inspect",{projectId,cueId:line.id,includeMedia:true})).project.audio[0]
  const before=await inspect()
  const approve={projectId,expectedRevision:1,cueId:line.id,approveForFinal:true}
  for(const [i,extra] of [{src:line.src},{takeId:"original"},{settings:{gain:.5}},{placeholder:false},{remove:true},{approveForFinal:false}].entries()){
    const result=await mcp("take",{...approve,requestId:"mixed-"+i,...extra})
    assert.equal(result.code,"INVALID_INPUT",result.message)
  }
  const preview=await mcp("take",{...approve,requestId:"preview",dryRun:true})
  assert.equal(preview.committed,false,preview.message)
  assert(!preview.issues.some(i=>i.severity==="error"))
  assert.deepEqual(await inspect(),before)
  const request={...approve,requestId:"approve"}
  const accepted=await mcp("take",request)
  assert.equal(accepted.revision,2,accepted.message)
  assert.equal((await mcp("take",request)).replayed,true)
  const approved={...before,placeholder:false,approvedForFinal:true}
  assert.deepEqual(await inspect(),approved)
  assert.equal((await mcp("take",{...approve,expectedRevision:2,requestId:"again"})).code,"INVALID_INPUT")
  await mcp("undo",{projectId,expectedRevision:2,requestId:"undo"})
  assert.deepEqual(await inspect(),before)
  await mcp("redo",{projectId,expectedRevision:3,requestId:"redo"})
  assert.deepEqual(await inspect(),approved)
  const take={cueId:line.id,projectId}
  await mcp("take",{...take,expectedRevision:4,requestId:"replace",src:before.src})
  const imported=await inspect()
  assert.equal(imported.approvedForFinal,undefined)
  assert.equal(imported.provider,undefined)
  assert.equal(imported.takes.find(take=>take.takeId==="reading").approvedForFinal,true)
  await mcp("take",{...take,expectedRevision:5,requestId:"restore",takeId:"reading"})
  const restored=await inspect()
  assert.equal(restored.approvedForFinal,true)
  assert.equal(restored.provider,"openai")
  assert.equal(restored.placeholder,false)
})
test("MCP final approval rejects unrelated and unusable drafts or locked cues",async t=>{
  const {api,connect}=await setup(t)
  const mcp=await connect(true)
  const project=base()
  const src=(await api("pilot")).project.audio[0].src
  const variants=[{bus:"sfx"},{provider:"elevenlabs"},{origin:"recording"},{src:undefined},
    {src:"data:audio/wav;base64,AAAA"},{trim:2.9},{locked:true}]
  project.audio=variants.map((change,i)=>({id:"cue-"+i,bus:"dialogue",origin:"synthetic",provider:"openai",
    start:i*10,duration:10,placeholder:true,src,...change}))
  const {projectId}=await mcp("create",{project,requestId:"drafts"})
  for(const cue of project.audio) {
    const result=await mcp("take",{projectId,expectedRevision:1,requestId:cue.id,cueId:cue.id,approveForFinal:true})
    assert.equal(result.code,cue.locked?"LOCKED":"INVALID_INPUT",cue.id+" "+result.message)
  }
  assert.equal((await mcp("status")).revision,1)
})
test("MCP retake keeps manual mouth, locked acting and holds, release stays in world space",async t=>{
  const {api,connect}=await setup(t)
  const mcp=await connect()
  const {project:p}=await api("pilot")
  const cue=p.audio[0],actor=p.shots[1].actors[0]
  const manual=[{frame:1,shape:"X",manual:true},{frame:6,shape:"A",locked:true}]
  const holds=[{start:0,end:5,shape:"D"}]
  const eye={start:1,end:6,type:"blink",locked:true}
  Object.assign(cue,{mouth:manual,acting:[eye,{type:"nod",start:3,end:6,generated:true},{type:"brow",start:6,end:12}],overrides:holds})
  const prop={id:"parcel",x:0,y:0,kind:"prop",attach:[{frame:0,parentId:actor.id,x:12,y:31}]}
  p.shots[1].actors.push(prop)
  const {projectId}=await api("create",{project:p})
  const before=actorPose(p.shots[1],prop,10,p.fps)
  const release=await mcp("attach",{projectId,expectedRevision:1,requestId:"release",shotId:"line",actorId:prop.id,frame:10})
  assert.equal(release.revision,2,release.message)
  const changed=await mcp("take",{projectId,expectedRevision:2,requestId:"replace",cueId:cue.id,src:cue.src})
  assert.equal(changed.revision,3,changed.message)
  const {project}=await api("get")
  const after=actorPose(project.shots[1],project.shots[1].actors[1],10,p.fps)
  assert.deepEqual([after.x,after.y],[before.x,before.y])
  const line=project.audio[0]
  assert.equal(line.reviewTiming,true)
  assert.deepEqual(line.overrides,holds)
  assert.deepEqual(line.mouth.filter(k=>[1,6].includes(k.frame)),manual)
  assert.deepEqual(line.acting,[eye,{type:"brow",start:6,end:12}])
})
test("portable scratch selection refuses live jobs, wrong drives and unowned directories",async t=>{
  const {api,connect,home,start}=await setup(t)
  const before=await api("status")
  assert.equal(before.mcpSeen,false)
  const bridge=await connect()
  const portable=path.join(home,"removable")
  fs.mkdirSync(portable)
  fs.writeFileSync(path.join(portable,"drawing.txt"),"original")
  assert.equal((await api("scratch",{path:"relative"})).code,"INVALID_INPUT")
  const chosen=await bridge("scratch",{path:portable})
  assert.equal(chosen.path,portable)
  assert(chosen.scratchAvailable)
  assert.equal((await api("status")).mcpSeen,true)
  const {project}=await api("pilot")
  await api("create",{project})
  const packed=await api("zip")
  assert(packed.ok,packed.message)
  assert.deepEqual(fs.readdirSync(chosen.scratchDir),[])
  const queued=await api("render",{preset:"review"})
  assert(queued.jobId)
  assert.equal((await api("scratch",{path:""})).code,"BUSY")
  await api("cancel",{jobId:queued.jobId})
  for(let i=0;i<150;i++) {
    if((await api("status")).jobs[0].state==="cancelled")break
    await sleep(25)
  }
  assert.deepEqual(fs.readdirSync(chosen.scratchDir),[])
  await start()
  assert.equal((await api("status")).scratchDir,chosen.scratchDir)
  const moved=path.join(home,"moved")
  fs.renameSync(portable,moved)
  fs.mkdirSync(portable)
  assert.equal((await api("status")).scratchAvailable,false)
  assert.equal((await api("scratch",{path:portable})).code,"SCRATCH_MISMATCH")
  assert.equal((await api("zip")).code,"SCRATCH_OFFLINE")
  assert.equal((await api("render",{preset:"frame"})).code,"SCRATCH_OFFLINE")
  assert.deepEqual(fs.readdirSync(portable),[])
  assert.equal((await api("scratch",{path:moved})).scratchAvailable,true)
  assert.equal(fs.readFileSync(path.join(moved,"drawing.txt"),"utf8"),"original")
  const occupied=path.join(portable,"HarborStudio-Scratch")
  fs.mkdirSync(occupied)
  fs.writeFileSync(path.join(occupied,"do-not-touch"),"test")
  assert.equal((await api("scratch",{path:portable})).code,"SCRATCH_MISMATCH")
  assert.deepEqual(fs.readdirSync(occupied),["do-not-touch"])
  assert.equal((await api("scratch",{path:""})).scratchDir,before.scratchDir)
})
test("scratch recovery requires both job marker and journal, preserves unrelated files",t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),"harbor-scratch-"))
  let store=openStore(home)
  t.after(()=>{store.db.close();fs.rmSync(home,{recursive:true,force:true,maxRetries:5})})
  const base=path.join(home,"portable")
  fs.mkdirSync(base)
  const scratch=openScratch(store,home)
  const {scratchDir}=scratch.select(base)
  const job=scratch.begin()
  const payload=fs.mkdtempSync(path.join(job.dir,"media-"))
  const bytes=path.join(payload,"clip-1.pcm")
  fs.writeFileSync(bytes,"retired audio")
  const jobMarker=path.join(job.dir,".harbor-owner")
  const marker=fs.readFileSync(jobMarker)
  fs.writeFileSync(jobMarker,"not the owner")
  fs.writeFileSync(path.join(payload,"unrelated.png"),"original")
  fs.writeFileSync(path.join(scratchDir,"another-job.txt"),"original")
  assert.equal(job.close(),false)
  assert(fs.existsSync(bytes))
  fs.writeFileSync(jobMarker,marker)
  store.db.close()
  store=openStore(home)
  const recovered=openScratch(store,home)
  assert(!fs.existsSync(bytes))
  assert.equal(fs.readFileSync(path.join(payload,"unrelated.png"),"utf8"),"original")
  assert.equal(fs.readFileSync(path.join(scratchDir,"another-job.txt"),"utf8"),"original")
  assert.equal(recovered.status().scratchPending,1)
  fs.unlinkSync(path.join(payload,"unrelated.png"))
  recovered.recover()
  assert.equal(recovered.status().scratchPending,0)
  assert(!fs.existsSync(job.dir))
})
test("project and ZIP imports reject malformed frames, hostile media and unsafe UI values",async t=>{
  const {api,home}=await setup(t)
  const sample=base()
  const {projectId}=await api("create",{project:sample})
  const malformed=[
    p=>p.shots[0].actors="not an array",
    p=>p.shots[0].actors[0].clips=[{id:"a",start:4,end:2}],
    p=>p.shots[0].actors[0].keys=[{frame:-1}],
    p=>p.shots[0].actors[0].src="https://invalid.example/actor.png",
    p=>p.shots[0].actors[0].views={left:{eyeShapes:{blink:"file:///external.png"}}},
    p=>p.shots[0].background="url(https://invalid.example/background.jpg)",
    p=>p.shots[0].background="data:image/svg+xml;base64,PHN2Zz4=",
    p=>p.audio=[{id:"speaker",start:0,duration:"<img>",bus:"dialogue"}],
    p=>p.audio=[{id:"speaker",start:0,duration:12,src:"file:///external.wav"}],
    p=>p.shots[0].camera.keys=[{frame:0,zoom:{bad:true}}],
    p=>p.shots[0].actors[0].cels=[{id:"draw",start:0,end:8,layers:[{src:"javascript:void(0)"}]}],
    p=>p.shots[0].actors[0].attach=[{frame:0,parentId:"missing"}],
    p=>p.shots[0].actors=[{id:"x",attach:[{frame:1,parentId:"y"}]},{id:"y",attach:[{frame:2,parentId:"x"}]}],
  ]
  for(const change of malformed) {
    const project=structuredClone(sample)
    change(project)
    const result=await api("edit",{projectId,expectedRevision:1,project})
    assert.equal(result.code,"INVALID_INPUT",String(change))
    const body=Buffer.from(JSON.stringify(project))
    const manifest=Buffer.from(JSON.stringify({format:"harbor-project/1",projectId,files:{"project.json":sha(body)}}))
    const file=path.join(home,"invalid.zip")
    fs.writeFileSync(file,zip(new Map([["project.json",body],["manifest.json",manifest]])))
    assert.equal((await api("unzip",{path:file,asNew:true})).code,"INVALID_ARCHIVE")
  }
  assert.equal((await api("list")).projects.length,1)
  assert.equal((await api("status")).revision,1)
  sample.audio=[{id:"cue",start:0,duration:24,placeholder:true,bus:"dialogue",text:"Retake <2>"}]
  const updated=await api("edit",{project:sample,projectId,expectedRevision:1})
  assert.equal(updated.revision,2)
})

test("dialogue lock preserves old animation, independent directions and SFX alternates through restart and restore",async t=>{
  const {api,start}=await setup(t)
  const {project:p}=await api("pilot")
  const cue=p.audio[0]
  const savedBlink={id:"blink",start:4,end:9,locked:true,manual:true,type:"blink"}
  const savedHold={id:"hold",start:4,end:9,manual:true,shape:"A"}
  cue.direction="Point at tower"
  cue.analysis={fps:p.fps,trim:0,speed:1}
  cue.acting=[savedBlink]
  cue.overrides=[savedHold]
  cue.mouth=[{frame:1,shape:"F",manual:true}]
  const original=cue.src
  const other=p.audio[1]
  other.takes=[{src:p.audio[2].src,takeId:"earlier"}]
  const {projectId}=await api("create",{project:p})
  const mark=(await api("checkpoint",{projectId,expectedRevision:1,name:"Director edit"})).checkpoint.id
  cue.acting=[{...savedBlink,locked:false}]
  assert.equal((await api("edit",{projectId,expectedRevision:1,project:p})).revision,2)
  cue.acting=[]
  cue.overrides=[{...savedHold,shape:"B"}]
  cue.direction="Wave instead"
  cue.takes=[{src:original,takeId:"alternate"}]
  cue.src=other.src
  cue.duration=24
  cue.speed=1.1
  cue.analysis={fps:p.fps,trim:0,speed:cue.speed}
  cue.mouth=[{frame:3,shape:"C",manual:true},{frame:4,shape:"B"}]
  assert.equal((await api("edit",{projectId,expectedRevision:2,project:p})).revision,3)
  delete cue.takes
  const locked=await api("lock",{projectId,expectedRevision:3,project:p,dialogueOnly:true})
  assert.equal(locked.revision,4,locked.message)
  assert.deepEqual(locked.lastLock.cueIds,[cue.id])
  await start()
  const restored=await api("restore",{checkpointId:mark,projectId,expectedRevision:4})
  assert.equal(restored.revision,5,restored.message)
  const [line,effect]=restored.project.audio
  assert.equal(line.direction,"Point at tower")
  assert.deepEqual(line.analysis,cue.analysis)
  assert.equal(line.speed,cue.speed)
  assert.deepEqual(line.acting,[savedBlink])
  assert.deepEqual(line.overrides,[savedHold])
  assert.deepEqual(line.mouth,[{frame:1,shape:"F",manual:true},{frame:4,shape:"B"}])
  assert(line.reviewTiming)
  assert(!line.takes)
  assert.equal(line.src,other.src)
  assert.deepEqual(effect.takes,other.takes)
  const archive=await api("zip",{projectId,expectedRevision:5,working:true})
  const fork=await api("unzip",{asNew:true,path:archive.path})
  assert.deepEqual(fork.project.audio,restored.project.audio)
})

test("locks hold across UI edits, MCP commands, deletion and replacing a parent",async t=>{
  const {api,connect}=await setup(t)
  const mcp=await connect()
  const p=base(),shot=p.shots[0],actor=shot.actors[0]
  actor.keys.push({frame:2,arm:55,locked:true})
  shot.cameraLocked=true
  p.audio=[{id:"line",bus:"dialogue",actorId:actor.id,shotId:shot.id,start:0,duration:16,
    acting:[{id:"blink",type:"blink",start:3,end:7,locked:true}]}]
  const {projectId}=await api("create",{project:p})
  const context={projectId,expectedRevision:1},target={shotId:shot.id,frame:2}
  const before=structuredClone(p)
  for(const [op,patch] of [
    ["pose",{...target,actorId:actor.id,pose:{arm:98}}],
    ["pose",{...target,actorId:actor.id,pose:{arm:98,locked:false}}],
    ["camera",{...target,camera:{x:100}}],
    ["gesture",{cueId:"line",event:{id:"blink"},remove:true}],
  ]) {
    const result=await mcp(op,{...context,...patch,requestId:JSON.stringify(patch)})
    assert.equal(result.code,"LOCKED",result.message)
  }
  const plan={version:1,replace:true,shots:[{id:shot.id,duration:96,acceptManual:true}]}
  assert.equal((await api("applyPlan",{...context,plan,dryRun:true})).code,"INVALID_PLAN")
  actor.keys=[]
  assert.equal((await api("edit",{...context,project:p})).code,"LOCKED")
  assert.deepEqual((await api("get")).project,before)
  const unlocked=await mcp("camera",{...context,...target,requestId:"unlock",camera:{locked:false}})
  assert.equal(unlocked.revision,2,unlocked.message)
  const camera=await mcp("camera",{...context,...target,expectedRevision:2,requestId:"move",camera:{x:100}})
  assert.equal(camera.revision,3,camera.message)
})

test("bad artwork and overlapping dialogue fail before receipt or checkpoint",async t=>{
  const {api}=await setup(t)
  const p=base()
  const line={id:"line",start:0,duration:24,bus:"dialogue",shotId:"pier",actorId:"tavi"}
  p.audio=[line]
  const {projectId}=await api("create",{project:p})
  const context={projectId,expectedRevision:1}
  const shots=[{id:"pier",background:"data:image/png;base64,iVBORw0KGgo="}]
  for(const dryRun of [true,false]){
    const result=await api("applyPlan",{...context,dryRun,plan:{version:1,shots}})
    assert.equal(result.code,"INVALID_INPUT",result.message)
  }
  p.audio.push({...line,id:"next",start:23})
  const overlap=await api("edit",{...context,project:p})
  assert.equal(overlap.code,"INVALID_PLAN")
  assert.equal(overlap.cueId,"next")
  assert.equal((await api("status")).revision,1)
  assert.equal((await api("checkpoints")).checkpoints.length,1)
  p.audio[1].start=24
  assert.equal((await api("edit",{...context,project:p})).revision,2)
})

test("MCP continue freezes an evaluated pose and its held drawing, attached prop movement is in stage pixels",async t=>{
  const {api,connect}=await setup(t)
  const mcp=await connect(),p=base(),s=p.shots[0],a=s.actors[0]
  const image="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
  a.cels=[{id:"paint",target:"eyes",src:image,start:2,end:10}]
  a.clips=[{id:"move",type:"custom",start:0,end:12,keys:[{frame:0,offsetX:30,tilt:7}]}]
  const prop={id:"parcel",kind:"prop",x:0,y:0,attach:[{frame:0,parentId:a.id,x:0,y:0}]}
  s.actors.push(prop)
  const {projectId}=await api("create",{project:p})
  const target={projectId,frame:5,shotId:s.id}
  const point=actorPose(s,prop,5)
  const moved=await mcp("pose",{...target,actorId:prop.id,pose:{x:point.x+1},expectedRevision:1,requestId:"pose"})
  assert.equal(moved.revision,2,moved.message)
  const result=await mcp("continue",{...target,expectedRevision:2,requestId:"cut",id:"end",name:"End",duration:8})
  assert.equal(result.revision,3,result.message)
  const [first,next]=(await api("get")).project.shots
  assert.equal(actorPose(first,first.actors[1],5).x,point.x+1)
  const prior=actorPose(first,first.actors[0],5),after=actorPose(next,next.actors[0],0)
  assert.deepEqual([after.x,after.rotation],[prior.x,prior.rotation])
  assert.equal(next.actors[0].cels[0].src,image)
  assert.equal(next.actors[0].cels[0].start,0)
})

test("a temporary Windows sharing error during session replacement preserves the saved project",async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),"HarborRestart-"))
  const preload=path.join(home,"lock.cjs")
  const session=path.join(home,"session.json")
  const stale=JSON.stringify({pid:-1})
  fs.writeFileSync(session,stale)
  fs.writeFileSync(preload,`
    const fs=require('node:fs'), rename=fs.renameSync
    let attempts=0
    fs.renameSync=function(src,dest,...rest){
      if(dest.endsWith('session.json')){
        if(fs.readFileSync(dest,'utf8')!==JSON.stringify({pid:-1}))process.exit(21)
        if(attempts++<3)throw Object.assign(Error('sharing conflict'),{code:['EPERM','EBUSY','EACCES'][attempts-1]})
        fs.writeFileSync(require('node:path').join(__dirname,'count'),String(attempts))
      }
      return rename(src,dest,...rest)
    }
  `)
  const store=openStore(home)
  const project=base()
  const create={op:'create',project,requestId:'start',projectId:project.id,expectedRevision:0}
  store.mutate(create,project,requestHash(create))
  store.db.close()
  const child=spawn(exe,['--require',preload,path.join(runtime,'host.mjs'),String(process.pid)],{env:{...process.env,HARBOR_HOME:home},windowsHide:true})
  t.after(async()=>{
    if(child.exitCode==null&&child.signalCode==null){const done=once(child,'close');child.kill();await done}
    fs.rmSync(home,{recursive:true,force:true,maxRetries:5})
  })
  for(let i=0;i<160&&child.exitCode==null;i++){
    const current=JSON.parse(fs.readFileSync(session))
    if(current.pid===child.pid){
      const response=await fetch('http://127.0.0.1:'+current.port+'/api',{method:'POST',headers:{authorization:'Bearer '+current.token},body:JSON.stringify({op:'get',projectId:project.id})})
      assert.deepEqual((await response.json()).project.shots,project.shots)
      assert.equal(fs.readFileSync(path.join(home,'count'),'utf8'),'4')
      return
    }
    await sleep(30)
  }
  assert.fail("Session replacement did not recover")
})

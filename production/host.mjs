// The desktop, stdio bridges and local MCP clients all submit to this one
// revision owner. A separate SQLite lock file is released by the OS on crash.
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { randomUUID, randomBytes } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as sleep } from "node:timers/promises"
import { openStore, library, validate, requestHash, exportZip, importZip, failure, json } from "./storage.mjs"
import { capture, resolve } from "./commands.mjs"
import {directorJobs} from "./director/jobs.mjs"
import {instantiateTemplate} from "./director/templates.mjs"
import { openScratch } from "./scratch.mjs"

const home=path.resolve(process.env.HARBOR_HOME || path.join(process.env.LOCALAPPDATA||os.homedir(),"HarborStudio"))
const sessionFile=path.join(home,"session.json")
const parent=Number(process.argv[2])
const parents=new Set()
const managed=Number.isSafeInteger(parent) && parent>0
if(managed) parents.add(parent)
fs.mkdirSync(home,{recursive:true})
const guard=new DatabaseSync(path.join(home,"owner.sqlite"))
for(let i=0;;i++) {
  try {guard.exec("BEGIN EXCLUSIVE");break}
  catch(error) {
    if(error.errcode!==5 || i>=100) throw error
    let attached=false
    try {
      const {port,token}=JSON.parse(fs.readFileSync(sessionFile,"utf8"))
      const res=await fetch("http://127.0.0.1:"+Number(port)+"/api",{method:"POST",redirect:"error",signal:AbortSignal.timeout(1500),
        headers:{"content-type":"application/json",authorization:"Bearer "+token},body:json(managed?{op:"attachParent",pid:parent}:{op:"status"})})
      attached=(await res.json()).ok
    } catch {}
    if(attached) process.exit(0)
    await sleep(100)
  }
}
const store=openStore(home)
const catalogue=library(store,home)
const token=randomBytes(32).toString("hex")
const sessionId=randomUUID()
const outputDir=path.join(home,"Exports")
const scratch=openScratch(store,home)
const pending=new Map()
const locking=new Set()
const jobs=store.setting("jobs")||[]
let current=null, openSerial=0, selection={serial:0}, closing=false, mcpSeen=false
const live=job=>["running","queued","cancelling"].includes(job.state)
function persist() {store.set("jobs",jobs)}
for(const job of jobs) {
  if(live(job)) Object.assign(job,{state:"failed",message:"Export was interrupted. Check the output before retrying."})
}
const director=directorJobs({store,outputDir,jobs,enqueue,stopJob,locking})
director.recover()
persist()
function stopJob(job) {
  if(job.state==="queued") {
    pending.delete(job.id)
    job.state="cancelled"
  } else if(job.state==="running") {
    job.state="cancelling"
    current.abort()
  }
  persist()
}
async function pump() {
  if(current || closing) return
  const job=jobs.findLast(j=>j.state==="queued"&&!locking.has(j.projectId))
  if(!job) return
  const args=pending.get(job.id)
  pending.delete(job.id)
  current=new AbortController()
  job.state="running"
  persist()
  let task
  try {
    const mod=await import("./media.mjs")
    const project={...(job.runId?director.input(job):store.read(job.projectId,args.version)),revision:job.revision}
    task=scratch.begin(job.id)
    const result=await mod.render(project,{preset:job.preset,shotId:job.shotId,frame:job.frame,start:job.start,end:job.end,
      outputDir:job.runId?task.dir:(args.outputDir||outputDir),scratchDir:task.dir,verifyScratch:task.verify},p=>job.progress=p,current.signal)
    if(job.runId) current.signal.throwIfAborted()
    Object.assign(job,{state:"completed",progress:1,result:job.runId?director.publish(job,result,task):result})
  } catch(e) {
    const stopped=current.signal.aborted
    Object.assign(job,{state:stopped?"cancelled":"failed",message:stopped?"Cancelled":e.message})
    if(job.runId)director.failureResult(job,job.message)
  } finally {
    if(task&&!task.close()) job.cleanupPending=true
    current=null
    persist()
    setImmediate(pump)
  }
}
function enqueue(a,m,run) {
  if(!["review","final","vegas","frame"].includes(a.preset)) failure("INVALID_INPUT","Select review, final, vegas or frame.")
  if(a.outputDir && !path.isAbsolute(a.outputDir)) failure("INVALID_INPUT","Choose an absolute output folder.")
  const hash=requestHash(a)
  const old=a.requestId && jobs.find(j=>j.requestId===a.requestId)
  if(old) {
    if(old.revision<m.lastLock?.revision) failure("RETIRED_REQUEST","This export was submitted before the final audio lock.")
    if(old.hash!==hash) failure("REQUEST_CONFLICT","This export request ID is already in use.")
    return {job:old,jobId:old.id,replayed:true}
  }
  if(a.expectedRevision!=null) store.verify(m,a)
  scratch.verifyRoot()
  if(pending.size>=20) failure("BUSY","Wait for queued renders to finish before submitting more.")
  const job={id:randomUUID(),projectId:m.id,revision:m.revision,preset:a.preset,requestId:a.requestId,hash,
    shotId:a.shotId,frame:a.frame,start:a.start,end:a.end,
    progress:0,state:"queued",created:new Date().toISOString()}
  if(run)Object.assign(job,{runId:run.id,digest:run.digest})
  pending.set(job.id,{version:m.work,shotId:a.shotId,frame:a.frame,outputDir:a.outputDir})
  jobs.unshift(job)
  if(jobs.length>100){
    const i=jobs.findLastIndex(j=>!live(j))
    if(i>=0)jobs.splice(i,1)
  }
  persist()
  setImmediate(pump)
  return {job,jobId:job.id}
}
function open(id,source) {
  const m=store.meta(id)
  const project=store.read(id)
  if(store.setting("active")!==id) selection={serial:selection.serial}
  store.set("active",id)
  if(source==="mcp") openSerial++
  return {...store.state(m),project}
}
const writeOps=new Set(["create","edit","save","undo","redo","checkpoint","restore","lock","applyPlan","unzip","change","fromTemplate"])
const audioTypes=new Map(Object.entries({".wav":"wav",".mp3":"mpeg",".m4a":"mp4",".mp4":"mp4",".flac":"flac",".ogg":"ogg",".opus":"opus",".aac":"aac",".webm":"webm"}))
function fromDownloads() {
  const root=path.join(os.homedir(),"Downloads")
  const items=fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isFile() && audioTypes.has(path.extname(e.name).toLowerCase()))
  let latest
  for(const {name} of items) {
    const file=path.join(root,name)
    const modified=fs.statSync(file,{throwIfNoEntry:false})?.mtimeMs
    if(modified!=null && (!latest || modified>latest.modified)) latest={path:file,name,modified}
  }
  if(!latest) failure("AUDIO_NOT_FOUND","No supported audio file was found in Downloads.")
  return latest
}
function audioFile(file) {
  const type=typeof file==="string" && audioTypes.get(path.extname(file).toLowerCase())
  if(!type || !path.isAbsolute(file)) failure("INVALID_INPUT","Choose an audio file by its full path.")
  const stat=fs.statSync(file)
  if(!stat.isFile() || stat.size>175*1024*1024) failure("INVALID_INPUT","Choose an audio file up to 175 MiB.")
  const src="data:audio/"+type+";base64,"+fs.readFileSync(file).toString("base64")
  return {name:path.basename(file),src}
}
async function lockFinal(m,a,hash) {
  const {expected,cues}=store.prepareLock(m,a)
  locking.add(m.id)
  try {
    const {analyze}=await import("./media.mjs")
    const checked=new Map()
    for(const cue of cues) {
      const timing=json([cue.trim??0,cue.speed??1])
      if(!checked.has(cue.src)) checked.set(cue.src,new Map())
      const byTime=checked.get(cue.src)
      try {
        if(!byTime.has(timing)) byTime.set(timing,(await analyze(cue.src,expected.fps,cue.trim,cue.speed)).duration)
      }
      catch {failure("TAKE_UNREADABLE","The accepted take could not be decoded. Replace or repair the audio before locking.",{cueId:cue.id})}
      if(!Number.isInteger(cue.duration)||cue.duration<1||cue.duration>byTime.get(timing))
        failure("INVALID_RANGE","Trim the cue to fit the accepted take before locking.",{cueId:cue.id,duration:byTime.get(timing)})
    }
    const checkActive=()=>{
      if(closing||store.setting("active")!==m.id) failure("PROJECT_CHANGED","Refresh this project before locking.")
      store.verify(store.meta(m.id),a)
    }
    checkActive()
    const affected=jobs.filter(job=>job.projectId===m.id&&live(job))
    affected.forEach(stopJob)
    while(affected.some(live)) await sleep(25)
    checkActive()
    const result=store.mutate(a,expected,hash)
    result.pendingCleanup=store.cleanup(m.id)
    return result
  } finally {
    locking.delete(m.id)
    setImmediate(pump)
  }
}
async function dispatch(a) {
  if(closing) failure("SESSION_CLOSED","Open the studio to reconnect.")
  if(!a || typeof a.op!=="string") failure("INVALID_INPUT","Specify an operation.")
  if(a.sessionId && a.sessionId!==sessionId) failure("SESSION_MISMATCH","Reconnect to the current editor session.")
  if(a.source==="mcp") mcpSeen=true
  const active=store.setting("active")
  const op=a.op
  switch(op) {
    case "attachParent":
      if(Number.isSafeInteger(a.pid) && a.pid>0) parents.add(a.pid)
      return {sessionId}
    case "director":return director.dispatch(a)
    case "directorBusy":return director.busy(a)
    case "status":
      return {sessionId,directorVersion:1,directorRuns:director.summaries(),projectId:null,revision:0,savedRevision:0,...(active?store.state(store.meta(active)):{}),
        selection,openSerial,mcpSeen,jobs:jobs.map(({hash,...j})=>j),outputDir,...scratch.status(),...store.setting("mount"),version:"1.2.0",protocolVersion:1,locking:locking.has(active)}
    case "scratch":
      if(current||jobs.some(live)) failure("BUSY","Finish or cancel active render jobs before switching scratch folders.")
      return scratch.select(a.path)
    case "list":return {projects:store.list()}
    case "open":return open(a.projectId,a.source)
    case "mount":return catalogue.mount(a)
    case "latest":return fromDownloads()
    case "audioFile":return audioFile(a.path)
    case "library":
    case "publish":return catalogue.run(a)
    case "analyze": {
      if(active&&locking.has(active)) failure("BUSY","Wait for audio lock to finish.")
      const old=active&&store.meta(active).lastLock?.revision
      const result=await (await import("./media.mjs")).analyze(a.src,a.fps,a.trim,a.speed)
      if(active&&(locking.has(active)||store.meta(active).lastLock?.revision!==old))
        failure("RETIRED_REQUEST","The audio lock changed during analysis. Reopen the selected take.")
      return result
    }
    case "pilot":return {project:await (await import("./sample.mjs")).pilot()}
    case "generate":
      if(a.consent!==true) failure("CONSENT_REQUIRED","Confirm this provider request in the editor.")
      return (await import("./providers.mjs")).generate(a)
    case "cancel": {
      const job=jobs.find(j=>j.id===a.jobId)
      if(!job) failure("JOB_NOT_FOUND","Choose an existing render job.")
      stopJob(job)
      if(job.runId&&job.state==="cancelled")director.failureResult(job,"Preview cancelled. Resume or cancel the run.")
      return {job}
    }
  }
  const hash=writeOps.has(op)?requestHash(a):null
  if(hash) {
    const old=store.replay(a,hash)
    if(old) return old
  }
  if(op==="create" || op==="unzip" || op==="fromTemplate") {
    let p
    if(op==="fromTemplate") {
      const {asset,ref}=resolve(catalogue,a)
      if(!asset.template) failure("INCOMPATIBLE_ASSET","Select a project template.")
      p=validate({...instantiateTemplate(asset.template),id:a.id,name:a.name,templateRef:ref})
    } else p=op==="create"?validate(a.project):importZip(a.path)
    if(op==="unzip") {
      if(a.asNew) p.id=randomUUID()
      else if(store.list().some(row=>row.id===p.id)) {
        if(json(store.read(p.id))===json(p)) return open(p.id,a.source)
        failure("PROJECT_EXISTS","A different version exists. Open it, or import the archive as a new project.",store.state(store.meta(p.id)))
      }
    }
    const result=store.mutate({...a,op:"create"},p,hash)
    selection={serial:selection.serial}
    if(a.source==="mcp") openSerial++
    return result
  }
  if(!active) failure("NO_PROJECT","Open or create a project first.")
  if(a.projectId && a.projectId!==active) failure("PROJECT_CHANGED","Refresh the active project before editing.",{projectId:active})
  const m=store.meta(active)
  if(locking.has(active)&&(hash||op==="render"||op==="zip")) failure("BUSY","Wait for audio lock to finish.")
  switch(op) {
    case "capture": {
      store.verify(m,a)
      const asset=capture(store.read(active),a)
      return catalogue.run({op:"publish",libraryId:a.libraryId,requestId:a.requestId,asset})
    }
    case "cleanup":return {pendingCleanup:store.cleanup(active)}
    case "get":return {...store.state(m),project:store.read(active)}
    case "select":
      if(a.source==="mcp") {
        const shot=store.read(active).shots.find(s=>s.id===a.shotId)
        if(!shot || a.actorId&&!shot.actors.some(actor=>actor.id===a.actorId)) failure("OBJECT_NOT_FOUND","Inspect the project and select an existing shot and actor.")
        if(a.frame>=shot.duration) failure("INVALID_RANGE","Select a frame inside the shot.")
      }
      selection={shotId:a.shotId,actorId:a.actorId,frame:a.frame??0,serial:selection.serial+(a.source==="mcp"?1:0)}
      return {selection}
    case "checkpoints":return {checkpoints:store.checkpoints(m)}
    case "preview":return {...store.state(m),project:store.preview(m,a.checkpointId)}
    case "render":return enqueue(a,m)
    case "preflight": {
      const media=await import("./media.mjs")
      return {issues:await (media.checkEpisode||media.preflight)(a.project||store.read(active))}
    }
    case "zip": {
      if(a.expectedRevision!=null) store.verify(m,a)
      if(!a.working && m.revision!==m.savedRevision) failure("UNSAVED","Save the active project before packaging.")
      const task=scratch.begin()
      try {return exportZip(store.read(active),m.revision,a.outputDir||outputDir,task)}
      finally {task.close()}
    }
  }
  if(!hash) failure("UNKNOWN_OPERATION","Unsupported command.")
  if(!a.projectId) failure("INVALID_INPUT","Supply projectId for edits.")
  store.verify(m,a)
  let next=a.project, extra={}
  if(op==="applyPlan" || op==="change") {
    const mod=await import(op==="applyPlan"?"./plan.mjs":"./commands.mjs")
    const project=store.read(active,m.work)
    next=op==="applyPlan"?mod.applyPlan(project,a.plan):await mod.change(project,a,catalogue)
    validate(next,project)
    if(a.dryRun) {
      const {preflight}=await import("./media.mjs")
      return {...store.state(m),committed:false,issues:preflight(next),project:next}
    }
    if(store.setting("active")!==active) failure("PROJECT_CHANGED","Refresh the active project before editing.")
    const old=store.replay(a,hash)
    if(old) return old
  }
  if(op==="lock") return lockFinal(m,a,hash)
  return store.mutate(a,next,hash,extra)
}
export async function call(a) {
  try {return {ok:true,...await dispatch(a)}}
  catch(e) {
    return {ok:false,code:e.code||"COMMAND_FAILED",message:e.message,committed:false,retryable:e.code==="BUSY",...e.context}
  }
}
const origins=new Set(["http://tauri.localhost","https://tauri.localhost","http://localhost:5180","http://127.0.0.1:5180"])
const server=http.createServer(async(req,res)=>{
  function send(status,data) {
    res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"})
    res.end(data==null?undefined:json(data))
  }
  res.setHeader("Cache-Control","no-store")
  res.setHeader("X-Content-Type-Options","nosniff")
  const origin=req.headers.origin
  if(req.headers.host!=="127.0.0.1:"+server.address()?.port || origin && !origins.has(origin)) return send(403)
  if(origin) {
    res.setHeader("Access-Control-Allow-Origin",origin)
    res.setHeader("Access-Control-Allow-Headers","authorization,content-type,mcp-protocol-version")
    res.setHeader("Access-Control-Allow-Methods","POST, GET, OPTIONS")
  }
  if(req.method==="OPTIONS") return send(204)
  const url=req.url.split("?")[0]
  if(req.method==="GET" && /^\/sample\/[a-zA-Z0-9_-]+\.wav$/.test(url)) {
    const file=path.join(import.meta.dirname,url.slice(1))
    if(!fs.existsSync(file)) return send(404)
    res.writeHead(200,{"Content-Type":"audio/wav"})
    fs.createReadStream(file).on("error",()=>res.destroy()).pipe(res)
    return
  }
  if(req.headers.authorization!=="Bearer "+token) return send(401)
  if(!["/api","/mcp"].includes(url)) return send(404)
  if(req.method!=="POST") return send(405)
  try {
    let size=0
    const chunks=[]
    for await(const chunk of req) {
      size+=chunk.length
      if(size>256*1024*1024) return send(413,{ok:false,code:"TOO_LARGE",message:"This request exceeds 256 MiB."})
      chunks.push(chunk)
    }
    const body=JSON.parse(Buffer.concat(chunks).toString())
    if(url==="/api") return send(200,await call(body))
    const result=await (await import("./rpc.mjs")).rpc(body,call)
    send(result==null?202:200,result)
  } catch {
    if(!res.headersSent) send(400,{ok:false,code:"BAD_REQUEST",message:"Unable to process this JSON request."})
    else res.destroy()
  }
})
server.listen(0,"127.0.0.1",async()=>{
  // Windows can briefly refuse to replace a stale session during recovery.
  // Keep the old file intact until the complete replacement is ready.
  const tmp=sessionFile+".tmp"
  const data=json({port:server.address().port,token,sessionId,pid:process.pid})
  let written=false
  for(let attempt=0;!closing;attempt++){
    try{
      if(!written){fs.writeFileSync(tmp,data,{mode:0o600,flush:true});written=true}
      fs.renameSync(tmp,sessionFile)
      return
    }catch(error){
      if(!["EPERM","EACCES","EBUSY"].includes(error.code)||attempt>=12){
        try{fs.unlinkSync(tmp)}catch{}
        console.error("Harbor Studio could not publish the session. Check the profile's write permissions.")
        process.exit(1)
      }
      await sleep(Math.min(300,20*2**attempt))
    }
  }
  try{fs.unlinkSync(tmp)}catch{}
})
async function shutdown() {
  if(closing) return
  closing=true
  try {fs.unlinkSync(sessionFile)} catch {}
  server.close()
  for(const job of jobs.filter(live)) stopJob(job)
  while(current) await sleep(100)
  store.db.close()
  guard.close()
  process.exit(0)
}
for(const signal of ["SIGINT","SIGTERM"]) process.on(signal,shutdown)
if(managed) setInterval(()=>{
  for(const pid of parents) {
    try {process.kill(pid,0)} catch(e){if(e.code==="ESRCH") parents.delete(pid)}
  }
  if(!parents.size) shutdown()
},1500)

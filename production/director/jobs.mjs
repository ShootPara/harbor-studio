// Durable Director jobs. Only the existing host owns this store and render queue.
// Portable projects contain creative decisions. Leases, attempts, staged results,
// request receipts, and paths live in the local host profile.
import {intake} from "./intake.mjs"
import fs from "node:fs"
import path from "node:path"
import {randomUUID} from "node:crypto"
import {checkStorage,validate,requestHash,exportZip,transaction,failure,json} from "../storage.mjs"
import {guardLocks} from "../plan.mjs"
import {sha} from "../archive.mjs"

const now=()=>new Date().toISOString()
const digest=p=>sha(json(p))
const rendering=r=>["previewing","delivering"].includes(r.stage)
const validId=s=>typeof s==="string"&&s.trim().length>0&&s.length<256
const compactText=(s,label)=>{
  if(typeof s!=="string"||!s.trim()||s.length>8192)
    failure("INVALID_INPUT","Supply "+label+" as text (1 to 8192 characters).")
  if(/(?:[a-z]:[\\/]|\\\\[^\\]+\\|\/Users\/|\/home\/|\bsk-[\w-]{16,}|\bBearer\s+[a-z0-9._~-]{8,}|\bdata:[^,]*;base64,)/i.test(s))
    failure("PRIVATE_REFERENCE","Remove local paths, private credentials and media bytes. Use asset IDs.")
  return s.trim()
}
function checkFile(file,hash) {
  if(!fs.existsSync(file)||!fs.lstatSync(file).isFile()||sha(fs.readFileSync(file))!==hash)
    failure("OUTPUT_CHANGED","A reviewed output is missing or changed. Render again.")
}
function checkStage(r,...allowed){
  if(!allowed.includes(r.stage))
    failure("RUN_STATE","This action needs "+allowed.join(" or ")+". Read the run before continuing.",{runId:r.id,stage:r.stage})
}
function checkDigest(a,r){
  if(!a.digest||r.digest!==a.digest)
    failure("CANDIDATE_CHANGED","Refresh the candidate and review the new cut.",{runId:r.id})
}

export function directorJobs({store,outputDir,jobs,enqueue,stopJob,locking}) {
  const {db}=store
  const editing=new Map()
  const atomic=fn=>transaction(db,fn)
  function busy(a){
    if(a.source==="mcp"||!validId(a.projectId)||typeof a.busy!=="boolean")failure("INVALID_INPUT","Invalid editor state.")
    if(a.busy)editing.set(a.projectId,Date.now()+10000)
    else editing.delete(a.projectId)
    return {}
  }
  function read(id) {
    const row=validId(id)&&db.prepare("SELECT data FROM director_runs WHERE id=?").get(id)
    if(!row)failure("RUN_NOT_FOUND","Select a known Director run.")
    return JSON.parse(row.data)
  }
  function list(){
    return db.prepare("SELECT data FROM director_runs ORDER BY updated DESC").all().map(row=>JSON.parse(row.data))
  }
  function summaries(){
    return db.prepare("SELECT data FROM director_runs ORDER BY updated DESC LIMIT 32").all().map(row=>{
      const {id,projectId,name,stage,digest,revision,attempt,jobId,updated}=JSON.parse(row.data)
      return {id,projectId,name,stage,digest,revision,attempt,jobId,updated}
    })
  }
  function save(run,candidate=undefined){
    run.updated=now()
    if(candidate===undefined)db.prepare("UPDATE director_runs SET updated=?,data=? WHERE id=?").run(run.updated,json(run),run.id)
    else db.prepare("INSERT OR REPLACE INTO director_runs VALUES(?,?,?,?,?)").run(run.id,run.projectId,run.updated,json(run),candidate?Buffer.from(json(candidate)):null)
  }
  function snapshot(run,writing=false) {
    if(locking.has(run.projectId))failure("BUSY","Finish the audio lock first.")
    if(writing&&editing.get(run.projectId)>Date.now())failure("EDITOR_BUSY","Finish the pending manual edit before continuing.")
    if(run.revision===0){
      if(db.prepare("SELECT 1 FROM projects WHERE id=?").get(run.projectId))failure("PROJECT_EXISTS","The proposed project ID is already in use.")
      return {id:run.projectId,revision:0,work:0}
    }
    const m=store.meta(run.projectId)
    store.verify(m,{expectedRevision:run.revision})
    if(m.work!==run.version)failure("REVISION_CONFLICT","This content version changed. Inspect the latest project.")
    return m
  }
  function candidate(run){
    const m=snapshot(run)
    let project
    if(run.committedAt)project=store.read(m.id,m.work)
    else{
      const row=db.prepare("SELECT candidate FROM director_runs WHERE id=?").get(run.id)
      if(!row?.candidate)failure("CANDIDATE_UNAVAILABLE","Stage a new candidate.")
      project=JSON.parse(Buffer.from(row.candidate).toString())
    }
    if(digest(project)!==run.digest)failure("CANDIDATE_CHANGED","The candidate does not match the recorded cut.")
    return project
  }
  function receipt(a,result){
    db.prepare("INSERT INTO director_receipts VALUES(?,?,?)").run(a.requestId,requestHash(a),json(result))
    return result
  }
  function replay(a){
    const row=db.prepare("SELECT hash,data FROM director_receipts WHERE id=?").get(a.requestId)
    if(!row)return
    if(row.hash!==requestHash(a))failure("REQUEST_CONFLICT","Reuse a request ID only for an identical action.")
    return {...JSON.parse(row.data),replayed:true}
  }
  const library=intake({store,locking,editing,atomic,receipt,replay,compactText})
  async function stage(a){
    const prior=a.runId?read(a.runId):null
    if(prior){
      checkDigest(a,prior)
      checkStage(prior,"staged","reviewed","failed")
      if(prior.committedAt||prior.attempt>=3)failure("REPAIR_LIMIT","Keep this cut. Begin a separate directed edit for further changes.")
    }
    const variantId=a.variantId??prior?.variantId
    const variant=variantId!=null?library.variant(variantId):null
    if(variant&&a.spec?.show&&a.spec.show!==variant.spec.show)failure("SHOW_MISMATCH","Select a matching show for this variant.")
    const spec=variant?{...variant.spec,...a.spec}:a.spec
    if(Boolean(spec)===Boolean(a.change)||!!a.change!==!!a.projectId)
      failure("INVALID_INPUT","Supply a spec for a new film or a change with projectId and expectedRevision.")
    if(a.change&&(!validId(a.projectId)||!Number.isSafeInteger(a.expectedRevision)||a.expectedRevision<=0))
      failure("INVALID_INPUT","Use the current project ID and revision.")
    const brief=compactText(a.brief,"a creative brief")
    const mode=a.mode||prior?.mode||"finish"
    if(!["finish","storyboard","collaborate"].includes(mode))failure("INVALID_INPUT","Select a Director mode.")
    const projectId=a.projectId||prior?.projectId||randomUUID()
    if(prior&&(prior.projectId!==projectId||prior.revision!==(a.expectedRevision||0)))
      failure("PROJECT_CHANGED","Keep the original revision and target when restaging.")
    if(a.change&&locking.has(projectId))failure("BUSY","Finish the audio lock first.")
    const m=a.change?store.meta(projectId):null
    if(m)store.verify(m,a)
    const run={id:prior?.id||randomUUID(),projectId,brief,mode,variantId,spec,change:a.change,stage:"staged",
      revision:m?.revision||0,version:m?.work||0,attempt:(prior?.attempt||0)+1,created:prior?.created||now()}
    checkStorage({spec,change:a.change})
    // Neither raw credentials nor binary data belongs in job receipts.
    compactText(json(spec??a.change),"a compact direction")
    const {compile,review}=await import("./compile.mjs")
    const {checkEpisode}=await import("../media.mjs")
    const previous=m?store.read(m.id,m.work):undefined
    const p=validate(await compile({spec,brief,change:a.change,project:previous&&structuredClone(previous),projectId}),previous)
    if(variant)p.director.variant={id:variant.id,name:variant.name,revision:variant.revision}
    if(p.id!==projectId)failure("PROJECT_CHANGED","The compiled project must keep the requested identity.")
    if(previous)guardLocks(previous,p,(field,message)=>failure("LOCKED",message,{field}))
    checkStorage(p)
    run.digest=digest(p)
    run.name=p.name
    run.issues=[...review(p),...await checkEpisode(p)]
    run.frames=p.shots.reduce((n,s)=>n+s.duration,0)
    run.fps=p.fps
    run.expandedBytes=Buffer.byteLength(json(p))
    if(run.issues.some(i=>i.severity==="error"))failure("PREFLIGHT_FAILED","Resolve errors before staging.",{issues:run.issues})
    return atomic(()=>{
      const old=a.dryRun?null:replay(a)
      if(old)return old
      snapshot(run)
      if(prior) {
        const latest=read(prior.id)
        if(latest.updated!==prior.updated||latest.attempt!==prior.attempt||latest.stage!==prior.stage)
          failure("CANDIDATE_CHANGED","Another operation changed this run.")
      }
      if(a.dryRun)return {run,committed:false}
      save(run,p)
      return receipt(a,{run,committed:false})
    })
  }
  async function commit(a,run){
    checkDigest(a,run)
    checkStage(run,"reviewed")
    if(a.review?.picture!==true||a.review?.sound!==true)failure("REVIEW_REQUIRED","Inspect the moving picture and soundtrack before accepting.")
    const notes=compactText(a.review.notes,"review notes")
    const {review}=await import("./compile.mjs")
    const old=replay(a)
    if(old)return old
    run=read(a.runId)
    checkDigest(a,run)
    checkStage(run,"reviewed")
    snapshot(run,true)
    checkFile(run.preview.path,run.preview.sha256)
    const p=candidate(run)
    const issues=review(p)
    if(issues.some(i=>i.severity==="error"))failure("PREFLIGHT_FAILED","Resolve review findings before committing.",{issues})
    let result
    // The project, automatic checkpoint, one Undo entry, run state and receipt
    // all share store.mutate's transaction. No nested transaction or file I/O here.
    store.mutate({op:run.revision?"applyPlan":"create",projectId:run.projectId,expectedRevision:run.revision,label:"Director · "+run.name},
      p,null,{},(m,stored)=>{
        const current=read(a.runId)
        checkDigest(a,current)
        checkStage(current,"reviewed")
        if(digest(stored)!==run.digest)failure("CANDIDATE_CHANGED","The reviewed candidate changed during storage.")
        run.stage="committed"
        run.committedAt=now()
        run.review={picture:true,sound:true,notes,preview:run.preview.sha256,at:now()}
        run.revision=m.revision
        run.version=m.work
        save(run,null)
        result=receipt(a,{run,committed:true,projectId:m.id,revision:m.revision})
      })
    return result
  }
  function queue(a,run) {
    checkDigest(a,run)
    const final=a.action==="deliver"
    if(final)checkStage(run,"committed")
    else checkStage(run,"staged","reviewed")
    const m=snapshot(run)
    const preset=final?"final":a.preset??"review"
    if(!final&&!["review","frame"].includes(preset))failure("INVALID_INPUT","Select review or frame for a staged cut.")
    if(final&&[a.shotId,a.frame,a.start,a.end].some(x=>x!=null))failure("INVALID_INPUT","Delivery requires the complete episode.")
    const full=preset==="review"&&a.shotId==null&&a.start==null&&a.end==null
    const dir=a.outputDir??outputDir
    if(typeof dir!=="string"||!path.isAbsolute(dir))failure("INVALID_INPUT","Select an absolute output folder.")
    const destination=path.join(dir,"Harbor-"+preset+"-"+randomUUID())
    return atomic(()=>{
      const {jobId,job}=enqueue({preset,requestId:randomUUID(),outputDir:dir,shotId:a.shotId,
        frame:a.frame,start:a.start,end:a.end,expectedRevision:m.revision},m,run)
      run.returnTo=run.stage
      run.stage=final?"delivering":"previewing"
      run.jobId=jobId
      run.target={destination,full,final}
      delete run.message
      save(run)
      return receipt(a,{run,job,jobId})
    })
  }
  function owner(job) {
    const run=read(job.runId)
    if(!rendering(run)||run.jobId!==job.id||job.digest!==run.digest||run.projectId!==job.projectId)
      failure("STALE_JOB","This render no longer owns its candidate.")
    return run
  }
  function input(job) {
    return candidate(owner(job))
  }
  function failureResult(job,message) {
    const run=read(job.runId)
    if(rendering(run)&&run.jobId===job.id){
      run.stage="failed"
      run.message=message
      save(run)
    }
  }
  function adopt(run,result){
    if(run.target.final){
      run.stage="delivered"
      run.delivery=result.delivery
    }else if(run.target.full){
      run.stage="reviewed"
      run.preview={path:result.path,sha256:result.sha256,frames:result.frames}
    }else{
      run.stage=run.returnTo
      run.sample={path:result.path,sha256:result.sha256}
    }
    delete run.target
    delete run.returnTo
    save(run)
  }
  // The renderer writes only to managed scratch. Publish a fresh folder by a
  // single rename on the recipient volume after the final edit/lease check.
  function publish(job,result,task) {
    const run=owner(job)
    snapshot(run)
    if(!result.verified)failure("UNVERIFIED_RENDER","The render failed technical verification.")
    if(result.audio?.clippedSamples)failure("CLIPPED_AUDIO","Lower the levels before delivery.")
    const {destination,final}=run.target
    const parent=path.dirname(destination)
    fs.mkdirSync(parent,{recursive:true})
    const staging=fs.mkdtempSync(path.join(parent,".harbor-output-"))
    const filename=job.preset==="frame"?"frame.png":"movie.mp4"
    const file=path.join(staging,filename)
    const record={...result,path:path.join(destination,filename),sha256:sha(fs.readFileSync(result.path)),
      runId:run.id,jobId:job.id,projectId:run.projectId,revision:run.revision,version:run.version,digest:run.digest}
    try {
      fs.copyFileSync(result.path,file,fs.constants.COPYFILE_EXCL)
      checkFile(file,record.sha256)
      if(final){
        const project=candidate(run)
        const archive=exportZip(project,run.revision,staging,task)
        fs.renameSync(archive.path,path.join(staging,"project.zip"))
        record.delivery={movie:record.path,zip:path.join(destination,"project.zip"),manifest:path.join(destination,"manifest.json"),
          zipSha256:sha(fs.readFileSync(path.join(staging,"project.zip"))),movieSha256:record.sha256}
        record.review=run.review
      }
      fs.writeFileSync(path.join(staging,"manifest.json"),json(record),{flag:"wx",flush:true})
      task.verify()
      snapshot(run)
      fs.renameSync(staging,destination)
      atomic(()=>{
        adopt(run,record)
        store.set("jobs",jobs.map(item=>item.id===job.id?{...item,state:"completed",progress:1,result:record}:item))
      })
      return record
    } finally {
      // Only this job's own newly-created staging folder may be reclaimed.
      if(fs.existsSync(staging))fs.rmSync(staging,{recursive:true,force:true,maxRetries:3})
    }
  }
  // On interruption reconcile a possible successful rename before allowing
  // another render. No queue entry is used as an authoritative edit receipt.
  function recover(){
    for(const run of list().filter(rendering)){
      const job=jobs.find(j=>j.id===run.jobId)
      try{
        snapshot(run)
        const dir=run.target.destination
        const result=JSON.parse(fs.readFileSync(path.join(dir,"manifest.json"),"utf8"))
        if(!result.verified||result.jobId!==run.jobId||result.runId!==run.id||result.digest!==run.digest||
          result.revision!==run.revision||result.version!==run.version||result.projectId!==run.projectId||
          result.path!==path.join(dir,result.preset==="frame"?"frame.png":"movie.mp4"))throw Error()
        checkFile(result.path,result.sha256)
        if(run.target.final){
          if(result.delivery.movie!==result.path||result.delivery.zip!==path.join(dir,"project.zip"))throw Error()
          checkFile(result.delivery.zip,result.delivery.zipSha256)
        }
        adopt(run,result)
        if(job) Object.assign(job,{state:"completed",progress:1,result,message:"Recovered verified Director render."})
      }catch{
        run.stage="failed"
        run.message="Interrupted render. Resume to return to the last durable step."
        save(run)
      }
    }
  }
  function control(a,run) {
    if(a.action==="resume"){
      checkStage(run,"paused","failed")
      snapshot(run)
      run.stage=run.returnTo
      delete run.returnTo
      delete run.target
      delete run.message
    }else {
      const pause=a.action==="pause"
      if(["delivered","cancelled"].includes(run.stage)||pause&&run.stage==="paused")
        failure("RUN_STATE","Select an active run.")
      if(rendering(run)){
        const job=jobs.find(j=>j.id===run.jobId)
        if(job)stopJob(job)
      }else if(run.stage!=="failed"&&run.stage!=="paused")run.returnTo=run.stage
      run.stage=pause?"paused":"cancelled"
      delete run.target
    }
    return atomic(()=>{
      save(run,run.stage==="cancelled"?null:undefined)
      return receipt(a,{run})
    })
  }
  async function dispatch(a){
    if(a.action==="catalogue")return {shows:(await import("./compile.mjs")).catalogue(),variants:library.variants(),media:library.entries()}
    if(a.action==="list")return {runs:list()}
    if(a.action==="get"){
      const run=read(a.runId)
      const info={run}
      if(run.stage!=="cancelled"){
        try{info.project=candidate(run)}
        catch(e){info.stale=true;info.reason=e.code||"CANDIDATE_UNAVAILABLE"}
      }
      return info
    }
    if(a.action==="playback"&&a.source!=="mcp"){
      const run=read(a.runId)
      checkDigest(a,run)
      if(!run.preview||run.stage==="cancelled")failure("REVIEW_REQUIRED","Render a complete preview first.")
      snapshot(run)
      const file=run.preview.path
      if(fs.statSync(file).size>30*1024*1024)failure("TOO_LARGE","Open the rendered movie in a local player.")
      checkFile(file,run.preview.sha256)
      return {src:"data:video/mp4;base64,"+fs.readFileSync(file).toString("base64")}
    }
    if(!validId(a.requestId)&&!(a.dryRun&&a.action==="stage"))failure("INVALID_INPUT","Supply a fresh request ID.")
    if(a.dryRun&&a.action!=="stage")failure("INVALID_INPUT","Only staging supports dry run.")
    const old=a.dryRun?null:replay(a)
    if(old)return old
    if(a.action==="stage")return stage(a)
    if(a.action==="register")return library.register(a)
    if(a.action==="import")return library.stage(a)
    if(a.action==="adopt"||a.action==="discard")return library.adopt(a)
    const run=read(a.runId)
    if(a.action==="preview"||a.action==="deliver")return queue(a,run)
    if(a.action==="commit")return commit(a,run)
    if(["pause","resume","cancel"].includes(a.action))return control(a,run)
    failure("INVALID_INPUT","Unknown Director action.")
  }
  return {dispatch,busy,summaries,input,publish,failureResult,recover}
}

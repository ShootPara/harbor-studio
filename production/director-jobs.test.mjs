import {test} from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import fs from "node:fs"
import os from "node:os"
import {once} from "node:events"
import {randomUUID as id} from "node:crypto"
import {spawn} from "node:child_process"
import {setTimeout as sleep} from "node:timers/promises"
import {importZip} from "./storage.mjs"
import {sha} from "./archive.mjs"

// Real Windows host and private disposable profile. No interaction with an
// active desktop, production catalogue, microphone or provider.
async function isolated(t){
  const runtime=process.env.HARBOR_TEST_RUNTIME||import.meta.dirname
  const home=fs.mkdtempSync(path.join(os.tmpdir(),"harbor-director-test-"))
  let proc,url,headers
  const stop=async()=>{
    if(!proc||proc.exitCode!==null||proc.signalCode!==null)return
    const close=once(proc,"close")
    proc.kill("SIGKILL")
    await close
  }
  t.after(async()=>{
    await stop()
    fs.rmSync(home,{recursive:true,force:true,maxRetries:8,retryDelay:100})
  })
  const restart=async()=>{
    await stop()
    proc=spawn(process.env.HARBOR_TEST_NODE||process.execPath,[path.join(runtime,"host.mjs"),String(process.pid)],{
      env:{...process.env,HARBOR_HOME:home,OPENAI_API_KEY:"",ELEVENLABS_API_KEY:""},stdio:["ignore","ignore","inherit"],windowsHide:true})
    const file=path.join(home,"session.json")
    for(let i=0;i<240;i++){
      if(fs.existsSync(file)){
        const session=JSON.parse(fs.readFileSync(file))
        if(session.pid===proc.pid){
          url="http://127.0.0.1:"+session.port+"/api"
          headers={authorization:"Bearer "+session.token,"content-type":"application/json"}
          return
        }
      }
      await sleep(35)
    }
    throw Error("Host failed to start")
  }
  await restart()
  const api=async(op,args={})=>(await fetch(url,{headers,method:"POST",body:JSON.stringify({op,...args})})).json()
  const d=(action,args={})=>api("director",{action,requestId:id(),...args})
  const wait=async(jobId,expected="completed")=>{
    for(let i=0;i<1800;i++){
      const job=(await api("status")).jobs.find(x=>x.id===jobId)
      assert.ok(job,"Missing queued render")
      if(["completed","failed","cancelled"].includes(job.state)){
        assert.equal(job.state,expected,job.message)
        return job.result
      }
      await sleep(100)
    }
    throw Error("Director render timed out")
  }
  return {api,d,wait,restart}
}
const direction={brief:"Walk to the pier and wave, no speech.",spec:{show:"harbor",duration:8,pierAction:"wave",title:"HI!"}}
const target=run=>({runId:run.id,digest:run.digest})
const review={picture:true,sound:true,notes:"Synthetic review acknowledgement for host contract test only."}
const checked=r=>(assert.ok(r.ok,r.message),r)

test("Director isolates the background film, replays lost replies, verifies movie and ZIP, preserves one-step edits",async t=>{
  const {api,d,wait,restart}=await isolated(t)
  const project={id:"unrelated",name:"Unrelated work",width:640,height:360,fps:24,mix:{},audio:[],shots:[{id:"one",duration:48,actors:[]}]}
  checked(await api("create",{requestId:id(),project}))
  project.name="Unsaved work"
  checked(await api("edit",{requestId:id(),projectId:project.id,project,expectedRevision:1}))
  checked(await api("select",{projectId:project.id,shotId:"one",frame:7}))
  const before=checked(await api("status"))
  assert.equal(before.directorVersion,1)
  assert.ok(before.revision>before.savedRevision)
  const a={...direction,requestId:id()}
  const r=checked(await d("stage",a)).run
  assert.equal(r.stage,"staged")
  assert.deepEqual(checked(await d("stage",a)).run,r)
  assert.equal((await d("stage",{...a,brief:"different"})).code,"REQUEST_CONFLICT")
  const key=target(r)
  assert.equal((await d("commit",{...key,review})).code,"RUN_STATE")
  const frame=checked(await d("preview",{...key,preset:"frame",frame:4}))
  assert.equal((await wait(frame.jobId)).frames,1)
  assert.equal((await d("commit",{...key,review})).code,"RUN_STATE")
  const pending=checked(await d("preview",key))
  await restart()
  const interrupted=checked(await d("get",key)).run
  if(interrupted.stage==="failed"){
    assert.equal(checked(await d("resume",key)).run.stage,"staged")
    await wait(checked(await d("preview",key)).jobId)
  }
  const current=checked(await d("get",key))
  assert.equal(current.run.stage,"reviewed")
  assert.match(checked(await d("playback",key)).src,/^data:video\/mp4/)
  assert.equal((await d("commit",{...key,review:{...review,sound:false}})).code,"REVIEW_REQUIRED")
  const approve={...key,review,requestId:id()}
  const accepted=checked(await d("commit",approve))
  assert.equal(accepted.revision,1)
  assert.equal(accepted.projectId,r.projectId)
  await restart()
  assert.ok(checked(await d("commit",approve)).replayed)
  assert.equal((await api("list")).projects.length,2)
  const after=checked(await api("get"))
  assert.equal(after.project.name,project.name)
  assert.equal(after.revision,before.revision)
  assert.equal(after.savedRevision,before.savedRevision)
  const deliver=checked(await d("deliver",key))
  const result=await wait(deliver.jobId)
  const {delivery,stage}=checked(await d("get",key)).run
  assert.equal(stage,"delivered")
  assert.equal(result.frames,192)
  assert.equal(sha(fs.readFileSync(delivery.movie)),delivery.movieSha256)
  assert.equal(sha(fs.readFileSync(delivery.zip)),delivery.zipSha256)
  assert.equal(JSON.parse(fs.readFileSync(delivery.manifest)).digest,r.digest)
  assert.deepEqual(importZip(delivery.zip),current.project)
  assert.equal(checked(await api("status")).projectId,project.id)
  const projectId=r.projectId
  checked(await api("open",{projectId}))
  const change={projectId,brief:"Change the title only",expectedRevision:1,change:{title:"BYE!"}}
  const edit=checked(await d("stage",change)).run
  const revise=target(edit)
  await wait(checked(await d("preview",revise)).jobId)
  checked(await api("directorBusy",{projectId,busy:true}))
  assert.equal((await d("commit",{...revise,review})).code,"EDITOR_BUSY")
  checked(await api("directorBusy",{projectId,busy:false}))
  const updated=checked(await d("commit",{...revise,review}))
  assert.equal(updated.revision,2)
  assert.equal((await api("get")).project.titles[0].text,"BYE!")
  const undone=checked(await api("undo",{projectId,expectedRevision:2,requestId:id()}))
  assert.equal(undone.project.titles[0].text,"HI!")
  const redone=checked(await api("redo",{projectId,expectedRevision:3,requestId:id()}))
  assert.equal(redone.project.titles[0].text,"BYE!")
  assert.equal((await d("deliver",revise)).code,"REVISION_CONFLICT")
  assert.equal(checked(await d("get",revise)).stale,true)
})

test("Director dry run, repair accounting, stale digest, pausing and cancellation preserve the active selection",async t=>{
  const {api,d,wait}=await isolated(t)
  const {run}=checked(await d("stage",{...direction,dryRun:true}))
  assert.equal((await d("get",target(run))).code,"RUN_NOT_FOUND")
  assert.equal((await d("stage",{...direction,brief:"Load C:\\secret\\movie.mov"})).code,"PRIVATE_REFERENCE")
  const initial=checked(await d("stage",direction)).run
  checked(await d("pause",target(initial)))
  assert.equal((await d("preview",target(initial))).code,"RUN_STATE")
  checked(await d("resume",target(initial)))
  const revised=checked(await d("stage",{...direction,...target(initial),spec:{...direction.spec,title:"BYE!"}})).run
  assert.equal((await d("preview",target(initial))).code,"CANDIDATE_CHANGED")
  const third=checked(await d("stage",{...direction,...target(revised)})).run
  assert.equal((await d("stage",{...direction,...target(third)})).code,"REPAIR_LIMIT")
  const queue=checked(await d("preview",target(third)))
  checked(await d("cancel",target(third)))
  await wait(queue.jobId,"cancelled")
  assert.equal((await d("get",target(third))).run.stage,"cancelled")
  assert.equal((await api("status")).projectId,null)
  assert.equal((await api("list")).projects.length,0)
})

test("Registered defaults and staged originals survive restart. Adoption rejects changed files, retains the source and undoes once",async t=>{
  const {api,d,restart}=await isolated(t)
  const {show}=checked(await d("register",{name:"Quiet harbor",spec:direction.spec}))
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"harbor-input-"))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:5}))
  const good=fs.readFileSync(path.join(import.meta.dirname,"sample","sfx.wav"))
  const file=path.join(root,"sound.wav")
  fs.writeFileSync(file,good)
  const request={requestId:id(),path:file}
  const {media}=checked(await d("import",request))
  assert.equal(media.sha256,sha(good))
  assert.ok(media.seconds&&media.sampleRate&&media.channels)
  assert.ok(!JSON.stringify(media).includes(root))
  assert.equal(checked(await d("import",request)).media.id,media.id)
  await restart()
  const catalogue=checked(await d("catalogue"))
  assert.equal(catalogue.media[0].id,media.id)
  assert.equal(catalogue.variants[0].id,show.id)
  const variant=checked(await d("stage",{variantId:show.id,brief:"Wave from the pier",spec:{title:"HELLO!"}}))
  const film=checked(await d("get",target(variant.run))).project
  assert.equal(film.titles[0].text,"HELLO!")
  assert.equal(film.director.spec.pierAction,"wave")
  const projectId=film.id
  checked(await api("create",{requestId:id(),project:film}))
  const adopt={mediaId:media.id,id:"wave",projectId,shotId:film.shots[0].id,start:3,bus:"sfx",expectedRevision:1}
  fs.writeFileSync(file,"broken")
  assert.equal((await d("adopt",adopt)).code,"SOURCE_CHANGED")
  assert.equal((await api("status")).revision,1)
  fs.writeFileSync(file,good)
  const placed={...adopt,requestId:id()}
  assert.equal(checked(await d("adopt",placed)).revision,2)
  assert.equal(checked(await d("adopt",placed)).replayed,true)
  assert.equal((await d("adopt",adopt)).code,"MEDIA_UNAVAILABLE")
  fs.unlinkSync(file)
  const first=checked(await api("get"))
  assert.equal(first.savedRevision,1)
  assert.equal(first.project.audio[0].src,"data:audio/wav;base64,"+good.toString("base64"))
  assert.equal(checked(await api("undo",{projectId,expectedRevision:2,requestId:id()})).project.audio.length,0)
  const second=checked(await api("redo",{projectId,expectedRevision:3,requestId:id()}))
  assert.deepEqual(first.project.audio,second.project.audio)
  const {createCanvas}=await import("@napi-rs/canvas")
  const canvas=createCanvas(16,16)
  const image=path.join(root,"badge.png")
  fs.writeFileSync(image,canvas.toBuffer("image/png"))
  assert.equal((await d("import",{path:image})).code,"INVALID_INPUT")
  canvas.getContext("2d").fillRect(0,0,5,5)
  fs.writeFileSync(image,canvas.toBuffer("image/png"))
  const item=checked(await d("import",{path:image})).media
  assert.equal(item.width,16)
  assert.equal(item.alpha,true)
  checked(await d("adopt",{mediaId:item.id,id:"badge",projectId,shotId:adopt.shotId,x:333,y:610,expectedRevision:4}))
  const added=checked(await api("get")).project.shots[0].actors.at(-1)
  assert.equal(added.x,333)
  assert.equal(added.sourceDigest,item.sha256)
  const unused=checked(await d("import",{path:image})).media
  assert.equal(checked(await d("discard",{mediaId:unused.id})).discarded,true)
  assert.equal(checked(await d("catalogue")).media.length,0)
})

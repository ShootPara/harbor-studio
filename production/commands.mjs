import { templateFor } from "./director/templates.mjs"
import { acting, keepGesture } from "./acting.mjs"
import { applyPlan, guardLocks } from "./plan.mjs"
import { failure } from "./storage.mjs"
import { analyze } from "./media.mjs"
import { pose, actorPose, basePosition, camera, continuationActor } from "./visual.mjs"
import { randomUUID } from "node:crypto"

function find(collection,id,type) {
  const item=collection?.find(v=>v.id===id)
  if(!item) failure("OBJECT_NOT_FOUND","Inspect the project and choose an existing "+type+".",{[type+"Id"]:id})
  return item
}
function upsert(items,key,values,remove) {
  const i=items.findIndex(item=>item[key]===values[key])
  if(remove) {
    if(i<0) failure("OBJECT_NOT_FOUND","Select an existing event to remove.")
    items.splice(i,1)
  } else if(i<0) items.push(values)
  else items[i]={...items[i],...values}
  items.sort((a,b)=>(a.frame??a.start)-(b.frame??b.start))
}
function ensureRange(item,max) {
  if(!Number.isSafeInteger(item.start)||!Number.isSafeInteger(item.end)||item.start<0||item.start>=item.end||item.end>max)
    failure("INVALID_RANGE","Select a nonempty frame range within the target.",{duration:max})
}
export function resolve(catalogue,a) {
  const asset=catalogue.run({op:"library",id:a.assetId,revision:a.assetRevision,libraryId:a.libraryId}).assets[0]
  if(!asset) failure("ASSET_UNAVAILABLE","Select an available pinned library revision.",{assetId:a.assetId,assetRevision:a.assetRevision})
  return {asset,ref:{assetId:asset.id,assetRevision:asset.revision,libraryId:asset.libraryId}}
}
export function capture(p,a) {
  const asset={id:a.id,name:a.name,type:a.type,revision:a.revision,tags:a.tags||[],collections:a.collections||[]}
  if(a.type==="template") {
    asset.template=templateFor(p,a.mode)
    return asset
  }
  const shot=find(p.shots,a.shotId,"shot")
  if(a.type==="set") {
    asset.background=shot.background
    asset.camera=structuredClone(shot.camera)
    asset.steam=shot.steam
    asset.actors=shot.actors.filter(actor=>actor.kind==="prop")
    return asset
  }
  const actor=find(shot.actors,a.actorId,"actor")
  const frame=a.frame??0
  if(frame>=shot.duration) failure("INVALID_RANGE","Select a frame inside the shot.")
  const value=pose(actor,frame,p.fps)
  if(a.type==="character") {
    const {assetId,assetRevision,revision,libraryId,...base}=actor
    asset.actor={...base,keys:[],clips:[],cels:[],attach:[],locked:false}
  } else if(a.type==="cel") asset.cel=find(actor.cels,a.celId,"cel")
  else if(a.type==="pose"||a.type==="expression") {
    const channels=a.type==="pose"?["arm","leg","head","rotation","view","expression","mouth","blink","brow"]:["expression","mouth","blink","brow"]
    asset.pose=Object.fromEntries(channels.filter(k=>value[k]!=null).map(k=>[k,value[k]]))
    asset.kind=actor.kind
  } else if(a.type==="action") {
    const start=a.start??0,end=a.end??shot.duration
    ensureRange({start,end},shot.duration)
    const keys=(actor.keys||[]).filter(k=>k.frame>=start&&k.frame<end).map(k=>({...k,frame:k.frame-start}))
    const cels=(actor.cels||[]).filter(c=>c.start<end&&c.end>start).map(c=>({...c,start:Math.max(c.start-start,0),end:Math.min(c.end,end)-start}))
    const whole=actor.clips?.find(c=>c.start===start&&c.end===end)
    if(!keys.length&&!cels.length&&!whole) failure("NO_KEYS","Choose a whole action or a range with pose keys or drawings.")
    const {start:from,end:to,...motion}=whole??{}
    asset.action={...motion,id:a.id,name:a.name,kind:actor.kind,duration:end-start,keys:keys.length?keys:motion.keys||[],cels:[...motion.cels||[],...cels]}
  } else failure("INVALID_INPUT","Select an asset type supported by capture.")
  return asset
}

async function take(project,a) {
  const cue=find(project.audio,a.cueId,"cue")
  if(cue.locked) failure("LOCKED","Unlock the selected cue.")
  if(a.approveForFinal!==undefined) {
    if(a.approveForFinal!==true || a.src!=null || a.takeId!=null || a.placeholder!=null || a.settings!=null || a.remove)
      failure("INVALID_INPUT","Send approveForFinal true separately from other take edits.")
    if(cue.bus!=="dialogue" || cue.provider!=="openai" || cue.origin!=="synthetic" || cue.placeholder!==true || !cue.src)
      failure("INVALID_INPUT","Select an OpenAI dialogue draft with embedded audio.")
    // Validate the played range without replacing the director's timing or performance.
    let measured
    try { measured=await analyze(cue.src,project.fps,cue.trim,cue.speed) }
    catch { failure("INVALID_INPUT","The draft could not be decoded. Check the audio and FFmpeg installation.") }
    if(measured.duration<cue.duration) failure("INVALID_INPUT","Trim the dialogue to fit the available audio before approval.")
    cue.placeholder=false
    cue.approvedForFinal=true
    return
  }
  if(a.src&&a.takeId) failure("INVALID_INPUT","Use an embedded source or a retained take ID.")
  const {takes=[],...prior}=cue
  const retained=a.takeId?find(takes.map((t,i)=>({id:t.takeId||String(i),take:t})),a.takeId,"take").take:null
  const replacement=a.src?{src:a.src,takeId:a.requestId,trim:0,speed:1,origin:"import",placeholder:a.placeholder??false}:retained
  if(replacement) {
    cue.takes=takes.filter(t=>t!==retained)
    if(cue.src) cue.takes.push({...prior,takeId:prior.takeId||randomUUID()})
    const {src,takeId,origin,placeholder=false,trim=0,speed=1}=replacement
    Object.assign(cue,{src,takeId,origin,placeholder,trim,speed})
    for(const field of ["model","provider","voiceId","voiceName","voiceSettings","transcript","final","approvedForFinal"]) {
      if(replacement[field]==null) delete cue[field]
      else cue[field]=replacement[field]
    }
  }
  Object.assign(cue,a.settings||{})
  if(replacement||a.settings?.speed!=null||a.settings?.trim!=null) {
    const result=await analyze(cue.src,project.fps,cue.trim,cue.speed)
    Object.assign(cue,result)
    if(a.settings?.duration) cue.duration=Math.min(cue.duration,a.settings.duration)
    const kept=(prior.mouth||[]).filter(k=>k.manual||k.locked)
    cue.mouth=[...kept,...result.mouth.filter(k=>k.frame<cue.duration&&!kept.some(prev=>prev.frame===k.frame))]
      .sort((a,b)=>a.frame-b.frame)
    cue.reviewTiming=!!(prior.src&&(cue.duration!==prior.duration||cue.overrides?.length))
    cue.acting=(prior.acting||[]).filter(keepGesture)
    if(cue.actingSettings?.channels?.length) {
      const {start,end,...recipe}=cue.actingSettings
      cue.acting=acting(cue,project.fps,recipe)
    }
  }
}

async function dialogue(project,a) {
  const cue=find(project.audio,a.cueId,"cue")
  if(cue.locked) failure("LOCKED","Unlock the dialogue cue before editing.")
  if(a.command==="lipsync") {
    const result=await analyze(cue.src,project.fps,cue.trim,cue.speed)
    const kept=(cue.mouth||[]).filter(k=>k.manual||k.locked)
    cue.mouth=[...kept,...result.mouth.filter(k=>k.frame<cue.duration && !kept.some(prev=>prev.frame===k.frame))]
      .sort((a,b)=>a.frame-b.frame)
    cue.waveform=result.waveform
    cue.analyzer=result.analyzer
  } else if(a.command==="acting") {
    cue.acting=acting(cue,project.fps,a.options)
    cue.actingSettings=a.options||{}
  } else {
    const field=a.command==="mouth"?"overrides":"acting"
    const items=cue[field]??=[]
    const event=items.some(e=>e.id===a.event.id)?{...a.event}:{manual:true,...a.event}
    if(!a.remove) {
      const merged={...items.find(e=>e.id===event.id),...event}
      ensureRange(merged,cue.duration)
      if(field==="overrides"?!merged.shape:!merged.type) failure("INVALID_INPUT","Choose a mouth shape or acting channel.")
    }
    upsert(items,"id",event,a.remove)
  }
}

async function apply(p,a,catalogue) {
  if(["lipsync","acting","mouth","gesture"].includes(a.command)) return dialogue(p,a)
  if(a.command==="take") return take(p,a)
  if(a.command==="mix") {
    if(!["music","sfx","dialogue"].includes(a.channel)&&!p.shots.some(s=>s.actors.some(actor=>actor.id===a.channel)))
      failure("OBJECT_NOT_FOUND","Select an actor ID or an audio bus.")
    p.mix={...p.mix,[a.channel]:{...p.mix?.[a.channel],...a.settings}}
    return
  }
  const shot=find(p.shots,a.shotId,"shot")
  if(shot.locked) failure("LOCKED","Unlock the shot before editing.",{shotId:shot.id})
  if(a.frame!=null && a.frame>=shot.duration) failure("INVALID_RANGE","Select a frame inside the shot.",{shotId:shot.id,duration:shot.duration})
  if(a.command==="camera") {
    if(typeof a.camera.locked==="boolean")shot.cameraLocked=a.camera.locked
    const {locked,...values}=a.camera
    if(!Object.keys(values).length&&!a.remove)return
    const camera=shot.camera??={x:0,y:0,zoom:1}
    upsert(camera.keys??=[],"frame",{...values,frame:a.frame},a.remove)
    return
  }
  if(a.command==="continue") {
    if(p.shots.some(s=>s.id===a.id)) failure("ID_IN_USE","Choose a fresh shot ID.")
    const actors=shot.actors.map(actor=>continuationActor(p,shot,actor,a.frame,randomUUID(),a.duration))
    const next={...shot,id:a.id,name:a.name,actors,duration:a.duration,camera:{...camera(shot,a.frame),keys:[]},markers:[],approved:false}
    delete next._timing
    p.shots.splice(p.shots.indexOf(shot)+1,0,next)
    return
  }
  if(a.command==="place") {
    const {asset,ref}=resolve(catalogue,a)
    if(asset.template) failure("INVALID_INPUT","Use studio_from_template to create a project from this asset.")
    if(asset.type==="set" || asset.background) {
      const members=asset.actors||[]
      const ids=new Map(members.map(actor=>[actor.id,randomUUID()]))
      const placed=members.map(actor=>({...actor,id:ids.get(actor.id),setInstance:a.id,
        attach:(actor.attach||[]).map(k=>({...k,parentId:ids.get(k.parentId)||null}))}))
      if(shot.actors.some(actor=>actor.setInstance===a.id)) failure("ID_IN_USE","Choose a fresh set instance ID.")
      shot.background=asset.background||"blank"
      if(asset.camera)shot.camera=structuredClone(asset.camera)
      if(asset.steam!=null)shot.steam=asset.steam
      shot.backgroundRef={...ref,id:a.id}
      shot.actors.push(...placed)
    } else if(asset.pose || asset.cel) {
      const actor=find(shot.actors,a.actorId,"actor")
      if(actor.locked) failure("LOCKED","Unlock the selected actor.")
      if(asset.kind&&asset.kind!==actor.kind) failure("INCOMPATIBLE_ASSET","Choose a matching actor kind.")
      if(asset.pose) upsert(actor.keys??=[],"frame",{...asset.pose,...ref,id:a.id,frame:a.frame??a.start??0},false)
      else {
        const start=a.start??0
        const cel={...asset.cel,...ref,id:a.id,start,end:a.end??start+asset.cel.end-asset.cel.start}
        ensureRange(cel,shot.duration)
        if(actor.cels?.some(c=>c.id===a.id)) failure("ID_IN_USE","Choose a fresh cel ID.")
        ;(actor.cels??=[]).push(cel)
      }
    } else if(asset.clip || asset.action || asset.type==="action") {
      const actor=find(shot.actors,a.actorId,"actor")
      if(actor.locked) failure("LOCKED","Unlock the selected actor.")
      const clip=asset.clip||asset.action||asset
      if(clip.kind&&clip.kind!==actor.kind) failure("INCOMPATIBLE_ASSET","Choose a compatible actor for this action.")
      if(actor.clips?.some(c=>c.id===a.id)) failure("ID_IN_USE","Choose a fresh ID for this clip.")
      const start=a.start??0
      const item={...clip,...ref,id:a.id,start,end:a.end??start+(clip.duration??(clip.end-clip.start))}
      ensureRange(item,shot.duration)
      ;(actor.clips??=[]).push(item)
    } else {
      if(shot.actors.some(actor=>actor.id===a.id)) failure("ID_IN_USE","Choose a fresh ID for this actor.")
      const source=asset.actor||asset
      if(!source.kind && !source.src) failure("INCOMPATIBLE_ASSET","This item has no usable actor or artwork.")
      shot.actors.push({x:960,y:940,scale:1,name:asset.name,kind:"image",keys:[],clips:[],attach:[],cels:[],
        ...source,...a.pose,...ref,id:a.id})
    }
    return
  }
  const actor=find(shot.actors,a.actorId,"actor")
  if(a.command==="actor" && a.settings?.locked===false) actor.locked=false
  if(actor.locked) failure("LOCKED","Unlock the selected actor.",{actorId:actor.id})
  switch(a.command) {
    case "actor":Object.assign(actor,a.settings);break
    case "expression":upsert(actor.keys??=[],"frame",{expression:a.expression,frame:a.frame},false);break
    case "pose": {
      const values={...a.pose,frame:a.frame}
      if(!a.remove&&(values.x!=null||values.y!=null)) {
        const base=basePosition(actor,a.frame,values.x??0,values.y??0,p.fps,shot)
        if(values.x!=null)values.x=base.x
        if(values.y!=null)values.y=base.y
      }
      upsert(actor.keys??=[],"frame",values,a.remove)
      break
    }
    case "attach": {
      if(a.parentId) {
        const parent=find(shot.actors,a.parentId,"actor")
        if(parent===actor) failure("INVALID_INPUT","Choose a different parent actor.")
      }
      const origin=a.parentId||a.remove?{x:0,y:0}:actorPose(shot,actor,a.frame,p.fps)
      upsert(actor.attach??=[],"frame",{frame:a.frame,parentId:a.parentId||null,part:a.part??"hand",x:a.x??origin.x,y:a.y??origin.y},a.remove)
      break
    }
    case "cel":
    case "clip":upsert(actor[a.command+"s"]??=[],"id",a[a.command],a.remove);break
    default:failure("UNKNOWN_OPERATION","Unsupported edit command.")
  }
}
export async function change(project,a,catalogue) {
  const draft=structuredClone(project)
  await apply(draft,a,catalogue)
  guardLocks(project,draft,(field,message)=>failure("LOCKED",message,{field}))
  return applyPlan(draft,{version:1},project)
}

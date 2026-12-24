// Pure v1 compiler shared by the editor, host and command clients.
const fail=(field,message,context={})=>{
  throw Object.assign(Error(field+" — "+message),{code:"INVALID_PLAN",context:{field,...context}})
}
const validFrame=f=>Number.isSafeInteger(f)&&f>=0
const textFields=["direction","dialogue","sound"]
export const hasDirection=row=>textFields.some(k=>row[k]?.trim()) || !!row.manual || !!row.locked
const fresh=()=>crypto.randomUUID()

export function formatTime(frames,fps) {
  const s=Math.floor(frames/fps)
  const values=[Math.floor(s/60)%60,s%60,frames%fps]
  if(s>=3600) values.unshift(Math.floor(s/3600))
  return values.map(v=>String(v).padStart(2,"0")).join(":")
}
// Plain seconds, 24f, MM:SS, MM:SS:FF or HH:MM:SS:FF.
export function parseTime(value,fps) {
  const text=String(value).trim()
  if(/^\d+f$/i.test(text)) return Number(text.slice(0,-1))
  if(/^\d+(?:\.\d+)?$/.test(text)) return Math.round(Number(text)*fps)
  if(!/^\d+(?::\d+){1,3}$/.test(text)) fail("Timecode","Use seconds, frames such as 24f, or MM:SS:FF.")
  const n=text.split(":").map(Number)
  const ff=n.length>=3?n.pop():0,seconds=n.pop(),minutes=n.pop(),hours=n.pop()||0
  if(ff>=fps||seconds>=60||hours>0&&minutes>=60) fail("Timecode","Check the seconds and frame fields at "+fps+" fps.")
  return ((hours*60+minutes)*60+seconds)*fps+ff
}

function validRows(rows,length) {
  const ids=new Set()
  let cursor=0
  const ordered=[...rows].sort((a,b)=>a.start-b.start)
  for(const row of ordered) {
    if(typeof row?.id!=="string"||!row.id.trim()||ids.has(row.id)) fail("Sheet","Each row needs a unique ID.")
    ids.add(row.id)
    const at="Row "+row.id
    if(!validFrame(row.start)||!validFrame(row.end)||row.end<=row.start) fail(at,"End must be after start.")
    if(row.start<cursor) fail(at,"Overlaps the previous row.")
    if(textFields.some(k=>row[k]!=null&&typeof row[k]!=="string")) fail(at,"Directions must be text.")
    if(length && row.end>length) fail(at,"Length cuts through “"+(row.direction||row.dialogue||row.sound||"empty row").slice(0,90)+"”. Revise that range first.")
    cursor=row.end
  }
  return ordered
}
export function fillSheet(rows,length,interval,id=fresh) {
  if(!validFrame(length)||!validFrame(interval)||length<1||interval<1) fail("Timing","Use a positive length and interval.")
  const keep=validRows(rows.filter(hasDirection),length)
  const old=new Map(rows.map(r=>[r.start+"-"+r.end,r]))
  const result=[]
  let cursor=0
  function fill(to) {
    while(cursor<to) {
      if(result.length>=10000) fail("Sheet","Use a longer interval for fewer than 10,000 rows.")
      const end=Math.min(to,cursor+interval)
      result.push(old.get(cursor+"-"+end)||{id:id(),start:cursor,end,direction:"",dialogue:"",sound:""})
      cursor=end
    }
  }
  for(const row of keep) {fill(row.start);result.push(row);cursor=row.end}
  fill(length)
  return result
}
export function sheetTable(rows,fps) {
  function cell(v) {
    const value=String(v??"")
    return /[\t\r\n"]/.test(value)?'"'+value.replaceAll('"','""')+'"':value
  }
  return [["id","start","end",...textFields],...rows.map(r=>[r.id,formatTime(r.start,fps),formatTime(r.end,fps),...textFields.map(k=>r[k])])]
    .map(row=>row.map(cell).join("\t")).join("\r\n")
}
export function parseSheetTable(input,fps,id=fresh) {
  const text=input.replace(/^\uFEFF/,"").replaceAll("\r\n","\n")
  const separator=text.split("\n",1)[0].includes("\t")?"\t":","
  const table=[]
  let row=[],cell="",quoted=false
  for(let i=0;i<=text.length;i++) {
    const ch=text[i]??"\n"
    if(ch==='"' && quoted && text[i+1]==='"') {cell+='"';i++}
    else if(ch==='"' && (quoted||!cell)) quoted=!quoted
    else if(!quoted && (ch===separator||ch==="\n")) {
      row.push(cell);cell=""
      if(ch==="\n") {if(row.some(v=>v.trim()))table.push(row);row=[]}
    } else cell+=ch
  }
  if(quoted||table.length<2) fail("Table","Supply a header and at least one complete row.")
  const headings=table.shift().map(s=>s.toLowerCase().trim())
  if(!["start","end","direction"].every(k=>headings.includes(k))) fail("Table","Use columns start, end, direction, dialogue, sound, id.")
  return validRows(table.map((values,i)=>{
    if(values.length>headings.length) fail("Table line "+(i+2),"Found extra columns. Quote descriptions containing commas.")
    const field=k=>values[headings.indexOf(k)]||""
    return {id:field("id")||id(),start:parseTime(field("start"),fps),end:parseTime(field("end"),fps),
      direction:field("direction"),dialogue:field("dialogue"),sound:field("sound")}
  }))
}

const children=["actors","clips","cels"]
const timed=["start","end","duration"]
const tracks=["titles","shots","actors","clips","cels","actions","audio","sheet","notes","keys","bridgeKeys","attach","mouth","acting","overrides","starterActions"]
const metadata=new Set(["frame","curve","ease","locked","manual","remove","acceptManual","generated","id"])
const channels=k=>Object.keys(k).filter(c=>!metadata.has(c))
const same=(a,b)=>JSON.stringify(a,stable)===JSON.stringify(b,stable)
function stable(k,v) {
  if(k==="_timing")return
  if(v && typeof v==="object"&&!Array.isArray(v))return Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]]))
  return v
}
// Shared protection for full editor writes, plans and individual commands.
// Inspect omitted descendants too. A locked entry may only be unlocked in place.
export function guardLocks(before,after,reject=fail,at="project") {
  const block=field=>reject(field,"Unlock this item separately before changing or removing it.",{locked:true})
  if(before.locked && !(after && (after.locked===true || after.locked===false) && same(before,{...after,locked:true})))block(at)
  if(before.cameraLocked && (!after || after.cameraLocked==null || !same(before.camera,after.camera)))block(at+".camera")
  if(before.camera)guardLocks(before.camera,after?.camera,reject,at+".camera")
  for(const field of tracks) {
    const entries=before[field]
    if(!Array.isArray(entries)||!entries.length)continue
    const next=Array.isArray(after?.[field])?after[field]:[]
    const byId=new Map(next.filter(v=>v?.id!=null).map(v=>[v.id,v]))
    for(const item of entries) {
      if(!item || typeof item!=="object")continue
      const counterpart=item.id!=null?byId.get(item.id):item.locked?
        next.find(v=>v?.frame===item.frame && same(item,{...v,locked:true})):undefined
      guardLocks(item,counterpart,reject,at+"."+field+"."+(item.id??item.frame??item.start))
    }
  }
}
function protectedChildren(obj) {
  return !!obj && (obj.manual || obj.locked || obj.cameraLocked || protectedChildren(obj.camera) ||
    tracks.some(k=>Array.isArray(obj[k])&&obj[k].some(protectedChildren)))
}
// Local action tracks store one row per channel so interpolation and lock
// state can differ at a shared frame. Preserve row identity on round-trip.
function actionKeys(before=[],incoming,field,replace,acceptManual) {
  if(!Array.isArray(incoming))fail(field,"Expected action keys.")
  const result=replace?[]:structuredClone(before)
  const seen=new Map()
  for(const patch of incoming) {
    if(!validFrame(patch?.frame))fail(field,"Invalid action key frame.")
    const fields=channels(patch)
    if(!seen.has(patch.frame))seen.set(patch.frame,new Set())
    for(const key of fields) {
      if(seen.get(patch.frame).has(key))fail(field,"Repeated "+key+" at frame "+patch.frame+".")
      seen.get(patch.frame).add(key)
    }
    const prior=before.filter(k=>k.frame===patch.frame && (!fields.length || fields.some(ch=>Object.hasOwn(k,ch))))
    if(!acceptManual&&!patch.acceptManual&&prior.some(k=>k.manual&&!same(k,patch)))fail(field,"Review manual action keys before replacing them.")
    if(!replace)for(const k of [...result])if(k.frame===patch.frame) {
      for(const ch of fields)delete k[ch]
      if(!fields.length||!channels(k).length)result.splice(result.indexOf(k),1)
    }
    if(!patch.remove) {
      const {acceptManual:accepted,...key}=patch
      result.push(key)
    }
  }
  if(replace&&!acceptManual && before.some(k=>k.manual && channels(k).some(ch=>!seen.get(k.frame)?.has(ch))))
    fail(field,"Review omitted manual action keys first.")
  return result
}
function mergeKeys(before=[],incoming,field,replace,acceptManual) {
  if(!Array.isArray(incoming)) fail(field,"Expected an array of keys.")
  const old=new Map(before.map(key=>[key.frame,key]))
  const keys=replace?new Map():new Map(old),seen=new Set()
  for(const key of incoming) {
    if(!validFrame(key?.frame)||seen.has(key.frame))fail(field,"Use one key per frame.")
    seen.add(key.frame)
    const prior=old.get(key.frame)
    if((prior?.locked||prior?.manual)&&!key.acceptManual&&!acceptManual&&
      Object.keys(key).some(k=>k!=="acceptManual"&&key[k]!==prior[k]))
      fail(field+"."+key.frame,"Review the manual key and set acceptManual to change it.",{manualConflict:true})
    if(key.remove) {
      if(!prior)fail(field,"No such key at "+key.frame)
      keys.delete(key.frame)
    } else {
      const next={...(replace?{}:prior),...key}
      delete next.acceptManual
      keys.set(key.frame,next)
    }
  }
  if(replace&&!acceptManual)for(const key of before)if((key.manual||key.locked)&&!seen.has(key.frame))
    fail(field,"Review omitted manual keys before replacing the track.",{manualConflict:true})
  return [...keys.values()].sort((a,b)=>a.frame-b.frame)
}
function merge(old=[],rows,field,replace=false) {
  if(!Array.isArray(rows)) fail(field,"Expected an array.")
  const byId=new Map(old.map(item=>[item.id,item]))
  const seen=new Set(),result=replace?new Map():new Map(byId)
  rows.forEach((item,i)=>{
    if(typeof item?.id!=="string"||!item.id.trim()||seen.has(item.id)) fail(field+"["+i+"]","Missing or repeated ID.")
    const where=field+"."+item.id
    seen.add(item.id)
    const prior=byId.get(item.id)
    const differs=k=>JSON.stringify(item[k])!==JSON.stringify(prior?.[k])
    if(prior&&!item.acceptManual) {
      if(item.remove && protectedChildren(prior) || replace && [...tracks,"camera"].some(key=>item[key]==null &&
        (Array.isArray(prior[key])?prior[key].some(protectedChildren):protectedChildren(prior[key]))))
        fail(where,"Review omitted manual or locked content before replacing this item.",{manualConflict:true})
      for(const key of ["acting","mouth","overrides","attach"]) if(Array.isArray(item[key])&&prior[key]?.some?.(v=>v.manual&&!item[key].some(n=>same(v,n))))
        fail(where,"Review manual changes in "+key+".",{manualConflict:true})
      const changed=Object.keys(item).filter(k=>!["acceptManual","_timing"].includes(k)&&differs(k))
      if((prior.manual||prior.locked)&&changed.length ||
        timed.some(k=>prior._timing?.[k]!=null && prior[k]!==prior._timing[k] && (item.remove||changed.includes(k))))
        fail(where,"Review manual edits or locks. Set acceptManual on this entry to authorize the change.",{id:item.id,manualConflict:true})
    }
    if(item.remove) {
      if(!prior) fail(where,"No such item to remove.")
      result.delete(item.id)
      return
    }
    const next={...(replace?{}:prior),...item}
    delete next.acceptManual
    delete next._timing
    if(prior?._timing) next._timing={...prior._timing}
    if(field!=="sheet") for(const k of timed) if(item[k]!=null) (next._timing??={})[k]=item[k]
    if(item.keys!=null) next.keys=(field==="actions"||field.endsWith(".clips")?actionKeys:mergeKeys)(prior?.keys,item.keys,where+".keys",replace,item.acceptManual)
    if(item.bridgeKeys!=null)next.bridgeKeys=actionKeys(prior?.bridgeKeys,item.bridgeKeys,where+".bridgeKeys",replace,item.acceptManual)
    if(item.camera) {
      next.camera={...(replace?{}:prior?.camera),...item.camera}
      if(item.camera.keys!=null) next.camera.keys=mergeKeys(prior?.camera?.keys,item.camera.keys,where+".camera",replace,item.acceptManual)
    }
    for(const k of children) if(item[k]!=null) next[k]=merge(prior?.[k],item[k],where+"."+k,replace)
    result.set(item.id,next)
  })
  if(replace) for(const prior of old) if(!seen.has(prior.id)&&protectedChildren(prior))
    fail(field+"."+prior.id,"Explicitly remove the protected entry with acceptManual first.")
  return [...result.values()]
}
function keyCheck(keys,duration,field) {
  for(const key of keys||[]) {
    if(!validFrame(key.frame)||key.frame>=duration) fail(field,"Key outside the available frame range.")
    if(key.view&&!["front","right","left","profile","leftProfile","back"].includes(key.view)) fail(field,"Unknown view "+key.view)
  }
}
export function* dialogueConflicts(audio=[]) {
  const last=new Map()
  for(const cue of [...audio].sort((a,b)=>a.start-b.start)){
    if(!cue.actorId||cue.bus!=="dialogue")continue
    const k=JSON.stringify([cue.shotId,cue.actorId])
    const previous=last.get(k)
    if(previous && previous.start+previous.duration>cue.start)yield [previous,cue]
    if(!previous || cue.start+cue.duration>previous.start+previous.duration)last.set(k,cue)
  }
}
export function checkDialogue(audio,previous) {
  const key=pair=>JSON.stringify(pair.map(c=>[c.id,c.shotId,c.actorId,c.start,c.duration]))
  const existing=new Set([...dialogueConflicts(previous)].map(key))
  for(const pair of dialogueConflicts(audio)) if(!existing.has(key(pair))) {
    const [a,b]=pair
    fail(b.id,"Overlapping dialogue for the same actor. Move or trim "+a.id+" or "+b.id+".",{cueId:b.id,shotId:b.shotId,actorId:b.actorId})
  }
}
export function validActionOffsets(clip) {
  return (clip.sourceOffset==null||Number.isFinite(clip.sourceOffset)&&clip.sourceOffset>=0) &&
    (clip.travelOffset==null||Number.isFinite(clip.travelOffset))
}
export function resolveAction(p,actor,clip,field) {
  if(!clip.actionId || clip.keys?.length || clip.placeholder)return
  const action=p.actions?.find(a=>a.id===clip.actionId)
  if(!action) {
    if(clip.type&&clip.sourceDuration&&Array.isArray(clip.keys))return
    fail(field,"Unknown action "+clip.actionId)
  }
  if(action.kind&&action.kind!==actor.kind)fail(field,"Remap this action to a compatible actor first.")
  const {id,start,end,locked,manual,_timing,...source}=action
  const local={...clip}
  if(!local.keys?.length)delete local.keys
  Object.assign(clip,structuredClone(source),local)
  clip.sourceDuration??=action.sourceDuration??action.duration
}
function validateProject(p,before) {
  if(!p.shots.length) fail("shots","Keep at least one shot.")
  for(const action of p.actions||[])if(!validActionOffsets(action))fail(action.id,"Invalid action offset.")
  let duration=0
  for(const s of p.shots) {
    if(!validFrame(s.duration)||s.duration<1) fail(s.id,"Invalid duration.")
    duration+=s.duration
    s.actors??=[]
    keyCheck(s.camera?.keys,s.duration,s.id+".camera")
    for(const a of s.actors) {
      const field=s.id+"/"+a.id
      if(a.view&&!["front","right","left","profile","leftProfile","back"].includes(a.view)) fail(field,"Unknown view "+a.view)
      if(a.assetRevision!=null&&(!validFrame(a.assetRevision)||!a.assetRevision)) fail(field,"Invalid asset revision.")
      keyCheck(a.keys,s.duration,field)
      keyCheck(a.attach,s.duration,field)
      for(const k of a.attach||[]) if(k.parentId&&(k.parentId===a.id||!s.actors.some(b=>b.id===k.parentId))) fail(field,"Unknown attachment parent.")
      for(const entries of [a.cels||[],a.clips||[]]) for(const c of entries) {
        const at=field+"/"+c.id
        if(!validFrame(c.start)||!validFrame(c.end)||c.end>s.duration||c.start>=c.end) fail(at,"Invalid span.")
        if(entries.some(b=>b!==c&&b.target===c.target&&b.start<c.end&&b.end>c.start)) fail(at,"Overlapping spans.")
        if(entries===a.clips) {
          resolveAction(p,a,c,at)
          if(!validActionOffsets(c))fail(at,"Invalid action offset.")
        }
      }
    }
  }
  for(const c of p.audio||[]) {
    const s=p.shots.find(x=>x.id===c.shotId)
    if(c.shotId&&!s) fail(c.id,"Unknown shot.")
    if(c.actorId&&!s?.actors.some(a=>a.id===c.actorId)) fail(c.id,"Actor must belong to the named shot.")
    if(!validFrame(c.start)||!validFrame(c.duration)||c.duration<1||c.start+c.duration>(s?.duration??duration)) fail(c.id,"Invalid audio span.")
  }
  checkDialogue(p.audio,before?.audio)
  return p
}
export function applyPlan(project,plan,before=project) {
  if(plan?.version!==1) fail("version","Expected a version 1 plan.")
  if(plan.fps!=null&&plan.fps!==project.fps) fail("fps","Plan and project frame rates differ.")
  const p=structuredClone(project)
  for(const k of ["shots","audio","notes","sheet","actions","titles"]) if(plan[k]!=null) p[k]=merge(p[k],plan[k],k,plan.replace===true)
  if(plan.mix) p.mix={...p.mix,...plan.mix}
  for(const k of ["sheetDuration","sheetInterval"]) if(plan[k]!=null) {
    if(!validFrame(plan[k])||!plan[k]) fail(k,"Use a positive frame count.")
    p[k]=plan[k]
  }
  if(p.sheet) p.sheet=validRows(p.sheet,p.sheetDuration)
  guardLocks(before,p)
  return validateProject(p,before)
}

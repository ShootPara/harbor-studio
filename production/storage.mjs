import { DatabaseSync } from "node:sqlite"
import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import fs from "node:fs"
import path from "node:path"
import { zip, unzip, sha } from "./archive.mjs"
import { guardLocks, checkDialogue, resolveAction, validActionOffsets } from "./plan.mjs"
import { reconcileLinks, validateDirector } from "./director/links.mjs"
import { validateRaster } from "./decode.mjs"

export const failure = (code,message,context={}) => { throw Object.assign(Error(message),{code,context}) }
const assert = (condition,message) => { if (!condition) failure("INVALID_INPUT",message) }
const identifier = value => typeof value === "string" && value.trim() && value.length < 256 && !/[\u0000-\u001f]/.test(value)
export const json = JSON.stringify
const time = () => new Date().toISOString()
const ref = "harbor-media://"
const dataUri = /^data:[^,]*;base64,/i
const reserved = /^(?:__proto__|constructor|prototype|api[_-]?key|access[_-]?token|authorization|password|credential|secret)$/i
const record=x=>!!x&&typeof x==="object"&&!Array.isArray(x)
const frame=x=>Number.isSafeInteger(x)&&x>=0
const validId=x=>identifier(x)&&!/[<>"`]/.test(x)&&!reserved.test(x)
const optionalText=x=>x==null||typeof x==="string"
function source(value,kind) {
  if(value==null||value==="")return
  assert(typeof value==="string","Media source must be a data URL.")
  const pos=value.indexOf(",")
  const head=value.slice(0,Math.max(0,Math.min(200,pos)))
  const image=/^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|avif);base64$/i.test(head)
  const audio=/^data:(?:audio\/[\w.+-]+|video\/(?:webm|mp4)|application\/(?:octet-stream|ogg))(?:;codecs=[\w.-]+)?;base64$/i.test(head)
  const font=/^data:(?:font\/[\w.+-]+|application\/(?:font-[\w.+-]+|x-font-[\w.+-]+));base64$/i.test(head)
  assert(pos>0 && pos<200 && (kind==="image"?image:kind==="audio"?audio:image||audio||font),
    "Use embedded audio, raster artwork or font bytes. External media links are not portable.")
  const content=value.slice(pos+1)
  assert(content.length>0&&content.length%4===0&&/^[a-z0-9+/]+={0,2}$/i.test(content),"Malformed base64 media.")
  if(image) {
    validateRaster(value)
    const bytes=Buffer.from(content.slice(0,32),"base64")
    const ascii=bytes.toString("latin1")
    assert(bytes.length>=2&&bytes.readUInt16BE(0)===0xffd8||ascii.startsWith("\x89PNG\r\n\x1a\n")||
      ascii.startsWith("GIF8")||ascii.startsWith("BM")||ascii.startsWith("RIFF")&&ascii.slice(8,12)==="WEBP"||
      ascii.slice(4,12)==="ftypavif","The embedded image needs valid raster artwork.")
  }
}

function connect(file,version=1) {
  const db = new DatabaseSync(file)
  db.exec("PRAGMA busy_timeout=2000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON")
  if (db.prepare("PRAGMA user_version").get().user_version > version) {
    db.close()
    failure("FORMAT_NEWER","This database requires a newer studio version. The original file is unchanged.")
  }
  return db
}
export function transaction(db,fn) {
  db.exec("BEGIN IMMEDIATE")
  try {
    const out = fn()
    db.exec("COMMIT")
    return out
  } catch(e) {
    if (db.isTransaction) db.exec("ROLLBACK")
    throw e
  }
}
// One copy per unique data URL per project. Undo and checkpoints retain
// references to immutable media. No camera samples or binary bodies in receipts.
function split(value,save) {
  let expansion=0
  const body=json(value,(key,item)=>{
    assert(!reserved.test(key),"Remove private configuration or reserved fields before saving.")
    if(key==="src") source(item)
    if(typeof item === "string") {
      assert(!item.startsWith(ref),"Unresolved internal media reference.")
      if(dataUri.test(item)) {
        const bytes = Buffer.from(item)
        const hash = sha(bytes)
        expansion+=bytes.length-ref.length-hash.length
        save(hash,bytes)
        return ref+hash
      }
    }
    return item
  })
  if(Buffer.byteLength(body)+expansion>256*1024*1024)
    failure("TOO_LARGE","Expanded project exceeds 256 MiB. Reduce the embedded asset sizes before saving.")
  return body
}
export function checkStorage(project) {split(project,()=>{})}
function join(text,load) {
  const seen = new Map()
  let expanded=Buffer.byteLength(text)
  return JSON.parse(text,(key,item)=>{
    assert(!reserved.test(key),"Invalid private or reserved field.")
    if(typeof item !== "string" || !item.startsWith(ref)) {
      if(key==="src")source(item)
      return item
    }
    const hash = item.slice(ref.length)
    if (!seen.has(hash)) {
      const bytes = load(hash)
      if (!bytes || sha(bytes)!==hash) failure("MEDIA_UNAVAILABLE","Project media is missing or damaged.",{hash})
      const value = Buffer.from(bytes).toString()
      assert(dataUri.test(value),"Invalid archive media type.")
      seen.set(hash,value)
    }
    expanded+=seen.get(hash).length-item.length
    assert(expanded<=256*1024*1024,"Expanded project exceeds the 256 MiB editor limit.")
    return seen.get(hash)
  })
}
export function validate(p,previous,restore=false) {
  assert(record(p)&&validId(p.id)&&typeof p.name==="string"&&p.name.trim(),"A project ID and name are required.")
  assert(Number.isInteger(p.fps) && p.fps>0 && p.fps<=240,"Set an integer frame rate from 1 to 240.")
  for(const k of ["width","height"]) assert(Number.isInteger(p[k]) && p[k]>0 && p[k]<=16384,"Invalid output "+k)
  assert(Array.isArray(p.shots) && p.shots.length>0,"Add at least one shot.")
  const rows = (items,type,unique=false) => {
    if(items===undefined)return []
    assert(Array.isArray(items), "Expected "+type+" array.")
    const ids = new Set()
    for (const item of items) {
      assert(record(item)&&optionalText(item.name),"Invalid "+type+" object.")
      if(unique) {
        assert(validId(item.id)&&!ids.has(item.id),"Missing or duplicate "+type+" ID.")
        ids.add(item.id)
      }
    }
    return items
  }
  const pose=item=>{
    assert(record(item),"Expected pose or camera object.")
    for(const k of ["x","y","zoom","arm","head","leg","rotation","scale","opacity","rigFrame","offsetX","offsetY"])
      if(item[k]!=null)assert(Number.isFinite(item[k]),"Invalid numeric "+k+" control.")
    for(const k of ["view","expression","kind"])assert(optionalText(item[k]),"Invalid "+k+".")
  }
  const keys=(items,max)=>{
    for(const key of rows(items,"key")) {
      assert(frame(key.frame)&&(max==null||key.frame<max),"Key outside the available frame range.")
      pose(key)
    }
  }
  const span=(item,max)=>{
    assert(frame(item.start)&&frame(item.end)&&item.end>item.start&&(max==null||item.end<=max),"Invalid clip or exposure range.")
  }
  const cels=(items,max)=>{
    for(const cel of rows(items,"cel",true)) {
      span(cel,max)
      source(cel.src,"image")
      for(const layer of rows(cel.layers,"drawing layer")) source(layer.src,"image")
    }
  }
  const animation=clip=>{
    assert(validActionOffsets(clip),"Invalid action offset.")
    for(const k of ["duration","sourceDuration"]) if(clip[k]!=null)assert(frame(clip[k])&&clip[k]>0,"Invalid action duration.")
    keys(clip.keys)
    keys(clip.bridgeKeys)
    for(const k of ["trimStart","trimEnd","bridge"])if(clip[k]!=null)assert(frame(clip[k]),"Invalid action timing.")
    if(clip.speed!=null)assert(Number.isFinite(clip.speed)&&clip.speed>0,"Invalid action speed.")
    cels(clip.cels)
    if(clip.views!=null)assert(Array.isArray(clip.views)&&clip.views.every(v=>typeof v==="string"),"Invalid turn views.")
    assert(optionalText(clip.type),"Invalid action type.")
  }
  const drawing=art=>{
    if(typeof art==="string")source(art,"image")
    else if(art!=null){assert(record(art),"Expected drawing source.");source(art.src,"image")}
  }
  for(const shot of rows(p.shots,"shot",true)) {
    assert(frame(shot.duration)&&shot.duration>0,"Invalid shot duration for "+shot.id)
    if(shot.background!=null) {
      const bg=shot.background
      assert(typeof bg==="string","Invalid background.")
      if(bg.startsWith("data:"))source(bg,"image")
      else assert(/^(?:[a-z0-9_-]+|#[a-f0-9]{3,8}|(?:rgb|hsl)a?\([0-9.,% /-]+\))$/i.test(bg),"Use an embedded image, local preset or CSS color for the background.")
    }
    if(shot.camera!=null){pose(shot.camera);keys(shot.camera.keys,shot.duration)}
    if(shot.actors===undefined)shot.actors=[]
    for(const marker of rows(shot.markers,"marker"))assert(frame(marker.frame),"Invalid marker frame.")
    const events=[]
    for(const actor of rows(shot.actors,"actor",true)) {
      pose(actor)
      keys(actor.keys,shot.duration)
      keys(actor.attach,shot.duration)
      for(const link of actor.attach||[])events.push({...link,id:actor.id})
      if(actor.attach?.length)for(const link of actor.attach) if(link.parentId!=null)
        assert(link.parentId!==actor.id&&shot.actors.some(a=>a.id===link.parentId),"Unknown attachment parent.")
      source(actor.src,"image")
      if(actor.cutouts!=null){
        assert(record(actor.cutouts),"Expected a map of additional cutout views.")
        for(const [view,group] of Object.entries(actor.cutouts)){
          assert(view && view!==actor.cutout?.view && group?.view===view && Object.hasOwn(actor.views||{},view),
            "Each additional cutout needs its own registered view.")
        }
      }
      for(const group of [actor.cutout,...Object.values(actor.cutouts||{})]){
        if(group==null)continue
        assert(record(group),"Expected cutout part registration.")
        for(const [key,part] of Object.entries(group)){
          if(key==="view"){assert(typeof part==="string","Expected a cutout view.");continue}
          assert(record(part)&&typeof part.src==="string"&&part.src&&["x","y","tipX","tipY"].every(k=>Number.isFinite(part[k])),
            "Choose artwork, joint and end coordinates for each cutout part.")
          source(part.src,"image")
        }
      }
      if(actor.frames!=null) {
        assert(Array.isArray(actor.frames),"Expected an array of rig frames.")
        actor.frames.forEach(v=>source(v,"image"))
      }
      if(actor.views!=null) {
        assert(record(actor.views),"Expected a view mapping.")
        for(const view of Object.values(actor.views)) {
          drawing(view)
          for(const key of ["mouthShapes","eyeShapes","browShapes"]) if(view?.[key]!=null) {
            assert(record(view[key]),"Expected a drawing mapping.")
            Object.values(view[key]).forEach(drawing)
          }
        }
      }
      cels(actor.cels,shot.duration)
      for(const clip of rows(actor.clips,"clip",true)) {
        resolveAction(p,actor,clip,shot.id+"/"+actor.id+"/"+clip.id)
        span(clip,shot.duration)
        animation(clip)
      }
    }
    const parents=new Map()
    events.sort((a,b)=>a.frame-b.frame)
    for(let i=0;i<events.length;) {
      const start=i
      while(i<events.length&&events[i].frame===events[start].frame) {
        const link=events[i++]
        parents.set(link.id,link.parentId)
      }
      for(let j=start;j<i;j++) {
        const visited=new Set()
        for(let id=events[j].id;id;id=parents.get(id)) {
          assert(!visited.has(id),"An attachment would create a cycle.")
          visited.add(id)
        }
      }
    }
  }
  if(p.audio===undefined)p.audio=[]
  if(p.mix===undefined)p.mix={}
  assert(record(p.mix)&&Object.values(p.mix).every(record),"Expected mixer channels.")
  for(const cue of rows(p.audio,"audio",true)) {
    assert(frame(cue.start)&&frame(cue.duration)&&cue.duration>0,"Invalid audio range.")
    assert(cue.bus==null||["sfx","dialogue","music"].includes(cue.bus),"Unknown audio bus.")
    source(cue.src,"audio")
    for(const take of rows(cue.takes,"take")) source(take.src,"audio")
    for(const key of rows(cue.mouth,"mouth key"))assert(frame(key.frame)&&optionalText(key.shape),"Invalid mouth key.")
    for(const key of [...rows(cue.acting,"gesture"),...rows(cue.overrides,"override")]) span(key)
    if(cue.waveform!=null)assert(Array.isArray(cue.waveform)&&cue.waveform.every(Number.isFinite),"Invalid waveform.")
    for(const k of ["gain","speed","trim","fadeIn","fadeOut"]) if(cue[k]!=null)
      assert(Number.isFinite(cue[k])&&cue[k]>=0&&(k!=="speed"||cue[k]>0),"Invalid cue "+k+".")
  }
  checkDialogue(p.audio,previous?.audio)
  for(const action of rows(p.actions,"action",true))animation(action)
  for(const note of rows(p.notes,"note"))if(note.frame!=null)assert(frame(note.frame),"Invalid note frame.")
  for(const row of rows(p.sheet,"sheet row",true))span(row)
  if(previous&&!restore&&p.director)reconcileLinks(previous,p)
  if(p.titles?.length&&!p.titleTypeface) {
    const asset=file=>fs.readFileSync(new URL('./shows/'+file,import.meta.url))
    p.titleTypeface={name:'Lilita One',src:'data:font/ttf;base64,'+asset('LilitaOne-Regular.ttf').toString('base64'),license:asset('OFL.txt').toString()}
  }
  validateDirector(p)
  return p
}
const directorFormat=p=>!!(p.director||p.titles)
export function requestHash(input) {
  const exclude = new Set(["sessionId","requestId"])
  return sha(json(input,(key,v)=>{
    if(v === input || (v && typeof v==="object"&&!Array.isArray(v))) {
      return Object.fromEntries(Object.keys(v).sort().filter(k=>v!==input||!exclude.has(k)).map(k=>[k,v[k]]))
    }
    return v
  }))
}
function receipt(db,a,hash,r) {
  if(!a.requestId) return
  assert(identifier(a.requestId),"Invalid request ID.")
  db.prepare("INSERT INTO requests VALUES(?,?,?)").run(a.requestId,hash,json(r))
}
function lookup(db,a,hash) {
  if (!a.requestId) return null
  const record = db.prepare("SELECT * FROM requests WHERE id=?").get(a.requestId)
  if(!record) return null
  if(record.hash!==hash) failure("REQUEST_CONFLICT","This request ID was already used with a different payload. Supply a new ID.")
  return {...JSON.parse(record.result),replayed:true}
}
const reqTable="CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, hash TEXT NOT NULL, result TEXT NOT NULL)"
export function openStore(home) {
  fs.mkdirSync(home,{recursive:true})
  const db = connect(path.join(home,"projects.sqlite"),2)
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS versions(project TEXT, n INTEGER, data TEXT NOT NULL, PRIMARY KEY(project,n));
    CREATE TABLE IF NOT EXISTS media(project TEXT, hash TEXT, bytes BLOB NOT NULL, PRIMARY KEY(project,hash));
    CREATE TABLE IF NOT EXISTS retirements(project TEXT, revision INTEGER, data TEXT NOT NULL, PRIMARY KEY(project,revision));
    CREATE TABLE IF NOT EXISTS pending_cleanup(project TEXT, hash TEXT, PRIMARY KEY(project,hash));
    CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_runs(id TEXT PRIMARY KEY, project TEXT, updated TEXT, data TEXT NOT NULL, candidate BLOB);
    CREATE TABLE IF NOT EXISTS director_intake(id TEXT PRIMARY KEY, file TEXT NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_variants(id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_receipts(id TEXT PRIMARY KEY, hash TEXT NOT NULL, data TEXT NOT NULL);
    ${reqTable};
  `)
  if(!db.prepare("PRAGMA user_version").get().user_version)db.exec("PRAGMA user_version=1")
  const setting = k => JSON.parse(db.prepare("SELECT data FROM settings WHERE k=?").get(k)?.data || "null")
  const set = (k,value)=>db.prepare("INSERT OR REPLACE INTO settings VALUES(?,?)").run(k,json(value))
  const meta = id => {
    const row = db.prepare("SELECT data FROM projects WHERE id=?").get(id)
    if(!row) failure("PROJECT_NOT_FOUND","Select a project from the project list.")
    return JSON.parse(row.data)
  }
  const all = () => db.prepare("SELECT data FROM projects").all().map(x=>JSON.parse(x.data)).sort((a,b)=>b.updated.localeCompare(a.updated))
  const list = () => all().map(({id,name,revision,savedRevision,updated})=>({id,name,revision,savedRevision,updated}))
  function read(id,n=meta(id).work) {
    const row = db.prepare("SELECT data FROM versions WHERE project=? AND n=?").get(id,n)
    if(!row) failure("VERSION_NOT_FOUND","This revision is no longer retained. Refresh the project.")
    const get = db.prepare("SELECT bytes FROM media WHERE project=? AND hash=?")
    return join(row.data,hash=>get.get(id,hash)?.bytes)
  }
  function writeVersion(p,rev) {
    if(directorFormat(p))db.exec("PRAGMA user_version=2")
    const save = db.prepare("INSERT OR IGNORE INTO media VALUES(?,?,?)")
    const body = split(p,(key,bytes)=>save.run(p.id,key,bytes))
    db.prepare("INSERT OR REPLACE INTO versions VALUES(?,?,?)").run(p.id,rev,body)
    return body
  }
  const pending=id=>db.prepare("SELECT COUNT(*) AS n FROM pending_cleanup WHERE project=?").get(id).n
  function state(m) {
    return {projectId:m.id,revision:m.revision,savedRevision:m.savedRevision,canUndo:!!m.undo.length,canRedo:!!m.redo.length,
      label:m.label,updated:m.updated,lastLock:m.lastLock,pendingCleanup:pending(m.id)}
  }
  function checkpoints(m) {
    return [{id:"saved",name:"Last saved",version:m.saved},...m.checkpoints]
  }
  function checkpoint(m,name) {
    assert(typeof name==="string" && name.trim(),"Name the checkpoint.")
    m.checkpoints.unshift({id:randomUUID(),name,version:m.work,created:time()})
    return m.checkpoints[0]
  }
  function preview(m,checkpointId) {
    const point = checkpoints(m).find(c=>c.id===checkpointId)
    if(!point) failure("CHECKPOINT_NOT_FOUND","Choose a current checkpoint.")
    return read(m.id,point.version)
  }
  function verify(m,a) {
    if(a.expectedRevision !== m.revision)
      failure("REVISION_CONFLICT","Refresh the project and reapply the edit against its current revision.",state(m))
  }
  const targeted=(a,c)=>a.cueId==null?(!a.dialogueOnly||c.bus==="dialogue"):c.id===a.cueId
  function prepareLock(m,a) {
    verify(m,a)
    // Read and hash-check every durable media blob, independently of the UI.
    const expected=read(m.id,m.work)
    const cues=expected.audio.filter(c=>targeted(a,c))
    if(!cues.length) failure("NO_TAKES","Choose an existing cue with an accepted active take.")
    for(const c of cues) {
      if(c.placeholder || !c.src || !dataUri.test(c.src))
        failure("TAKE_NOT_FINAL","Approve the OpenAI reading or replace the draft or missing take before final lock.",{cueId:c.id})
      delete c.takes
    }
    if(!isDeepStrictEqual(expected,a.project))
      failure("LOCK_CHANGED","Save any edits first. A final lock can only remove alternate takes from the selected cues.")
    return {expected,cues}
  }
  function rebase(m,a,body) {
    // Rewrite snapshots using content references only. Never load an obsolete
    // raw recording into the recovery snapshot or into an audit entry.
    const id=m.id
    // A staged copy could otherwise retain takes retired by final audio lock.
    db.prepare("UPDATE director_runs SET candidate=NULL WHERE project=?").run(id)
    const final=JSON.parse(body)
    const selected=final.audio.filter(c=>targeted(a,c))
    const replacements=new Map(selected.map(c=>[c.id,c]))
    const candidates=new Set(), used=new Set()
    function collect(data,set) {
      for(const match of data.matchAll(/"harbor-media:\/\/([a-f0-9]{64})"/g)) set.add(match[1])
    }
    collect(body,used)
    const retained=new Set([m.work,...m.undo,...m.redo,...m.checkpoints.map(c=>c.version)])
    const fingerprints=new Map()
    const versions=db.prepare("SELECT n FROM versions WHERE project=?").all(id)
    const load=db.prepare("SELECT data FROM versions WHERE project=? AND n=?")
    const write=db.prepare("UPDATE versions SET data=? WHERE project=? AND n=?")
    const remove=db.prepare("DELETE FROM versions WHERE project=? AND n=?")
    for(const {n} of versions) {
      if(n===m.work) {fingerprints.set(n,sha(body));continue}
      const prior=JSON.parse(load.get(id,n).data)
      const old=prior.audio||[]
      collect(json(old.filter(c=>replacements.has(c.id))),candidates)
      if(!retained.has(n)) {remove.run(id,n);continue}
      // Replace only an existing cue's take. A checkpoint before a cut or
      // recording must never acquire the later shot, actor or dialogue.
      prior.audio=old.flatMap(previous=>{
        const locked=replacements.get(previous.id)
        if(!locked) return [previous]
        const shot=prior.shots.find(s=>s.id===previous.shotId)
        if(previous.shotId&&!shot || previous.actorId&&!shot?.actors?.some(actor=>actor.id===previous.actorId)) return []
        const length=shot?.duration??prior.shots.reduce((sum,s)=>sum+s.duration,0)
        const duration=Math.min(previous.duration,locked.duration,length-previous.start)
        if(!(duration>0)) return []
        // Retire only take data. Each checkpoint owns its own direction,
        // placement, holds, locks and timing, even on the same take.
        const cue={...previous,duration}
        delete cue.takes
        for(const key of ["src","takeId","origin","placeholder","trim","speed","model","provider","voiceId","voiceName","voiceSettings",
          "transcript","final","approvedForFinal","waveform","analyzer","analysis","sampleRate","sourceDuration","channels","samples","seconds"]) {
          if(Object.hasOwn(locked,key)) cue[key]=locked[key]
          else delete cue[key]
        }
        const changed=previous.src!==locked.src || (previous.trim??0)!==(locked.trim??0) || (previous.speed??1)!==(locked.speed??1)
        if(changed||duration!==previous.duration) {
          const keep=(previous.mouth||[]).filter(k=>k.manual||k.locked)
          const frames=new Set(keep.map(k=>k.frame))
          if(previous.mouth||locked.mouth)cue.mouth=[...keep,...(locked.mouth||[]).filter(k=>
            !k.manual&&!k.locked&&k.frame<duration&&!frames.has(k.frame))].sort((a,b)=>a.frame-b.frame)
          if(previous.acting||previous.overrides||previous.mouth||locked.mouth)cue.reviewTiming=true
        }
        return [cue]
      })
      const revised=json(prior)
      collect(revised,used)
      fingerprints.set(n,sha(revised))
      write.run(revised,id,n)
    }
    // Adjacent snapshots that differed only in retired takes should not
    // require extra Undo clicks. Preserve both directions of visual history.
    function dedup(stack) {
      const next=[]
      let previous=fingerprints.get(m.work)
      for(const version of [...stack].reverse()) {
        const key=fingerprints.get(version)
        if(key!==previous) next.push(version)
        previous=key
      }
      return next.reverse()
    }
    m.undo=dedup(m.undo)
    m.redo=dedup(m.redo)
    const accepted=selected.map(c=>({cueId:c.id,takeId:c.takeId,hash:c.src.slice(ref.length)}))
    for(const c of accepted)candidates.delete(c.hash)
    const retired=[...candidates].filter(hash=>!used.has(hash))
    const shared=[...candidates].filter(hash=>used.has(hash))
    const defer=db.prepare("INSERT OR IGNORE INTO pending_cleanup VALUES(?,?)")
    for(const hash of retired) defer.run(id,hash)
    m.lastLock={revision:m.revision,at:time(),cueIds:selected.map(c=>c.id),retired:retired.length,shared:shared.length}
    db.prepare("INSERT INTO retirements VALUES(?,?,?)").run(id,m.revision,json({at:m.lastLock.at,accepted,retired,shared}))
  }
  // Commit the new recovery baseline first. A crash before this follow-up
  // transaction leaves durable work to retry when the editor next opens.
  function cleanup(id) {
    if(!pending(id))return 0
    try {
      transaction(db,()=>{
        const rows=db.prepare("SELECT hash FROM pending_cleanup WHERE project=?").all(id)
        const used=db.prepare("SELECT 1 FROM versions WHERE project=? AND instr(data,?)>0 LIMIT 1")
        const remove=db.prepare("DELETE FROM media WHERE project=? AND hash=?")
        for(const {hash} of rows) if(!used.get(id,ref+hash)) remove.run(id,hash)
        db.prepare("DELETE FROM pending_cleanup WHERE project=?").run(id)
      })
    } catch {
      // The lock already committed. Never report a successful rollback here.
    }
    return pending(id)
  }
  for(const {project} of db.prepare("SELECT DISTINCT project FROM pending_cleanup").all()) cleanup(project)
  function mutate(a,p,hash,extra={},director) {
    return transaction(db,()=>{
      const creating = a.op==="create"
      const id = creating ? p.id : a.projectId
      if(creating && db.prepare("SELECT 1 FROM projects WHERE id=?").get(id))
        failure("PROJECT_EXISTS","This project ID is already in use. Open the project or choose a new ID.")
      const m = creating ? {id,revision:0,work:0,undo:[],redo:[],checkpoints:[]} : meta(id)
      if(!creating) verify(m,a)
      const oldWork = m.work
      const op = a.op
      const isLock = op==="lock"
      const out = {...extra}
      if(op==="checkpoint") out.checkpoint=checkpoint(m,a.name)
      else if(op==="undo" || op==="redo") {
        if(!m[op].length) failure("EMPTY_HISTORY","No more edits to "+op+".")
        m[op==="redo"?"undo":"redo"].push(m.work)
        m.work=m[op].pop()
        m.revision++
      } else if(op!=="save") {
        if(op==="restore") p=preview(m,a.checkpointId)
        if(op==="applyPlan") checkpoint(m,"Before plan "+time())
        const previous=creating?undefined:read(id,m.work)
        assert(validate(p,previous,op==="restore").id===id,"Edit cannot replace the current project ID.")
        if(previous&&!isLock&&op!=="restore")guardLocks(previous,p,(field,message)=>failure("LOCKED",message,{field}))
        if(!creating&&!isLock) m.undo.push(m.work)
        if(!isLock) m.redo=[]
        if(isLock) p=prepareLock(m,a).expected
        m.work=++m.revision
        const body=writeVersion(p,m.work)
        if(isLock) rebase(m,a,body)
      }
      const project = read(id,m.work)
      if(director && op==="applyPlan" || creating || isLock || op==="save" || oldWork!==m.work && m.saved===m.work) {
        m.saved=m.work
        m.savedRevision=m.revision
        m.usage=references(project)
        m.savedAt=time()
      }
      m.name=project.name
      m.updated=time()
      m.label=a.label || op
      db.prepare("INSERT OR REPLACE INTO projects VALUES(?,?)").run(id,json(m))
      if(creating&&!director) set("active",id)
      const summary = {...state(m),...out,committed:true}
      receipt(db,a,hash,{...summary,version:m.work})
      director?.(m,project)
      return {...summary,project}
    })
  }
  function replay(a,hash) {
    const r = lookup(db,a,hash)
    if(!r) return null
    const m=meta(r.projectId)
    if(m.lastLock?.revision>r.revision)
      failure("RETIRED_REQUEST","The original revision predates final audio lock. Refresh before editing.",state(m))
    if(m.lastLock?.revision===r.revision) r.pendingCleanup=pending(m.id)
    try {return {...r,project:read(r.projectId,r.version)}}
    catch(e){if(e.code!=="VERSION_NOT_FOUND")throw e;return {...r,retired:true}}
  }
  return {db,setting,set,meta,all,list,read,mutate,verify,state,checkpoints,preview,replay,prepareLock,cleanup}
}

// Each saved manifest follows stable IDs. A set can refer to a component
// several times without doubling the count in that component's Used In list.
function references(p) {
  const seen=new Map()
  function walk(item,shotId) {
    if(!item || typeof item!=="object") return
    if(typeof item.assetId==="string") {
      const ref={assetId:item.assetId,revision:item.assetRevision??item.revision,libraryId:item.libraryId,shotId}
      seen.set(json(ref),ref)
    }
    for(const [key,val] of Object.entries(item)) {
      if(key==="shots" && Array.isArray(val)) val.forEach(s=>walk(s,s.id))
      else if(key==="dependencies" && Array.isArray(val)) val.forEach(d=>walk(typeof d==="string"?{assetId:d}:{...d,assetId:d.assetId||d.id},shotId))
      else walk(val,shotId)
    }
  }
  walk(p)
  return [...seen.values()]
}

export function library(store,home) {
  function use(root,expected,create,fn) {
    assert(typeof root==="string" && path.isAbsolute(root),"Choose an absolute library folder.")
    const file=path.join(root,"harbor-catalogue.sqlite")
    const fresh=!fs.existsSync(file)
    if(fresh && (!create || expected)) failure("LIBRARY_OFFLINE","Reconnect the original library or create a new one.")
    if(fresh) fs.mkdirSync(root,{recursive:true})
    const db=connect(file)
    try {
      return transaction(db,()=>{
        if(fresh) {
          db.exec(`
            CREATE TABLE identity(id TEXT PRIMARY KEY);
            CREATE TABLE assets(id TEXT,revision INTEGER,data TEXT NOT NULL,PRIMARY KEY(id,revision));
            CREATE TABLE media(hash TEXT PRIMARY KEY,bytes BLOB NOT NULL);
            CREATE TABLE manifests(id TEXT PRIMARY KEY,savedAt TEXT,data TEXT NOT NULL);
            ${reqTable};
            PRAGMA user_version=1;
          `)
          db.prepare("INSERT INTO identity VALUES(?)").run(randomUUID())
        }
        const id=db.prepare("SELECT id FROM identity").get()?.id
        if(!id || expected && id!==expected) failure("LIBRARY_MISMATCH","The library at this location has a different identity. Reconnect the original library.")
        return fn(db,id)
      })
    } finally {db.close()}
  }
  function mount({path:root,libraryId,create}) {
    const config=use(root,libraryId,create,(_,id)=>({libraryRoot:root,libraryId:id}))
    store.set("mount",config)
    return config
  }
  if(!store.setting("mount")) mount({path:path.join(home,"Library"),create:true})
  function run(a) {
    const {libraryRoot,libraryId}=store.setting("mount")
    if(a.libraryId && a.libraryId!==libraryId) failure("LIBRARY_MISMATCH","Refresh the mounted library.")
    return use(libraryRoot,libraryId,false,db=>{
      const media=db.prepare("SELECT bytes FROM media WHERE hash=?")
      const decode = row => join(row.data,hash=>media.get(hash)?.bytes)
      if(a.op==="publish") {
        const hash=requestHash(a)
        const old=lookup(db,a,hash)
        const asset=a.asset
        if(old) return {...old,asset:decode(db.prepare("SELECT data FROM assets WHERE id=? AND revision=?").get(old.id,old.revision))}
        assert(asset && identifier(asset.id) && identifier(asset.name),"Asset ID and name required.")
        const next=db.prepare("SELECT MAX(revision) AS n FROM assets WHERE id=?").get(asset.id).n+1
        if(asset.revision!=null && asset.revision!==next) failure("ASSET_CONFLICT","Publish the next revision after checking library changes.",{next})
        const {usedIn,projectCount,usedBy,...raw}=asset
        const result={...raw,revision:next,libraryId}
        const insert=db.prepare("INSERT OR IGNORE INTO media VALUES(?,?)")
        const body=split(result,(key,bytes)=>insert.run(key,bytes))
        db.prepare("INSERT INTO assets VALUES(?,?,?)").run(asset.id,next,body)
        const summary={id:asset.id,revision:next,committed:true,libraryId}
        receipt(db,a,hash,summary)
        return {...summary,asset:result}
      }
      const index=db.prepare("INSERT INTO manifests VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,savedAt=excluded.savedAt WHERE excluded.savedAt>manifests.savedAt")
      const projects=store.all()
      for(const p of projects) if(p.savedAt) index.run(p.id,p.savedAt,json({id:p.id,name:p.name,usage:p.usage}))
      const manifests=db.prepare("SELECT * FROM manifests").all()
      // Index lightweight references first. Only matching results hydrate their media.
      const all=db.prepare("SELECT data FROM assets ORDER BY revision").all().map(row=>JSON.parse(row.data))
      const byId=new Map(), parents=new Map(), usage=new Map()
      for(const asset of all) {
        if(!byId.has(asset.id)) byId.set(asset.id,new Map())
        byId.get(asset.id).set(asset.revision,asset)
        for(const ref of references(asset)) if(ref.assetId!==asset.id && (!ref.libraryId||ref.libraryId===libraryId)) {
          if(!parents.has(ref.assetId)) parents.set(ref.assetId,new Set())
          parents.get(ref.assetId).add(asset.id)
        }
      }
      for(const row of manifests) {
        const {id,name,usage:refs}=JSON.parse(row.data)
        const seen=new Set()
        function visit(ref) {
          if(ref.libraryId && ref.libraryId!==libraryId || seen.has(json(ref))) return
          seen.add(json(ref))
          const key=ref.assetId
          if(!usage.has(key)) usage.set(key,new Map())
          const list=usage.get(key)
          if(!list.has(id)) list.set(id,{id,name,locations:[],local:projects.some(p=>p.id===id)})
          list.get(id).locations.push({shotId:ref.shotId,revision:ref.revision})
          const revisions=byId.get(key)
          const asset=revisions?.get(ref.revision??revisions.size)
          if(asset) for(const child of references(asset)) visit({...child,shotId:ref.shotId})
        }
        refs.forEach(visit)
      }
      const assets=all.filter(item=>{
        if(a.id && item.id!==a.id || a.revision && item.revision!==a.revision) return false
        if(!a.allRevisions && !a.revision && item.revision!==byId.get(item.id).size) return false
        if(a.collection && item.collection!==a.collection && !item.collections?.includes(a.collection)) return false
        if(a.unused && usage.has(item.id)) return false
        return !a.query || [item.id,item.name,item.type,item.kind,item.description,item.tags,item.collection,item.collections].join(" ").toLowerCase().includes(a.query.toLowerCase())
      }).map(item=>{
        const usedIn=[...(usage.get(item.id)?.values()||[])]
        const selected=a.includeMedia===false||a.source==="mcp"&&!a.includeMedia ? JSON.parse(json(item,(k,v)=>
          typeof v==="string"&&v.startsWith(ref)?undefined:v)) : decode({data:json(item)})
        return {...selected,usedIn,projectCount:usedIn.length,usedBy:[...(parents.get(item.id)||[])]}
      })
      return {assets,indexedProjects:manifests.length,libraryRoot,libraryId}
    })
  }
  return {mount,run}
}

function unpack(data) {
  const entries=unzip(data)
  const info=JSON.parse(entries.get("manifest.json").toString())
  assert(["harbor-project/1","harbor-project/2"].includes(info.format) && info.files && Object.keys(info.files).length===entries.size-1,"Unrecognized package format.")
  for(const [file,hash] of Object.entries(info.files)) {
    assert(file==="project.json" || file==="media/"+hash,"Unrecognized project entry.")
    assert(entries.has(file) && sha(entries.get(file))===hash,"Project checksum failed for "+file)
  }
  const project=validate(join(entries.get("project.json").toString(),hash=>entries.get("media/"+hash)))
  assert(project.id===info.projectId,"Archive identity mismatch.")
  return project
}
export function exportZip(p,revision,dir,task) {
  assert(typeof dir==="string" && path.isAbsolute(dir),"Choose an absolute output folder.")
  const entries=new Map()
  const body=split(p,(hash,bytes)=>entries.set("media/"+hash,bytes))
  entries.set("project.json",Buffer.from(body))
  const files=Object.fromEntries([...entries].map(([name,data])=>[name,sha(data)]))
  const format=directorFormat(p)?"harbor-project/2":"harbor-project/1"
  entries.set("manifest.json",Buffer.from(json({format,projectId:p.id,revision,files})))
  const bytes=zip(entries)
  fs.mkdirSync(dir,{recursive:true})
  const name=p.name.replace(/[^a-zA-Z0-9-_ ]/g,"").slice(0,50).trim()||"Project"
  const target=path.join(dir,name+"-r"+revision+"-"+randomUUID()+".zip")
  const tmp=path.join(task.verify(),"package.zip")
  fs.writeFileSync(tmp,bytes,{flag:"wx",flush:true})
  const written=fs.readFileSync(tmp)
  assert(written.equals(bytes) && json(unpack(written))===json(p),"Archive verification failed.")
  task.verify()
  try {
    fs.renameSync(tmp,target)
  } catch(e) {
    if(e.code!=="EXDEV")throw e
    // Cross-volume publication needs a final atomic rename on the recipient
    // drive. Remove only the exact payload created by this operation.
    const staging=fs.mkdtempSync(path.join(dir,".harbor-zip-"))
    const file=path.join(staging,"payload")
    const owner=fs.lstatSync(staging)
    try {
      fs.writeFileSync(file,written,{flag:"wx",flush:true})
      assert(fs.readFileSync(file).equals(bytes),"The delivered archive could not be verified.")
      task.verify()
      fs.renameSync(file,target)
    } finally {
      const now=fs.lstatSync(staging,{throwIfNoEntry:false})
      if(now?.isDirectory()&&now.dev===owner.dev&&now.ino===owner.ino) {
        if(fs.existsSync(file)) fs.unlinkSync(file)
        if(!fs.readdirSync(staging).length) fs.rmdirSync(staging)
      }
    }
  }
  return {path:target,revision,bytes:bytes.length,projectId:p.id}
}
export function importZip(file) {
  try {
    assert(typeof file==="string" && path.isAbsolute(file) && /\.zip$/i.test(file),"Select a project ZIP.")
    const stat=fs.statSync(file)
    assert(stat.isFile() && stat.size<=512*1024*1024,"Archive exceeds size limit.")
    return unpack(fs.readFileSync(file))
  } catch {
    failure("INVALID_ARCHIVE","Choose an intact Harbor Studio project ZIP. No project data was changed.")
  }
}

// Local media handoff. Staging pins the selected source by digest. Only a
// successful adoption copies bytes into the project's immutable media store.
import fs from "node:fs"
import path from "node:path"
import {randomUUID} from "node:crypto"
import {createCanvas} from "@napi-rs/canvas"
import {sha} from "../archive.mjs"
import {loadRaster,validateRaster} from "../decode.mjs"
import {checkStorage,failure,json} from "../storage.mjs"

const formats={".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",
  ".wav":"audio/wav",".mp3":"audio/mpeg",".flac":"audio/flac"}
const bad=message=>failure("INVALID_INPUT",message)
const source=(mime,bytes)=>"data:"+mime+";base64,"+bytes.toString("base64")
function read(file) {
  if(typeof file!=="string"||!path.isAbsolute(file)||/^[/\\]{2}/.test(file)||
    file.slice(2).includes(":")||!Object.hasOwn(formats,path.extname(file).toLowerCase()))
    bad("Choose an absolute local PNG, JPG, WebP, WAV, MP3 or FLAC path.")
  try{
    const stat=fs.lstatSync(file)
    if(!stat.isFile()||!stat.size||stat.size>32*1024*1024)bad("Select a regular nonempty file up to 32 MiB.")
    const bytes=fs.readFileSync(file)
    if(bytes.length!==stat.size)bad("The source changed during import. Choose it again.")
    return bytes
  }catch(e){
    if(e.code==="INVALID_INPUT")throw e
    failure("SOURCE_UNAVAILABLE","Reconnect the selected source or choose a different file.")
  }
}
async function audio(bytes,mime){
  const {run}=await import("../media.mjs")
  const codec=mime==="audio/mpeg"?"mp3":mime.slice(6)
  const input=["-protocol_whitelist","pipe","-f",codec,"-i","pipe:0"]
  const opts={input:bytes,signal:AbortSignal.timeout(30000)}
  let count=0
  try{
    const info=await run("ffprobe",[...input,"-select_streams","a:0","-show_entries","stream=sample_rate,channels","-of","json"],opts)
    const stream=JSON.parse(info.toString()).streams[0]
    const sampleRate=Number(stream.sample_rate),channels=Number(stream.channels)
    if(!Number.isInteger(sampleRate)||sampleRate<1||!Number.isInteger(channels)||channels<1)throw Error()
    await run("ffmpeg",["-xerror",...input,"-map","0:a:0","-t","301","-ac","1","-ar","48000","-f","s16le","pipe:1"],
      {...opts,onData:chunk=>{count+=chunk.length}})
    if(!count)throw Error()
    if(count>300*96000)bad("Choose up to five minutes of audio.")
    return {seconds:count/96000,sampleRate,channels}
  }catch(e){
    if(e.code==="INVALID_INPUT")throw e
    bad("Could not decode the selected recording. Check the file and installation of FFmpeg and ffprobe.")
  }
}
async function image(bytes,mime){
  if(mime==="image/jpeg"&&bytes.readUInt16BE(0)!==0xffd8||
    mime==="image/webp"&&bytes.toString("ascii",8,12)!=="WEBP")bad("Check the image type.")
  const src=source(mime,bytes)
  validateRaster(src)
  const art=await loadRaster(src)
  const {width,height}=art
  const ctx=createCanvas(width,height).getContext("2d")
  ctx.drawImage(art,0,0)
  const data=ctx.getImageData(0,0,width,height).data
  let alpha=false,visible=false
  for(let i=3;i<data.length&&!(alpha&&visible);i+=4){
    alpha ||= data[i]!==255
    visible ||= data[i]!==0
  }
  if(!visible)bad("Choose artwork containing visible pixels.")
  return {width,height,alpha}
}
export function intake({store,locking,editing,atomic,receipt,replay,compactText}) {
  const db=store.db
  const remove=id=>db.prepare("DELETE FROM director_intake WHERE id=?").run(id)
  const entries=()=>db.prepare("SELECT data FROM director_intake").all().map(r=>JSON.parse(r.data))
  const variants=()=>db.prepare("SELECT data FROM director_variants").all().map(r=>JSON.parse(r.data))
  const variant=id=>{
    const row=typeof id==="string"&&db.prepare("SELECT data FROM director_variants WHERE id=?").get(id)
    if(!row)failure("SHOW_UNAVAILABLE","Select an available show variant.")
    return JSON.parse(row.data)
  }
  async function register(a){
    const name=compactText(a.name,"a show name")
    if(name.length>100||!a.spec?.show)bad("Choose a show and a name of up to 100 characters.")
    checkStorage(a.spec)
    compactText(json(a.spec),"a compact show specification")
    const {compile,review}=await import("./compile.mjs")
    const project=await compile({spec:a.spec,projectId:randomUUID(),brief:name})
    if(review(project).some(issue=>issue.severity==="error"))bad("Check the show settings before registering.")
    const show={id:randomUUID(),name,spec:{...a.spec,revision:1},revision:1}
    return atomic(()=>{
      const old=replay(a)
      if(old)return old
      db.prepare("INSERT INTO director_variants VALUES(?,?)").run(show.id,json(show))
      return receipt(a,{show})
    })
  }
  async function stage(a){
    const file=a.path
    const bytes=read(file)
    const mime=formats[path.extname(file).toLowerCase()]
    const kind=mime.startsWith("image")?"image":"audio"
    const facts=await(kind==="image"?image(bytes,mime):audio(bytes,mime))
    const media={id:randomUUID(),name:path.basename(file),kind,mime,sha256:sha(bytes),bytes:bytes.length,...facts}
    return atomic(()=>{
      const old=replay(a)
      if(old)return old
      db.prepare("INSERT INTO director_intake VALUES(?,?,?)").run(media.id,file,json(media))
      return receipt(a,{media})
    })
  }
  function adopt(a){
    if(typeof a.mediaId!=="string")bad("Select a staged media ID.")
    const row=db.prepare("SELECT file,data FROM director_intake WHERE id=?").get(a.mediaId)
    if(!row)failure("MEDIA_UNAVAILABLE","Select a staged source. Adopted or discarded IDs cannot be reused.")
    if(a.action==="discard")return atomic(()=>{remove(a.mediaId);return receipt(a,{discarded:true})})
    if(!a.projectId||store.setting("active")!==a.projectId)failure("PROJECT_CHANGED","Open the intended project before adopting media.")
    if(locking.has(a.projectId)||editing.get(a.projectId)>Date.now())failure("EDITOR_BUSY","Finish the pending edit before adoption.")
    const m=store.meta(a.projectId)
    store.verify(m,a)
    const p=store.read(m.id,m.work)
    const shot=p.shots.find(s=>s.id===a.shotId)
    if(!shot)failure("OBJECT_NOT_FOUND","Choose a shot in the current project.")
    if(shot.locked)failure("LOCKED","Unlock the target shot first.")
    const media=JSON.parse(row.data)
    const bytes=read(row.file)
    if(sha(bytes)!==media.sha256)failure("SOURCE_CHANGED","The selected file changed. Stage the new contents explicitly.")
    const base={id:a.id,name:media.name,src:source(media.mime,bytes),sourceDigest:media.sha256,origin:"import",manual:true}
    if(media.kind==="audio"){
      const start=a.start??0,bus=a.bus??"sfx",max=Math.ceil(media.seconds*p.fps)
      const duration=a.duration??Math.min(max,shot.duration-start)
      if(!Number.isInteger(start)||start<0||!Number.isInteger(duration)||duration<1||duration>max||
          start+duration>shot.duration||!["music","sfx"].includes(bus))
        failure("INVALID_RANGE","Choose music or SFX within the available shot and source duration.")
      ;(p.audio??=[]).push({...base,bus,start,duration,shotId:shot.id,gain:1,trim:0,speed:1,fadeIn:0,fadeOut:0})
    } else {
      shot.actors.push({...base,kind:"image",x:a.x??960,y:a.y??920,scale:1,rotation:0,view:"front",keys:[],clips:[],attach:[],cels:[]})
    }
    let result
    store.mutate({op:"edit",projectId:m.id,expectedRevision:m.revision,label:"Import "+media.name},p,null,{},next=>{
      remove(media.id)
      result=receipt(a,{projectId:m.id,revision:next.revision,id:a.id,kind:media.kind,committed:true})
    })
    return result
  }
  return {stage,adopt,register,variant,entries,variants}
}

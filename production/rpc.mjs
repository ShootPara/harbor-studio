// MCP v1 registry. Both transports advertise, validate and invoke this table.
import fs from "node:fs"

const str={type:"string",minLength:1}, num={type:"number"}, bool={type:"boolean"}
const frame={type:"integer",minimum:0}, pos={type:"integer",minimum:1}
const one=(...values)=>({type:"string",enum:values})
const obj=(properties={},required=[],additionalProperties=false)=>({type:"object",properties,required,additionalProperties})
const list=items=>({type:"array",items})
const free=obj({},[],true)
const item=obj({id:str},["id"],true)
const items=list(item)
const fields={id:str,name:str,width:pos,height:pos,fps:pos,shots:items,audio:items,mix:free}
const project=obj(fields,Object.keys(fields),true)
const plan=obj({version:{type:"integer",const:1},fps:pos,shots:items,audio:items,mix:free,
  sheet:list(obj({id:str,start:frame,end:pos,direction:{type:"string"},dialogue:{type:"string"},sound:{type:"string"}},["id"],true)),
  sheetDuration:pos,sheetInterval:pos,titles:items,actions:items,notes:items,replace:bool},["version"])
const target={projectId:str,expectedRevision:pos,requestId:str}
const object={shotId:str,actorId:str}
const shape=one("A","B","C","D","E","F","X")
const channel=one("blink","brow","nod")
const poseFields={x:num,y:num,scale:num,rotation:num,z:num,opacity:num,arm:num,rearArm:num,head:num,leg:num,
  expression:str,view:one("front","right","left","profile","leftProfile","back"),flip:bool,hidden:bool,mouth:shape,blink:bool,brow:num,point:bool,wave:bool}
const pose=obj(poseFields)
const key=obj({frame,...poseFields,curve:str,ease:str,locked:bool,manual:bool,rigFrame:frame,offsetX:num,offsetY:num,tilt:num,bob:num},["frame"],true)
const event={id:str,start:frame,end:pos,manual:bool,locked:bool,disabled:bool}
const props={projectId:str,includeMedia:bool}
const tools=[]
const routes=new Map()
function tool(name,description,op,properties={},required=[],readOnly=false) {
  name="studio_"+name
  const outputSchema=obj({ok:bool,revision:frame,code:str,message:str,committed:bool,retryable:bool},["ok"],true)
  tools.push({name,description,inputSchema:obj({...properties,sessionId:str},required),outputSchema,
    annotations:{readOnlyHint:readOnly,destructiveHint:!readOnly,idempotentHint:readOnly,openWorldHint:false}})
  routes.set(name,op)
}
function edit(command,description,properties,required=Object.keys(properties)) {
  tool(command,description+" Uses zero-based frames with exclusive ends. Pass dryRun to preview without committing.",
    "change",{...target,...properties,remove:bool,dryRun:bool,label:str},[...Object.keys(target),...required])
}
tool("guide","Read the v1 connection guide, command examples and project model.","guide",{},[],true)
tool("status","Identify this live project, revision, selection, mounted library and render jobs.","status",{},[],true)
tool("projects","List all local project IDs and saved and working revisions.","list",{},[],true)
tool("open","Switch the live editor to a project and recover its last working revision.","open",{projectId:str},["projectId"])
tool("create","Create and activate a complete v1 project with a new stable ID.","create",{requestId:str,project},["project","requestId"])
tool("inspect","Read working state, optionally restricted to a shot, actor or cue. Data URLs are omitted unless includeMedia is true.",
  "get",{...props,...object,cueId:str},[],true)
tool("select","Select a shot, actor or frame in the editor.","select",{projectId:str,...object,frame},["projectId","shotId"])
for(const op of ["save","undo","redo"]) tool(op,{
  save:"Mark the working revision as saved.",undo:"Undo one committed edit.",redo:"Redo the last undone edit."}[op],op,target,Object.keys(target))
tool("checkpoint","Name the current working state for later recovery.","checkpoint",{...target,name:str},[...Object.keys(target),"name"])
tool("checkpoints","List recoverable checkpoints and the last explicit save.","checkpoints",{projectId:str},[],true)
tool("preview","Read a checkpoint without changing the editor.","preview",{...props,checkpointId:str},["checkpointId"],true)
tool("restore","Restore a checkpoint as one undoable edit.","restore",{...target,checkpointId:str},[...Object.keys(target),"checkpointId"])
tool("plan","Validate or apply a sparse v1 episode plan in a single transaction. Entries merge by ID. replace resets supplied collections.",
  "applyPlan",{...target,plan,dryRun:bool,label:str},[...Object.keys(target),"plan"])
edit("pose","Set or merge a shot-local actor pose key. Coordinates in project pixels and clockwise degrees.",
  {...object,frame,pose:obj({...poseFields,locked:bool})})
edit("camera","Set a shot-local camera key relative to stage center or send locked alone to toggle the camera lock.",{shotId:str,frame,camera:obj({x:num,y:num,zoom:num,locked:bool})})
edit("continue","Insert a new shot after the selected shot using the camera and actor poses at frame.",{shotId:str,frame,id:str,name:str,duration:pos})
edit("actor","Edit actor defaults or unlock the actor with settings.locked false.",{...object,settings:obj({...poseFields,name:str,locked:bool,voiceId:str,model:str})})
edit("expression","Set the facial expression at a shot-local frame.",{...object,frame,expression:one("neutral","happy","sad","angry","surprised","blink")})
edit("attach","Key a parent attachment. Omit parentId to detach.",{...object,frame,parentId:str,x:num,y:num,part:one("hand","root")},[...Object.keys(object),"frame"])
edit("clip","Place or edit an actor action. Supply a stable clip ID, name, start and end for a new instance. Keys are clip-local.",
  {...object,clip:obj({id:str,name:str,start:frame,end:pos,repeat:{anyOf:[pos,bool]},bridge:frame,keys:list(key),assetId:str,assetRevision:pos,libraryId:str},["id"],true)})
edit("cel","Set a drawing exposure with an embedded image and optional editable layers.",
  {...object,cel:obj({id:str,start:frame,end:pos,src:str,target:one("actor","face","mouth","eyes"),layers:list(free)},["id"],true)})
edit("place","Place a pinned actor, set, drawing, pose or action. Use a fresh id. For actions also supply actorId, start and end. For poses use actorId and frame.",
  {shotId:str,actorId:str,id:str,assetId:str,assetRevision:pos,libraryId:str,pose,frame,start:frame,end:pos},["shotId","id","assetId","assetRevision","libraryId"])
const gain={type:"number",minimum:0}
edit("take","Import an embedded replacement src, select a retained takeId, or edit timing and levels on an existing cue. Trim and fades are seconds. To approve the current OpenAI dialogue draft for final export without locking or deleting takes, pass approveForFinal true separately from other edits.",
  {cueId:str,src:str,takeId:str,placeholder:bool,approveForFinal:{type:"boolean",const:true},settings:obj({name:str,start:frame,duration:pos,trim:gain,speed:num,gain,muted:bool,fadeIn:gain,fadeOut:gain,actorId:str,shotId:str,bus:one("dialogue","sfx","music")})},["cueId"])
edit("mix","Change gain or mute for an actor ID or the dialogue, music or sfx bus.",{channel:str,settings:obj({gain,muted:bool})})
edit("lipsync","Analyze a project cue and regenerate its inferred mouth keys. Retains manual overrides.",{cueId:str})
edit("mouth","Add, revise or remove a cue-local manual mouth drawing hold.",{cueId:str,event:obj({...event,shape},["id"])})
edit("acting","Regenerate only selected channels. Omit channels for all, or pass [] to clear unlocked generated acting. Keeps locked and manual events.",
  {cueId:str,options:obj({channels:list(channel),frequency:num,amount:num,seed:frame,blinkFrames:pos,start:frame,end:pos})},["cueId"])
edit("gesture","Add, move, lock, disable or remove a cue-local blink, brow or nod. Manual defaults to true.",
  {cueId:str,event:obj({...event,type:channel,amount:num},["id"])})
tool("library","Search catalogued assets by text, revision, collection or usage. Returns latest revisions by default.",
  "library",{query:str,collection:str,unused:bool,allRevisions:bool,id:str,revision:pos,libraryId:str,includeMedia:bool},[],true)
tool("mount","Reconnect an existing catalogue by its stable library ID at an absolute local path.","mount",{path:str,libraryId:str},["path","libraryId"])
tool("scratch","Choose an existing parent for studio-owned temporary files. Pass an empty path to restore local scratch. Finish active jobs first.","scratch",{path:{type:"string"}},["path"])
tool("capture","Save a library revision from the working editor. Use shotId for sets, shotId and actorId for performances. Template capture excludes episode audio.",
  "capture",{...target,libraryId:str,id:str,name:str,revision:pos,type:one("character","set","action","pose","expression","cel","template"),
    ...object,mode:one("setup","sequence"),frame,celId:str,start:frame,end:pos,tags:list(str),collections:list(str)},[...Object.keys(target),"libraryId","id","name","revision","type"])
tool("from_template","Create a fresh episode from a pinned library template.",
  "fromTemplate",{requestId:str,id:str,name:str,libraryId:str,assetId:str,assetRevision:pos},["requestId","id","name","libraryId","assetId","assetRevision"])
tool("publish","Publish the next immutable revision of an actor or action with tags and collections.","publish",
  {requestId:str,libraryId:str,asset:obj({id:str,name:str,revision:pos,type:str,actor:free,clip:free,tags:list(str),collections:list(str)},["id","name","revision"],true)},
  ["requestId","libraryId","asset"])
tool("preflight","Inspect errors and warnings before final delivery.","preflight",{projectId:str},[],true)
tool("render","Queue a pinned review, final, VEGAS handoff or PNG frame. Poll studio_status until completed.",
  "render",{...target,preset:one("review","final","vegas","frame"),shotId:str,frame,start:frame,end:pos,outputDir:str},[...Object.keys(target),"preset"])
tool("cancel","Request cancellation of a queued or running render.","cancel",{jobId:str},["jobId"])
tool("zip","Verify and export the saved project to a fresh ZIP. Supply an absolute output folder or use the default.",
  "zip",{projectId:str,expectedRevision:pos,outputDir:str},["projectId","expectedRevision"])
tool("unzip","Restore a project ZIP. Set asNew to fork into a new project ID.","unzip",{requestId:str,path:str,asNew:bool},["requestId","path"])

const titleStyle=obj({x:num,y:num,size:num,color:str,start:frame,end:pos})
const showSpec=obj({
  show:one("spring","harbor"),name:str,revision:pos,duration:num,title:{type:"string"},titleStyle,
  music:bool,effects:bool,dialogue:bool,voices:bool,signal:bool,lighthouse:bool,pierAction:one("point","wave","nod","idle"),
  guests:pos,hosts:frame,roles:list(str),enterOrder:list(str),sitOrder:list(str),destination:one("lookout","spring"),
  path:one("bank","ridge"),pause:str,closeup:str,phase:num,spacing:num,zoom:num,seats:free,steam:bool
})
const revisionSpec=obj({role:str,delay:frame,size:one("large","normal"),title:{type:"string"},titleStyle})
tool("director","Director v1. Read catalogue then stage one original brief and resolved spec, or change a project at expectedRevision. Use get to inspect. Preview a review movie, inspect actual motion and sound, commit and deliver with the candidate digest. Poll get until delivered. Every write requires its own requestId.","director",{
 name:str,path:str,mediaId:str,variantId:str,id:str,bus:one("music","sfx"),x:num,y:num,duration:pos,
 action:one("import","adopt","discard","register","catalogue","list","get","stage","preview","commit","deliver","pause","resume","cancel"),runId:str,digest:str,
 requestId:str,projectId:str,expectedRevision:pos,brief:str,mode:one("finish","storyboard","collaborate"),spec:showSpec,change:revisionSpec,
 dryRun:bool,preset:one("review","frame"),frame,start:frame,end:pos,shotId:str,outputDir:str,review:obj({picture:bool,sound:bool,notes:str},["picture","sound","notes"])
},["action"])
tool("launch","Start the installed Harbor Studio desktop if offline. Returns session status. Does not change the active project.","launch",{})
function check(schema,x,field="arguments") {
  function bad(reason) {throw Error(field+" "+reason)}
  if(schema.anyOf){
    for(const option of schema.anyOf)try{check(option,x,field);return}catch{}
    bad("has an unsupported value")
  }
  if(schema.type==="array") {
    if(!Array.isArray(x)) bad("must be an array")
    x.forEach((v,i)=>check(schema.items,v,field+"["+i+"]"))
  } else if(schema.type==="object") {
    if(!x || typeof x!=="object" || Array.isArray(x)) bad("must be an object")
    for(const k of schema.required) if(!Object.hasOwn(x,k)) bad("requires "+k)
    for(const [k,v] of Object.entries(x)) {
      if(Object.hasOwn(schema.properties,k)) check(schema.properties[k],v,field+"."+k)
      else if(!schema.additionalProperties) bad("does not accept "+k)
    }
  } else if(schema.type==="integer"?!Number.isSafeInteger(x):typeof x!==schema.type) bad("must be "+schema.type)
  if(schema.minimum!=null && x<schema.minimum) bad("is below the minimum")
  if(schema.minLength && !x.trim()) bad("must not be blank")
  if(schema.const!=null && x!==schema.const || schema.enum && !schema.enum.includes(x)) bad("has an unsupported value")
}
const guide=()=>["HOST.md","CONTRACT.md","DIRECTOR.md"].map(file=>fs.readFileSync(new URL("./"+file,import.meta.url),"utf8")).join("\n")
function compact(data,includeMedia) {
  if(includeMedia) return data
  return JSON.parse(JSON.stringify(data,(k,v)=>typeof v==="string" && /^data:[^,]*;base64,/i.test(v)?undefined:v))
}
function error(code,message) {return {ok:false,committed:false,retryable:false,code,message}}
async function invoke({name,arguments:a={}},call) {
  const tool=tools.find(t=>t.name===name)
  if(!tool) return error("UNKNOWN_TOOL","Use tools/list to discover supported operations.")
  try {check(tool.inputSchema,a)} catch(e) {return error("INVALID_INPUT",e.message)}
  const op=routes.get(name)
  if(op==="guide") return {ok:true,guide:guide()}
  const data=await call({...a,op,source:"mcp",...(op==="change"?{command:name.slice(7)}:{})})
  if(!data.ok) return data
  if(data.project && op==="get") {
    const p=data.project
    if(a.shotId) p.shots=p.shots.filter(s=>s.id===a.shotId)
    if(a.actorId) {
      for(const s of p.shots) s.actors=s.actors.filter(actor=>actor.id===a.actorId)
      p.shots=p.shots.filter(s=>s.actors.length)
    }
    if(a.cueId) p.audio=p.audio.filter(c=>c.id===a.cueId)
    else if(a.actorId) p.audio=p.audio.filter(c=>c.actorId===a.actorId)
    if(!p.shots.length || a.cueId && !p.audio.length) return error("OBJECT_NOT_FOUND","Inspect the project without filters to find stable IDs.")
  } else if(data.project && op!=="director" && op!=="preview" && !a.dryRun) {
    data.name=data.project.name
    delete data.project
  }
  if(op==="change") data.target={shotId:a.shotId,actorId:a.actorId,cueId:a.cueId,frame:a.frame,id:a.id||a.event?.id||a.clip?.id||a.cel?.id}
  return compact(data,a.includeMedia)
}
export async function rpc(msg,call) {
  const result=value=>({jsonrpc:"2.0",id:msg?.id??null,result:value})
  const fail=(code,message)=>({jsonrpc:"2.0",id:msg?.id??null,error:{code,message}})
  if(msg?.jsonrpc!=="2.0" || typeof msg.method!=="string") return fail(-32600,"Invalid request")
  if(msg.id==null) return null
  switch(msg.method) {
    case "initialize": {
      const requested=msg.params?.protocolVersion
      const versions=["2025-11-25","2025-06-18","2025-03-26","2024-11-05"]
      return result({protocolVersion:versions.includes(requested)?requested:versions[0],
        capabilities:{tools:{},resources:{}},serverInfo:{name:"harbor-studio",version:"1.2.0"},
        instructions:"Start with studio_status and studio_inspect. Use a fresh requestId per edit and reuse it only for an identical retry."})
    }
    case "ping":return result({})
    case "tools/list":return result({tools})
    case "resources/list":return result({resources:[{uri:"harbor://guide",name:"Harbor Studio v1",mimeType:"text/markdown"}]})
    case "resources/templates/list":return result({resourceTemplates:[]})
    case "resources/read":
      if(msg.params?.uri!=="harbor://guide") return fail(-32002,"Unknown resource")
      return result({contents:[{uri:"harbor://guide",mimeType:"text/markdown",text:guide()}]})
    case "tools/call": {
      let data
      try {data=await invoke(msg.params||{},call)}
      catch {data=error("CONNECTION_LOST","Reconnect, inspect the revision and retry with the identical request ID.")}
      return result({content:[{type:"text",text:JSON.stringify(data)}],structuredContent:data,isError:!data.ok})
    }
    default:return fail(-32601,"Method not found")
  }
}

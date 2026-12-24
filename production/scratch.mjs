// A user chooses a parent. Only jobs recorded in the local SQLite journal
// AND carrying matching root and task markers belong to this installation.
import fs from "node:fs"
import path from "node:path"
import {randomUUID} from "node:crypto"
import {failure} from "./storage.mjs"

const owner=".harbor-owner"
const rootName="HarborStudio-Scratch"
const missing=() => failure("SCRATCH_OFFLINE","Reconnect the selected temporary drive or choose another scratch folder.")
const mismatch=() => failure("SCRATCH_MISMATCH","The scratch identity changed or this folder is not owned by the studio. Reconnect the original drive or choose a new folder.")
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
function folder(dir) {
  const item=stat(dir)
  if(!item) missing()
  if(!item.isDirectory()||item.isSymbolicLink()) mismatch()
}
function marker(dir,token) {
  const file=path.join(dir,owner)
  const item=stat(file)
  if(!item?.isFile()||item.isSymbolicLink()||item.size!==36) mismatch()
  const actual=fs.readFileSync(file,"utf8")
  if(token!==undefined&&token!==actual) mismatch()
  return actual
}
function identify(dir,token) {
  fs.writeFileSync(path.join(dir,owner),token,{flag:"wx",flush:true})
}
function location(dir) {
  if(typeof dir!=="string"||!path.isAbsolute(dir)||process.platform==="win32"&&!/^[a-z]:[\\/]/i.test(dir))
    failure("INVALID_INPUT","Choose an existing local or removable folder by its absolute path.")
  const normal=path.resolve(dir)
  folder(normal)
  const canonical=fs.realpathSync.native(normal)
  if(path.relative(normal,canonical)) mismatch()
  return canonical
}
function paths(base) {
  const root=path.join(base,rootName)
  return {root,work:path.join(root,"jobs")}
}
function check(base,token) {
  const {root,work}=paths(location(base))
  folder(root)
  marker(root,token)
  folder(work)
  return work
}
const jobKey=/^[a-f0-9-]{36}$/
const mediaName=/^media-[a-zA-Z0-9]{6}$/
const mediaFile=/^(?:clip-\d+\.pcm|frame\.png|movie\.mp4|mix\.wav)$/
const handoffFile=/^(?:(?:music|sfx|dialogue|mix)\.wav|(?:picture|shot-\d+)\.mp4|manifest\.json|README\.txt)$/
// Remove known outputs only, never a user-selected directory or a recursive
// wildcard. Unexpected files and junctions stay untouched, even inside a job.
function clearFiles(dir,level,verify) {
  folder(dir)
  for(const item of fs.readdirSync(dir,{withFileTypes:true})) {
    const full=path.join(dir,item.name)
    if(item.isSymbolicLink())continue
    if(item.isDirectory()) {
      if((level===0&&mediaName.test(item.name))||(level===1&&item.name==="handoff")) {
        clearFiles(full,level+1,verify)
        if(!fs.readdirSync(full).length) {verify();fs.rmdirSync(full)}
      }
    } else if(item.isFile()&&[ /^package\.zip$/, mediaFile, handoffFile ][level].test(item.name)) {
      verify()
      fs.unlinkSync(full)
    }
  }
}
export function openScratch(store,home) {
  const state=store.setting("scratch")||{roots:[],pending:[],selected:null}
  const persist=()=>store.set("scratch",state)
  const current=()=>state.roots.find(r=>r.token===state.selected)
  const base=()=>current()?.path||home
  function verifyRoot() {
    if(!current())missing()
    return check(base(),state.selected)
  }
  function verify(job) {
    if(!jobKey.test(job.id)||!jobKey.test(job.key)||job.root!==state.selected) mismatch()
    const work=verifyRoot()
    const dir=path.join(work,job.id)
    folder(dir)
    marker(dir,job.key)
    return dir
  }
  function clean(job) {
    try {
      const dir=verify(job)
      clearFiles(dir,0,()=>verify(job))
      verify(job)
      if(fs.readdirSync(dir).some(name=>name!==owner))return false
      fs.unlinkSync(path.join(dir,owner))
      fs.rmdirSync(dir)
      state.pending=state.pending.filter(row=>row.id!==job.id)
      persist()
      return true
    } catch {return false}
  }
  function recover() {
    for(const row of state.pending) if(row.root===state.selected) clean(row)
  }
  function status() {
    let scratchAvailable=true
    try {verifyRoot()} catch {scratchAvailable=false}
    const scratchPath=path.relative(home,base())?base():""
    return {scratchPath,scratchDir:paths(base()).work,scratchAvailable,scratchPending:state.pending.length}
  }
  function select(requested) {
    const parent=location(requested===""?home:requested)
    const {root,work}=paths(parent)
    const known=state.roots.find(r=>!path.relative(r.path,parent))
    let token
    if(stat(root)) {
      folder(root)
      token=marker(root,known?.token)
      if(!state.roots.some(r=>r.token===token)) mismatch()
      check(parent,token)
    } else {
      if(known) mismatch()
      token=randomUUID()
      fs.mkdirSync(root)
      identify(root,token)
      fs.mkdirSync(work)
    }
    const roots=state.roots.filter(r=>r.token!==token)
    roots.push({path:parent,token})
    store.set("scratch",{...state,roots,selected:token})
    state.roots=roots
    state.selected=token
    recover()
    return {...status(),path:status().scratchPath}
  }
  function begin(id=randomUUID()) {
    if(!jobKey.test(id)) mismatch()
    const work=verifyRoot()
    const job={id,root:state.selected,key:randomUUID()}
    const dir=path.join(work,id)
    fs.mkdirSync(dir)
    identify(dir,job.key)
    state.pending.push(job)
    persist()
    return {dir,verify:()=>verify(job),close:()=>clean(job)}
  }
  // A missing drive is a recoverable condition. Keep ordinary editing and
  // selection available even if the host starts with the drive disconnected.
  if(state.selected) recover()
  else {try {select("")}catch {}}
  return {status,select,verifyRoot,begin,recover}
}

// MCP stdio bridge. Never opens the database or starts a second editor.
import { readFile } from "node:fs/promises"
import { createInterface } from "node:readline"
import path from "node:path"
import os from "node:os"
import {spawn} from "node:child_process"
import {setTimeout as delay} from "node:timers/promises"
import {existsSync} from "node:fs"
import { once } from "node:events"
import { rpc } from "./rpc.mjs"

const home=process.env.HARBOR_HOME||path.join(process.env.LOCALAPPDATA||os.homedir(),"HarborStudio")
async function call(args) {
  if(args.op==="launch") {
    const packaged=path.join(import.meta.dirname,"..","HarborStudio.exe")
    const executable=existsSync(packaged)?packaged:path.join(process.env.LOCALAPPDATA||os.homedir(),"Harbor Studio","HarborStudio.exe")
    for(let i=0;i<70;i++){
      try{
        const s=await call({op:"status",source:"mcp",sessionId:args.sessionId})
        if(s.ok||s.code!=="EDITOR_OFFLINE")return s
      }catch{}
      if(i===3){
        if(!existsSync(executable))return {ok:false,code:"NOT_INSTALLED",message:"Install Harbor Studio first."}
        const child=spawn(executable,[],{detached:true,stdio:"ignore",windowsHide:false})
        child.on("error",()=>{})
        child.unref()
      }
      await delay(220)
    }
    return {ok:false,code:"EDITOR_OFFLINE",message:"Check the desktop startup and retry status."}
  }
  let session
  try {session=JSON.parse(await readFile(path.join(home,"session.json"),"utf8"))}
  catch {
    return {ok:false,code:"EDITOR_OFFLINE",committed:false,retryable:true,message:"Launch Harbor Studio, then retry studio_status."}
  }
  const {port,token}=session
  if(!Number.isSafeInteger(port)||port<1||port>65535) throw Error("Invalid session")
  const response=await fetch("http://127.0.0.1:"+port+"/api",{
    method:"POST",redirect:"error",signal:args.op==="status"?AbortSignal.timeout(1800):undefined,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify(args)})
  return response.json()
}
const lines=createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false})
for await(const line of lines) {
  let response
  try {response=await rpc(JSON.parse(line),call)}
  catch {response={jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON request"}}}
  if(response && !process.stdout.write(JSON.stringify(response)+"\n")) await once(process.stdout,"drain")
}

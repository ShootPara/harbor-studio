// MCP stdio bridge. Never opens the database or starts a second editor.
import { readFile } from "node:fs/promises"
import { createInterface } from "node:readline"
import path from "node:path"
import os from "node:os"
import { once } from "node:events"
import { rpc } from "./rpc.mjs"

const home=process.env.HARBOR_HOME||path.join(process.env.LOCALAPPDATA||os.homedir(),"HarborStudio")
async function call(args) {
  let session
  try {session=JSON.parse(await readFile(path.join(home,"session.json"),"utf8"))}
  catch {
    return {ok:false,code:"EDITOR_OFFLINE",committed:false,retryable:true,message:"Launch Harbor Studio, then retry studio_status."}
  }
  const {port,token}=session
  if(!Number.isSafeInteger(port)||port<1||port>65535) throw Error("Invalid session")
  const response=await fetch("http://127.0.0.1:"+port+"/api",{
    method:"POST",redirect:"error",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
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

// Run with the release Node executable. No session, network, or user projects.
import { pathToFileURL } from 'node:url'
import { resolve,join } from 'node:path'
import { mkdtemp,rm,readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const rt=resolve(process.env.HARBOR_TEST_RUNTIME||import.meta.dirname)
const {pilot}=await import(pathToFileURL(join(rt,'sample.mjs')))
const {render}=await import(pathToFileURL(join(rt,'media.mjs')))
const work=await mkdtemp(join(tmpdir(),'Harbor-Long-'))
try{
  const sample=await pilot()
  const p={...sample,shots:[],audio:[],sheet:[],sheetDuration:2880}
  for(let i=0;i<12;i++){
    const key=id=>id?i+'-'+id:id
    for(const s of sample.shots)p.shots.push({...s,id:key(s.id),actors:s.actors.map(a=>({...a,id:key(a.id)}))})
    for(const c of sample.audio)p.audio.push({...c,id:key(c.id),actorId:key(c.actorId),shotId:key(c.shotId),start:c.start+(c.shotId?0:i*240)})
  }
  const rss=()=>Math.round(process.memoryUsage.rss()/1048576)
  const readings=[],start=Date.now()
  let peak=0
  const scratchDir=join(work,'Scratch')
  const r=await render(p,{preset:'final',outputDir:work,scratchDir},progress=>{
    peak=Math.max(peak,rss())
    if(progress>=.22+readings.length*.06&&readings.length<12)readings.push(rss())
  })
  assert.equal(r.verification.frames,2880)
  assert.equal(r.verified,true)
  assert.equal(readings.length,12)
  assert.deepEqual(await readdir(scratchDir),[])
  console.log(JSON.stringify({seconds:(Date.now()-start)/1000,shots:p.shots.length,peakHostMiB:peak,hostMiB:readings,...r.verification}))
}finally{await rm(work,{recursive:true,force:true,maxRetries:5})}


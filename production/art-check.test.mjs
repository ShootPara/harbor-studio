import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
const runtime=process.env.HARBOR_TEST_RUNTIME||import.meta.dirname
const load=name=>import(pathToFileURL(path.join(runtime,name+'.mjs')))
const {loadRaster,validateRaster}=await load('decode')
const {generate}=await load('providers')
const {checkEpisode,render}=await load('media')
const {openStore,requestHash,validate}=await load('storage')
const fixture=new URL('./fixtures/otter.png',import.meta.url)
test('metadata-bearing original survives provider, store, reopen and rendered film',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'HarborPixels-'))
 const prior=process.env
 process.env={...prior,HARBOR_HOME:home,OPENAI_API_KEY:'offline'}
 let store
 t.after(()=>{process.env=prior;if(store?.db.isOpen)store.db.close();fs.rmSync(home,{force:true,recursive:true,maxRetries:4})})
 const bytes=fs.readFileSync(fixture)
 let calls=0,code
 t.mock.method(globalThis,'fetch',async()=>{
   calls++
   return code?Response.json({error:{code}},{status:429}):Response.json({data:[{b64_json:bytes.toString('base64')}],usage:{total_tokens:98}})
 })
 const args={provider:'openai',kind:'art',consent:true,model:'gpt-image-test',text:'test'}
 const art=await generate(args)
 assert.equal(art.width,1024)
 assert.equal(art.hasAlpha,true)
 assert(fs.readFileSync(art.originalPath).equals(bytes))
 assert.equal(art.src,'data:image/png;base64,'+bytes.toString('base64'))
 assert.throws(()=>validateRaster('data:image/png;base64,iVBORw0KGgo='))
 assert.throws(()=>validateRaster('data:image/jpeg;base64,'+Buffer.concat([Buffer.from('ffd8','hex'),Buffer.alloc(28)]).toString('base64')))
 const {createCanvas}=await import('@napi-rs/canvas')
 validateRaster('data:image/jpeg;base64,'+createCanvas(16,16).toBuffer('image/jpeg').toString('base64'))
 const actor={id:'otter',name:'Otter',kind:'image',src:art.src,x:960,y:900,view:'front',keys:[]}
 const project=validate({id:'first',name:'Import',fps:24,width:640,height:360,shots:[{id:'pier',name:'Pier',duration:12,background:'pier',actors:[actor]}],audio:[],mix:{}})
 store=openStore(home)
 const create={op:'create',project,requestId:'source',projectId:project.id,expectedRevision:0}
 store.mutate(create,project,requestHash(create))
 store.db.close()
 store=openStore(home)
 const p=store.read('first')
 assert.equal(p.shots[0].actors[0].src,art.src)
 assert.equal((await loadRaster(art.src)).height,1024)
 assert.deepEqual(await checkEpisode(p),[])
 const result=await render(p,{preset:'final',outputDir:path.join(home,'deliver'),scratchDir:path.join(home,'scratch')})
 assert.equal(result.verification.frames,12)
 code='insufficient_quota'
 await assert.rejects(generate(args),/quota or spending/)
 code='rate_limit_exceeded'
 await assert.rejects(generate(args),/Temporary rate/)
 assert.equal(calls,3)
})

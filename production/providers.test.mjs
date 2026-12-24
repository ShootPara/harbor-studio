// No network access. Provider responses and transport are local test doubles.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {createCanvas} from '@napi-rs/canvas'
import {generate} from './providers.mjs'
import {pilot} from './sample.mjs'

async function isolated(t){
  const original=process.env
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'harbor-adapter-'))
  process.env={HARBOR_HOME:folder,PATH:original.PATH,SystemRoot:original.SystemRoot}
  t.after(async()=>{process.env=original;await fs.rm(folder,{force:true,recursive:true})})
  return folder
}

test('provider consent, file fallback, PNG integrity, transparent pixels and safe failures',async t=>{
  const root=await isolated(t)
  const prompt={kind:'art',provider:'openai',model:'gpt-image-test',text:'fixture',consent:true}
  const canvas=createCanvas(1024,1024)
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#4477dd'
  ctx.fillRect(100,200,300,500)
  const original=canvas.toBuffer('image/png')
  let payload=original,status=200
  const fake='sk-'+'placeholder'.repeat(4)
  const file=path.join(root,'test-only.txt')
  await fs.writeFile(file,'VALUE='+fake)
  const posted=[]
  t.mock.method(globalThis,'fetch',async(url,{headers,body,redirect})=>{
    posted.push({url,body,redirect,usedFile:headers.Authorization==='Bearer '+fake})
    return Response.json(status===200 ? {data:[{b64_json:payload.toString('base64')}]} : {detail:fake},{status})
  })
  await assert.rejects(generate({...prompt,consent:false}),/Approve/)
  await assert.rejects(generate({...prompt,openaiFile:file}),/OPENAI_API_KEY/)
  assert.equal(posted.length,0)
  await fs.writeFile(path.join(root,'provider-files.json'),JSON.stringify({openaiFile:file}))
  const result=await generate(prompt)
  assert.equal(result.hasAlpha,true)
  assert.equal(result.width,1024)
  assert.equal(result.height,1024)
  assert.ok(posted[0].usedFile)
  assert.equal(posted[0].redirect,'error')
  process.env.OPENAI_API_KEY='override-fixture'
  await generate({...prompt,src:result.src})
  assert.equal(posted[1].usedFile,false)
  assert.equal(posted[1].url,'https://api.openai.com/v1/images/edits')
  assert.equal(posted[1].body.get('image[]').size,original.length)
  payload=original.subarray(0,100)
  await assert.rejects(generate(prompt),/100 bytes, signature present, dimensions 1024 x 1024, IEND missing/)
  payload=Buffer.from(original)
  payload[0]=0
  await assert.rejects(generate(prompt),/signature missing/)
  payload=Buffer.from(original)
  payload.writeUInt32BE(99999,16)
  await assert.rejects(generate(prompt),/4096/)
  payload=Buffer.from(original)
  payload[31]^=1
  await assert.rejects(generate(prompt),/checksum mismatch/)
  status=401
  await assert.rejects(generate(prompt),e=>e.message.includes('401')&&!e.message.includes(fake))
  assert.equal(posted.length,7)
})

test('conversion submits only the selected performed segment and validates capabilities',async t=>{
  await isolated(t)
  process.env.ELEVENLABS_API_KEY='fixture'
  const cue=(await pilot()).audio[0]
  const body={kind:'convert',provider:'elevenlabs',voiceId:'test-voice',model:'test-model',
    src:cue.src,duration:24,trim:.25,speed:1,fps:24,consent:true}
  const uploads=[]
  t.mock.method(globalThis,'fetch',async(url,req)=>{
    if(url.endsWith('/models'))return Response.json([{model_id:body.model,can_do_voice_conversion:true}])
    if(url.endsWith('/voices/test-voice'))return Response.json({voice_id:body.voiceId,name:'Sample'})
    uploads.push(req.body)
    return new Response('unavailable',{status:403})
  })
  await assert.rejects(generate({...body,model:'unknown'}),/model is unavailable/)
  await assert.rejects(generate({...body,trim:10}),/ends too early/)
  assert.equal(uploads.length,0)
  await assert.rejects(generate(body),/403/)
  assert.equal(uploads.length,1)
  const file=uploads[0].get('audio')
  assert.equal(file.type,'audio/wav')
  assert.equal(file.size,44+48000*2)
  assert.equal(uploads[0].get('model_id'),body.model)
})

test('Realtime accepts only a completed response and retains supplied PCM',async t=>{
  await isolated(t)
  process.env.OPENAI_API_KEY='fixture'
  const original=globalThis.WebSocket
  t.after(()=>globalThis.WebSocket=original)
  const pcm=(await fs.readFile(new URL('sample/line.wav',import.meta.url))).subarray(-24000)
  const sent=[]
  let status='incomplete'
  globalThis.WebSocket=class {
    constructor(){queueMicrotask(()=>this.event({type:'session.created'}))}
    event(data){this.onmessage({data:JSON.stringify(data)})}
    close(){}
    send(text){
      sent.push(JSON.parse(text))
      this.event({type:'response.output_audio.delta',delta:pcm.toString('base64')})
      this.event({type:'response.done',response:{status}})
    }
  }
  const body={consent:true,kind:'tts',provider:'openai',voiceId:'fixture',model:'gpt-realtime-2.1',text:'fixture'}
  await assert.rejects(generate({...body,model:'gpt-realtime-2.1-mini'}),/GPT-Realtime-2.1/)
  assert.equal(sent.length,0)
  await assert.rejects(generate(body),/did not complete/)
  status='completed'
  const result=await generate(body)
  assert.equal(result.placeholder,true)
  assert.ok(Buffer.from(result.src.split(',')[1],'base64').subarray(44).equals(pcm))
  assert.equal(sent.length,2)
  assert.equal(sent[0].response.input[0].content[0].text,body.text)
})

test('restricted casting reads a named key locally and never retries a paid action',async t=>{
  const root=await isolated(t)
  const file=path.join(root,'vars')
  const fake='fixture'.repeat(6)
  await fs.writeFile(file,'OPENAI_API_KEY=unrelated\nELEVENLABS_API_KEY="'+fake+'"\n')
  await fs.writeFile(path.join(root,'provider-files.json'),JSON.stringify({elevenlabsFile:file}))
  const sample=await fs.readFile(new URL('sample/line.wav',import.meta.url))
  let uploads=0,mode='missing_permissions'
  t.mock.method(globalThis,'fetch',async(url,req)=>{
    assert.equal(req.headers['xi-api-key'],fake)
    if (req.method==='POST') {
      uploads++
      if(mode==='ok')return new Response(sample,{headers:{'character-cost':'12'}})
    }
    return Response.json({detail:{status:req.method==='POST'?mode:'missing_permissions',message:fake}},{status:401})
  })
  const base={provider:'elevenlabs',voiceId:'fixture',model:'fixture-model',consent:true,text:'There it is!'}
  const options=await generate({...base,kind:'voices'})
  assert.ok(options.restrictedModels&&options.restrictedVoices)
  assert.equal(uploads,0)
  await assert.rejects(generate({...base,kind:'tts'}),e=>/Text to Speech/.test(e.message)&&!e.message.includes(fake))
  const convert={...base,kind:'convert',src:'data:audio/wav;base64,'+sample.toString('base64'),fps:24,duration:24}
  await assert.rejects(generate(convert),/Speech to Speech/)
  assert.equal(uploads,2)
  mode='quota_exceeded'
  await assert.rejects(generate(convert),/credits or key allowance/)
  assert.equal(uploads,3)
  mode='ok'
  const result=await generate({...convert,settings:{stability:.3,extra:7}})
  assert.equal(uploads,4)
  assert.ok(result.seconds>0&&!result.placeholder)
  assert.deepEqual(result.settings,{stability:.3})
  assert.equal(result.characterCost,12)
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {analyze,checkEpisode,dryTake,preflight,render} from './media.mjs'
import {pilot} from './sample.mjs'

async function workspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'harbor-media-test-'))
  t.after(()=>fs.rm(root,{force:true,recursive:true,maxRetries:3}))
  return {scratchDir:path.join(root,'scratch'),outputDir:path.join(root,'delivered')}
}

test('speech timing, playback rate, source isolation and readiness', async()=>{
  const p=await pilot()
  const cue=p.audio[0]
  assert.deepEqual(await checkEpisode(p),[])
  const speaker=p.shots[1].actors[0]
  speaker.kind='rig'
  assert.ok(preflight(p).some(i=>i.severity==='warning' && i.message.includes('speaking drawings')))
  speaker.view='back'
  assert.deepEqual(preflight(p),[])
  speaker.view='right';speaker.kind='tavi'
  const clip=await analyze(cue.src,24,.25,2)
  assert.equal(clip.duration,33)
  assert.deepEqual(clip.analysis,{fps:24,trim:.25,speed:2})
  assert.ok(clip.mouth.every(k=>Number.isSafeInteger(k.frame) && k.frame>=0 && k.frame<33))
  const segment=await dryTake({...cue,trim:.25,speed:2,duration:24,fps:24})
  assert.equal(segment.length,44+48000*2)
  assert.equal(segment.readUInt16LE(22),1)
  assert.equal(segment.readUInt32LE(24),48000)
  await assert.rejects(dryTake({...cue,trim:4,fps:24}),/ends too early/)
  const previous=cue.src
  cue.src='data:audio/wav;base64,SGFyYm9y'
  assert.equal((await checkEpisode(p)).find(i=>i.cueId===cue.id)?.severity,'error')
  cue.src=previous
  cue.trim=1
  assert.ok((await checkEpisode(p)).some(i=>i.message.includes('only 48 frames')))
  cue.trim=0
  cue.placeholder=true
  assert.ok(preflight(p).some(i=>i.severity==='error'))
  assert.ok(preflight(p,true).some(i=>i.severity==='warning'))
})

test('publish verified movies, cancel in progress and retry a single unaffected shot',async t=>{
  const options=await workspace(t)
  const p=await pilot()
  p.revision=14
  p.width=640;p.height=360
  const progress=[]
  const good=await render(p,{...options,preset:'review'},v=>progress.push(v))
  assert.equal(good.frames,240)
  assert.ok(good.verified)
  assert.ok(good.audio.peak>0)
  for(const frame of [0,47,48,95,96,119,120,167,168,239])
    assert.ok(good.verification.checkedFrames.includes(frame))
  assert.ok(progress.every((v,i)=>v>=0 && v<=1 && (!i || v>=progress[i-1])))
  assert.equal(progress.at(-1),1)
  const before=await fs.readFile(good.path)
  const controller=new AbortController()
  await assert.rejects(render(p,{...options,preset:'final'},v=>{
    if(v>.3)controller.abort()
  },controller.signal),{name:'AbortError'})
  assert.deepEqual(await fs.readdir(options.scratchDir),[])
  assert.deepEqual(await fs.readdir(options.outputDir),[path.basename(good.path)])
  assert.ok((await fs.readFile(good.path)).equals(before))
  delete p.audio[0].src
  await assert.rejects(render(p,{...options,preset:'final'}),/missing project audio/)
  const retry=await render(p,{...options,preset:'final',shotId:'tower'})
  assert.equal(retry.frames,72)
  assert.equal(retry.revision,14)
  assert.equal(retry.audio.samples,144000)
})

test('VEGAS frame and sample boundaries, non-persistent solo, mute and global bed across cuts',async t=>{
  const options=await workspace(t)
  const p=await pilot()
  p.width=640;p.height=360
  p.revision=21
  p.mix={music:{solo:true},'tavi-line':{gain:.5}}
  const full=await render(p,{...options,preset:'vegas'})
  const manifest=JSON.parse(await fs.readFile(path.join(full.path,'manifest.json')))
  assert.equal(manifest.revision,21)
  assert.deepEqual(manifest.shots.map(s=>s.offsetSamples),[0,192000,336000])
  assert.deepEqual(manifest.shots.map(s=>s.frames),[96,72,72])
  assert.ok(manifest.verification.stemPeakError<=2)
  const stem=async(delivery,name)=>(await fs.readFile(path.join(delivery.path,name+'.wav'))).subarray(44)
  for(const name of ['mix','dialogue','sfx','music']) {
    const bytes=await stem(full,name)
    assert.equal(bytes.length,4*480000)
    assert.ok(bytes.some(Boolean))
  }
  const original=await stem(full,'music')
  p.mix['tavi-line'].muted=true
  const sub=await render(p,{...options,preset:'vegas',start:114,end:170})
  assert.equal(sub.frames,56)
  assert.equal(sub.audio.samples,112000)
  assert.ok((await stem(sub,'music')).equals(original.subarray(114*8000,170*8000)))
  assert.ok(!(await stem(sub,'dialogue')).some(Boolean))
  assert.deepEqual(await fs.readdir(options.scratchDir),[])
})

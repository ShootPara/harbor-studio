import fs from 'node:fs'
import assert from 'node:assert/strict'
import {chromium} from '../node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/index.mjs'
import {build} from '../node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/lib/main.js'
import {pilot} from './/sample.mjs'
import {analyze} from './/media.mjs'
import {test} from 'node:test'

const edge=process.env.EDGE_EXE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
test('dialogue editor, denied input, simulated capture, failed write and retry',{skip:!fs.existsSync(edge)},async()=>{
const directory=new URL('../',import.meta.url)
const script=await build({absWorkingDir:(await import('node:url')).fileURLToPath(directory),entryPoints:['apps/editor/src/dialogue.js'],bundle:true,globalName:'dialogue',format:'iife',write:false,outfile:'memory.js'})
const browser=await chromium.launch({executablePath:edge,headless:true})
try {
const page=await browser.newPage({viewport:{width:1360,height:850}})
page.setDefaultTimeout(5000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('http://localhost/fixture',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><dialog><header>Dialogue</header><article></article></dialog>'}))
await page.goto('http://localhost/fixture')
await page.addStyleTag({content:fs.readFileSync(new URL('apps/editor/src/harbor.css',directory),'utf8')})
for(const f of script.outputFiles)if(f.path.endsWith('.js'))await page.addScriptTag({content:f.text});else await page.addStyleTag({content:f.text})
await page.exposeFunction('analyze',({src,fps,trim,speed})=>analyze(src,fps,trim,speed))
await page.evaluate(p=>{
 window.p=p
 window.live=p
 const d=document.querySelector('dialog')
 d.showModal()
 window.saved=[]
 const panel=document.querySelector('article')
 window.start=()=>dialogue.record({p,shot:p.shots[1],actor:p.shots[1].actors[0],cue:p.audio[0],frame:0,
   live:()=>live,revision:()=>1,commit:async label=>{saved.push(label);if(window.fail)window.live=window.persisted;else window.persisted=structuredClone(window.live);return !window.fail},api:(o,a)=>analyze(a),
   toast(){},modal:(title,html)=>{panel.innerHTML=html;if(!d.open)d.showModal();return panel},close:()=>d.close()})
 start()
},await pilot())
await page.locator('#at').fill('17')
await page.locator('#shape').selectOption('E')
await page.locator('#correct').click()
await page.locator('#brow').check()
await page.locator('#generate').click()
assert.equal(await page.locator('#events .row').count()>0,true)
await page.locator('#accept').click()
assert.equal(await page.evaluate(()=>p.audio[0].overrides.find(ev=>ev.start===17)?.shape),'E')
await page.evaluate(()=>{
 start()
 const track={stop(){window.stopped=true}}
 Object.defineProperty(navigator,'mediaDevices',{value:{
  getUserMedia:async()=>{if(!window.allowed)throw new DOMException('Denied','NotAllowedError');return {getTracks:()=>[track],getAudioTracks:()=>[track]}},
  enumerateDevices:async()=>[],addEventListener:()=>{}
 }})
 window.AudioContext=class{createAnalyser(){return {getFloatTimeDomainData(){}}}createMediaStreamSource(){return {connect(){}}}close(){return Promise.resolve()}}
 window.MediaRecorder=class{start(){this.state='recording'}async stop(){this.state='inactive'
   const bytes=Uint8Array.from(atob(p.audio[0].src.split(',')[1]),c=>c.charCodeAt(0))
   this.ondataavailable({data:new Blob([bytes],{type:'audio/wav'})});this.onstop()}}
})
await page.locator('#enable').click()
assert.match(await page.locator('#voice-status').textContent(),/permission denied/)
await page.evaluate(()=>window.allowed=true)
await page.locator('#enable').click()
await page.locator('#hold').focus()
await page.keyboard.down('Space')
await page.keyboard.press('Escape')
assert.match(await page.locator('#voice-status').textContent(),/cancelled/)
await page.keyboard.up('Space')
assert.equal(await page.evaluate(()=>saved.length),1)
await page.evaluate(()=>window.fail=true)
await page.locator('#hold').hover()
await page.mouse.down()
await page.mouse.move(3,5)
await page.waitForTimeout(220)
await page.mouse.up()
await page.locator('#retry').waitFor({state:'visible'})
await page.waitForFunction(()=>window.saved.length===2)
assert.equal(await page.evaluate(()=>p.audio[0].takes.length),0)
await page.evaluate(()=>window.fail=false)
await page.locator('#retry').click()
await page.waitForFunction(()=>window.stopped)
assert.deepEqual(errors,[])
assert.equal(await page.evaluate(()=>live.audio[0].takes.length),1)
await page.evaluate(()=>{
 Object.assign(p,live)
 const cue=p.audio[0]
 cue.id='new-line'
 cue.takes[0].id='old-line'
 cue.overrides=[{id:'correction',shape:'F',start:7,end:12,manual:true}]
 cue.acting=[{id:'freeze',type:'blink',start:3,end:9,manual:true,locked:true,amount:0}]
 window.live=p
 start()
})
await page.locator('#restore').click()
await page.locator('#performMode').click()
assert.equal(await page.locator('#hold').isVisible(),false)
await page.locator('#accept').click()
await page.waitForFunction(()=>!document.querySelector('dialog').open)
assert.deepEqual(await page.evaluate(()=>[p.audio[0].id,p.audio[0].overrides[0].shape,p.audio[0].acting[0].locked]),['new-line','F',true])
} finally {await browser.close()}
})

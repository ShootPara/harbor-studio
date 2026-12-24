import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from '../node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/index.mjs'
import {build} from '../node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/lib/main.js'
import {createCanvas} from '@napi-rs/canvas'

const edge=process.env.EDGE_EXE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
test('character workflow uses confirmed mock calls, manual views, retry, resume and editable parts',{skip:!fs.existsSync(edge)},async()=>{
  const directory=new URL('../',import.meta.url)
  const result=await build({absWorkingDir:fileURLToPath(directory),entryPoints:['apps/editor/src/artwork.js'],
    bundle:true,globalName:'creator',format:'iife',write:false,outfile:'memory.js'})
  const browser=await chromium.launch({executablePath:edge,headless:true})
  try {
    const page=await browser.newPage({viewport:{width:1360,height:860}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(3500)
    await page.route('http://localhost/fixture',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
    await page.goto('http://localhost/fixture')
    await page.setContent('<!doctype html><dialog><header>Create character</header><article></article></dialog>')
    await page.addStyleTag({content:fs.readFileSync(new URL('apps/editor/src/harbor.css',directory),'utf8')})
    for(const f of result.outputFiles)if(f.path.endsWith('.js'))await page.addScriptTag({content:f.text});else await page.addStyleTag({content:f.text})
    const c=createCanvas(100,100)
    c.getContext('2d').fillRect(25,20,50,80)
    const fixture={name:'test.png',mimeType:'image/png',buffer:c.toBuffer('image/png')}
    await page.evaluate(src=>{
      window.requests=[]
      window.p={id:'p',shots:[{id:'s',name:'Test',actors:[]}]}
      window.openDraft=()=>creator.artwork({p,shot:p.shots[0],modal:(title,body)=>{
        document.querySelector('dialog').showModal()
        const a=document.querySelector('article')
        a.innerHTML=body
        return a
      },close:()=>document.querySelector('dialog').close(),toast(){},commit:async()=>true,api:async(op,args)=>{
        requests.push(args)
        if(requests.length===2)throw Error('Test failure.')
        return {src,tokens:18}
      }})
      openDraft()
    },'data:image/png;base64,'+fixture.buffer.toString('base64'))
    const click=name=>page.locator('#ac-'+name).click()
    await page.fill('#ac-name','Test character')
    await page.click('#ac-generate summary')
    await page.fill('#ac-model','gpt-image-2.6-flare')
    await click('quote')
    assert.equal(await page.evaluate(()=>requests.length),0)
    await click('send')
    await click('use')
    await click('match')
    await page.fill('#ac-model','gpt-image-2.6-sunburst')
    await click('quote')
    await click('send')
    assert.match(await page.textContent('#ac-note'),/Test failure/)
    await click('quote')
    await click('send')
    const req=await page.evaluate(()=>requests)
    assert.equal(req.length,3)
    assert.ok(req.every(r=>r.text===req[0].text && r.consent===true))
    await click('next')
    for(let i=0;i<4;i++){
      await page.locator('.ac-views button').nth(i).click()
      await page.setInputFiles('#ac-upload',fixture)
      await click('use')
    }
    await click('next')
    await page.setInputFiles('#ac-upload',fixture)
    await click('use')
    await page.fill('#ac-x','8')
    await click('save')
    await page.evaluate(()=>{document.querySelector('dialog').close();openDraft()})
    await click('next')
    await click('next')
    const actor=await page.evaluate(()=>p.shots[0].actors[0])
    assert.equal(Object.keys(actor.views).length,4)
    assert.equal(actor.views.front.mouthShapes.X.x,8)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})

test('Build cutout registers separate arm, previews pivot edits and places its generated wave',{skip:!fs.existsSync(edge)},async()=>{
  const directory=new URL('../',import.meta.url)
  const result=await build({absWorkingDir:fileURLToPath(directory),entryPoints:['apps/editor/src/actions.js'],
    bundle:true,globalName:'motion',format:'iife',write:false,outfile:'memory.js'})
  const browser=await chromium.launch({executablePath:edge,headless:true})
  try {
    const page=await browser.newPage({viewport:{width:900,height:600}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(4000)
    await page.route('http://localhost/fixture',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
    await page.goto('http://localhost/fixture')
    await page.setContent('<!doctype html><dialog><header>Cutout</header><article></article></dialog>')
    await page.addStyleTag({content:fs.readFileSync(new URL('apps/editor/src/harbor.css',directory),'utf8')})
    for(const f of result.outputFiles)if(f.path.endsWith('.js'))await page.addScriptTag({content:f.text});else await page.addStyleTag({content:f.text})
    const c=createCanvas(128,128),g=c.getContext('2d')
    g.fillStyle='#703bee';g.fillRect(30,20,42,76)
    await page.evaluate(async src=>{
      const actor={name:'Example',id:'a',kind:'image',view:'front',views:{front:{src},profile:{src}},src,clips:[],keys:[]}
      const shot={id:'s',actors:[actor],duration:48}
      const image=new Image()
      image.src=src
      await image.decode()
      window.source={actor,shot,p:{id:'p',shots:[shot],audio:[],fps:24},frame:0,cache:new Map([[src,image]]),
        modal:(title,body)=>{
          document.querySelector('dialog').showModal()
          const a=document.querySelector('article')
          a.innerHTML=body
          return a
        },close:()=>document.querySelector('dialog').close(),toast(m){throw Error(m)},commit:async()=>true}
      motion.cutout(source)
    },c.toDataURL('image/png'))
    g.clearRect(0,0,128,128)
    g.fillStyle='#d33a17';g.fillRect(64,39,13,53)
    await page.setInputFiles('[data-part=file]',{name:'arm.png',mimeType:'image/png',buffer:c.toBuffer('image/png')})
    await page.waitForFunction(()=>document.querySelector('[data-part=ready]').innerText.includes('Wave'))
    assert(await page.locator('[data-part=apply]').isEnabled())
    await page.fill('[data-part=x]','340')
    await page.locator('[data-part=x]').press('Tab')
    await page.locator('[data-part=angle]').press('ArrowRight')
    await page.selectOption('[data-part=view]','profile')
    assert(await page.locator('[data-part=x]').isDisabled())
    await page.setInputFiles('[data-part=file]',{name:'other.png',mimeType:'image/png',buffer:c.toBuffer('image/png')})
    await page.waitForFunction(()=>document.querySelector('[data-part=ready]').innerText.includes('Wave'))
    await page.fill('[data-part=x]','270')
    await page.locator('[data-part=x]').press('Tab')
    await page.selectOption('[data-part=view]','front')
    assert.equal(await page.inputValue('[data-part=x]'),'340')
    await page.click('[data-part=apply]')
    assert.equal(await page.evaluate(()=>source.actor.cutouts.profile.arm.x),270)
    assert.equal(await page.evaluate(()=>source.actor.cutout.arm.x),340)
    await page.evaluate(async()=>{
      const layer=new Image()
      layer.src=source.actor.cutout.arm.src
      await layer.decode()
      source.cache.set(layer.src,layer)
      motion.actions(source)
    })
    await page.selectOption('#recipe','starter:starter:a:wave')
    await page.click('#putclip')
    assert.equal(await page.evaluate(()=>source.actor.clips[0].type),'wave')
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})

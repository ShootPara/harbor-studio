import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from '../node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/index.mjs'
import {build} from '../node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild/lib/main.js'

const edge=process.env.EDGE_EXE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
test('PSD review compares a real file, explicitly remaps a renamed layer and preserves bindings on Undo',{skip:!fs.existsSync(edge)},async()=>{
  const dir=fileURLToPath(new URL('../apps/editor',import.meta.url))
  const result=await build({absWorkingDir:dir,stdin:{contents:`
    export {writePsd} from 'ag-psd'
    export {DocumentStore,createDocument} from '@openbone/core'
    export {reviewPsd} from './src/psd-review.ts'
  `,resolveDir:dir},bundle:true,globalName:'fixture',format:'iife',write:false,outfile:'memory.js'})
  const browser=await chromium.launch({executablePath:edge,headless:true})
  try {
    const page=await browser.newPage({viewport:{width:900,height:600}})
    page.setDefaultTimeout(5000)
    await page.route('http://localhost/psd',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
    await page.goto('http://localhost/psd')
    for(const f of result.outputFiles)if(f.path.endsWith('.js'))await page.addScriptTag({content:f.text});else await page.addStyleTag({content:f.text})
    await page.evaluate(async()=>{
      const tile=(color)=>{
        const c=document.createElement('canvas'),g=c.getContext('2d')
        c.width=24;c.height=40
        g.fillStyle=color;g.fillRect(0,0,24,40)
        return c
      }
      window.rig=new fixture.DocumentStore(fixture.createDocument('test',{width:100,height:100,originX:50,originY:100}))
      const root=rig.doc.skeleton.bones[0].id
      const bone=rig.apply('addBone',{name:'Wrist',parent:root,x:4,y:10,length:20}).id
      for(const [name,x] of [['Arm',-24],['Scarf',14],['Hat',28]]){
        const image=rig.apply('addImage',{name,width:24,height:40,src:tile('red').toDataURL()}).id
        const slot=rig.apply('addSlot',{name,bone}).id
        rig.apply('addRegion',{slot,image,name,x,y:40})
      }
      window.original=structuredClone(rig.doc)
      const doc={width:100,height:100,children:[
        {name:'Sleeve',left:20,top:40,canvas:tile('blue')},
        {name:'Scarf',left:58,top:40,canvas:tile('green')},
        {name:'Hat',left:60,top:20,canvas:tile('white')},
        {name:'Alternates',hidden:true,children:[{name:'Hat',left:68,top:12,canvas:tile('orange')}]}
      ]}
      const file=new File([fixture.writePsd(doc)],'updated.psd')
      await fixture.reviewPsd(file,rig,null,a=>a.src)
    })
    const rows=page.locator('.psd-row')
    assert.equal(await rows.count(),3)
    assert.match(await rows.nth(0).innerText(),/Missing/)
    assert.match(await rows.nth(1).innerText(),/Changed/)
    assert.match(await rows.nth(2).innerText(),/Ambiguous/)
    assert.match(await rows.nth(2).locator('select').textContent(),/Alternates.*hidden/)
    assert.equal(await rows.nth(2).locator('select').inputValue(),'')
    await rows.first().locator('select').selectOption('0')
    assert.match(await rows.first().innerText(),/Renamed.*Moved/)
    await rows.first().locator('label input').check()
    await page.waitForSelector('button.apply:enabled')
    const changed=await page.evaluate(()=>[...document.querySelectorAll('canvas')].map(c=>c.toDataURL()))
    assert.notEqual(changed[0],changed[1])
    await page.click('button.apply')
    const output=await page.evaluate(()=>{
      const first=rig.doc.images[0],slot=rig.doc.skeleton.slots[0]
      const part=rig.doc.skeleton.skins[0].attachments[slot.id].Arm
      const out={name:first.name,id:original.images[0].id===first.id,binding:part.image===first.id,
        sameBone:slot.bone===original.skeleton.slots[0].bone,x:Math.round(part.x*1e6)/1e6,y:part.y,
        kept:rig.doc.images.slice(1).every((img,i)=>img.src===original.images[i+1].src)}
      rig.undo()
      return {out,before:original,after:rig.doc}
    })
    assert.deepEqual(output.after,output.before)
    assert.deepEqual(output.out,{name:'Sleeve',id:true,binding:true,sameBone:true,x:-22,y:30,kept:true})
  }finally{await browser.close()}
})


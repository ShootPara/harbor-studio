import test from 'node:test'
import {dryTake} from './media.mjs'
import assert from 'node:assert/strict'
import {compile, review} from './director/compile.mjs'
import {instantiateTemplate,templateFor} from './director/templates.mjs'
import {reconcileLinks} from './director/links.mjs'
import {validate} from './storage.mjs'
import {applyPlan} from './plan.mjs'
import {draw} from './visual.mjs'
import {createCanvas} from '@napi-rs/canvas'
const film=()=>compile({projectId:'new',brief:'Morning',spec:{show:'spring',guests:4,hosts:2,title:'BOM DIA!',music:true,effects:true,voices:false}})
test('End card changes preserve manual titles, order, locks, remapped IDs and the embedded font',async()=>{
 const p=await compile({projectId:'cards',brief:'Two cards',spec:{show:'harbor',duration:10,title:'END!'}})
 const end=p.titles[0]
 end.id='remapped'
 const intro={...end,id:'opening',text:'TAVI',manual:true,start:10,end:40,locked:true}
 p.titles.unshift(intro)
 const edit=async(project,change)=>validate(await compile({project,change}),project)
 const q=await edit(p,{title:'GOODBYE!'})
 assert.deepEqual(q.titles,[intro,{...end,text:'GOODBYE!'}])
 const styled=await edit(q,{titleStyle:{y:780}})
 assert.deepEqual(styled.titles,[intro,{...q.titles[1],y:780}])
 assert.deepEqual(review(styled),[])
 const cleared=await edit(styled,{title:''})
 assert.deepEqual(cleared.titles,[intro])
 assert.deepEqual(cleared.titleTypeface,p.titleTypeface)
 const restored=await edit(cleared,{title:'BACK!'})
 assert.deepEqual(restored.titles[0],intro)
 assert.equal(restored.titles[1].text,'BACK!')
 await assert.rejects(edit(p,{titleStyle:{start:20}}),/Another title/)
 assert.ok(review({...p,titles:[intro]}).some(i=>i.message.includes('title')))
 await assert.rejects(edit({...p,titles:[end,{...end,id:'other'}]},{title:''}),/single visible/)
 assert.equal(end.text,'END!')
})
test('Repeated bank delays add up, while independent size and timing edits preserve each other',async()=>{
 const p=await compile({projectId:'delay',brief:'Two guests',spec:{show:'spring',guests:2,hosts:0,duration:16,effects:true}})
 const edit=async(project,change)=>validate(await compile({project,change:{role:'last',...change}}),project)
 const first=await edit(p,{delay:8})
 assert.equal(first.director.contacts.at(-1).size,'normal')
 const twice=await edit(first,{delay:8})
 const once=await edit(p,{delay:16})
 const guest=q=>q.shots[1].actors.find(a=>a.role==='guest-b')
 assert.deepEqual(guest(twice).keys,guest(once).keys)
 const ranges=q=>guest(q).clips.map(c=>[c.type,c.start,c.end])
 assert.deepEqual(ranges(twice),ranges(once))
 assert.deepEqual(twice.director.steps,once.director.steps)
 assert.deepEqual(twice.audio,once.audio)
 const large=await edit(twice,{size:'large'})
 assert.deepEqual(guest(large).clips,guest(twice).clips)
 assert.equal(guest(large).water.frame,guest(p).water.frame+16)
 const later=await edit(large,{delay:2})
 assert.equal(guest(later).water.size,'large')
 assert.equal(guest(later).water.frame,guest(p).water.frame+18)
 assert.deepEqual(review(later),[])
})
test('A change targets the last role, preserving camera, global music, other actors and linked offsets',async()=>{
 const p=await film()
 p.shots[0].camera.keys[0].y+=17
 const c=p.director.contacts.at(-1), cue=p.audio.find(a=>a.id==='water-'+c.role)
 cue.link.offset=2
 cue.start+=2
 const q=validate(await compile({project:p,change:{role:'last',delay:8,size:'large'}}),p)
 assert.deepEqual(review(q),[])
 assert.equal(q.audio.find(a=>a.id===cue.id).start,c.frame+10)
 assert.deepEqual(q.shots[0],p.shots[0])
 const others=x=>x.shots[1].actors.filter(a=>a.role!==c.role)
 assert.deepEqual(others(p),others(q))
 assert.deepEqual(p.audio[0],q.audio[0])
 cue.locked=true
 await assert.rejects(compile({project:p,change:{role:'last',delay:8,size:'large'}}))
 cue.locked=false
 cue.link.mode='detached'
 const r=await compile({project:p,change:{role:'last',delay:8,size:'large'}})
 assert.deepEqual(r.audio.find(a=>a.id===cue.id),cue)
})
test('Show template and sequence with shared art and owned audio',async()=>{
 const p=await film()
 const q=instantiateTemplate(templateFor(p,'sequence'))
 validate({...q,id:'fork',name:'Fork'})
 assert.deepEqual(review(q),[])
 assert.notEqual(q.shots[1].id,p.shots[1].id)
 const contact=q.director.contacts[0]
 assert.equal(contact.shotId,q.shots[1].id)
 assert.ok(q.shots[1].actors.some(a=>a.id===contact.actorId))
 const setup=templateFor(p)
 assert.deepEqual(setup.audio,[])
 assert.equal(setup.shots[0].actors[0].clips.length,0)
 assert.equal(q.titleTypeface.src,p.titleTypeface.src)
})
test('Locked title protects its range and content. Unicode title is visible on the last frame.',async()=>{
 const p=await film()
 const t=p.titles[0]
 t.locked=true
 assert.throws(()=>applyPlan(p,{version:1,replace:true,titles:[]}))
 t.locked=false
 const q=validate(applyPlan(p,{version:1,titles:[{id:t.id,text:'OLÁ!'}]}),p)
 const ctx=createCanvas(p.width,p.height).getContext('2d')
 draw(ctx,p,383)
 const a=ctx.getImageData(0,0,1920,390)
 draw(ctx,q,383)
 assert.notDeepEqual(ctx.getImageData(0,0,1920,390).data,a.data)
 assert.ok(review(q).some(x=>x.message.includes('title')))
})
test('The lighthouse cut has one audible foghorn and no other sound',async()=>{
 const p=await compile({projectId:'horn',brief:'One fog signal',spec:{show:'harbor',signal:true,effects:true}})
 assert.equal(p.audio.length,1)
 const cue=p.audio[0]
 assert.equal(cue.shotId,p.shots[1].id)
 const pcm=await dryTake({...cue,fps:p.fps})
 let peak=0
 for(let i=44;i+1<pcm.length;i+=2)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i)*cue.gain))
 assert.ok(peak>3276,'Decoded foghorn must exceed -20 dBFS before the master mixer.')
 assert.deepEqual(review(p),[])
 cue.gain=0
 assert.ok(review(p).some(i=>i.message.includes('fog signal')))
})
test('Prepared speech stays available and generates mouth animation',async()=>{
 const p=await compile({projectId:'talk',brief:'Have Tavi speak',spec:{show:'harbor',duration:10,dialogue:true,signal:true}})
 validate(p)
 const line=p.audio.find(a=>a.bus==='dialogue')
 assert.ok(line.mouth.length)
 assert.equal(line.actorId,p.shots[0].actors[0].id)
 assert.equal(templateFor(p,'sequence').audio.some(a=>a.bus==='dialogue'),false)
 assert.deepEqual(review(p),[])
})
test('Contact rounding uses frame offsets and clips never silently detach',()=>{
 const cue={id:'link',start:16,duration:12,shotId:'pool',link:{kind:'splash',role:'guest',offset:2}}
 const p={director:{contacts:[{role:'guest',shotId:'pool',frame:14}]},audio:[cue],shots:[{id:'pool',duration:50}]}
 const q=structuredClone(p)
 q.director.contacts[0].frame+=8
 reconcileLinks(p,q)
 assert.equal(q.audio[0].start,24)
 assert.equal((192+q.audio[0].start-2)*48000/24,428000)
 q.director.contacts=[]
 assert.throws(()=>reconcileLinks(p,q))
})

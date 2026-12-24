import { test } from 'node:test'
import assert from 'node:assert/strict'
import {registerActions} from './visual.mjs'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {actionTiming,actorPose,basePosition,camera,canSpeak,draw,hand,joinInterval,performancePose,pose,prepare} from './visual.mjs'

const walk={id:'walk',name:'walk',start:0,end:48,sourceDuration:24,stride:130,travel:520,repeat:true}
const wave={id:'wave',name:'wave',start:48,end:96,sourceDuration:24,timing:'fit',bridge:8,contact:'auto'}
const bird={id:'t',kind:'tavi',x:230,y:930,view:'right',scale:1,clips:[walk,wave]}
const shot={id:'a',actors:[bird],duration:96,background:'pier'}
const p={shots:[shot],width:480,height:270,fps:24}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)
test('registered starters preserve edits and distinguish whole-art motion, real turns and baked loops',()=>{
  const a=registerActions({id:'flat',kind:'image',src:'base',view:'front',rotation:10,views:{front:{src:'base'}}})
  assert.deepEqual(a.starterActions.map(s=>s.recipe),['hold','sway','react'])
  const sway=a.starterActions[1]
  const moving={...a,clips:[{...sway,start:0,end:24}]}
  assert.equal(pose(moving,12).rotation,12)
  assert.equal(pose(moving,12).y,pose(moving,0).y)
  sway.keys[1].tilt=6
  a.views.profile={src:'other'}
  a.frames=['one','two'];a.kind='rig'
  registerActions(a)
  registerActions(a)
  assert.equal(a.starterActions.filter(s=>s.recipe==='sway').length,1)
  assert.equal(a.starterActions.find(s=>s.recipe==='sway').keys[1].tilt,6)
  assert.ok(a.starterActions.some(s=>s.type==='turn'))
  assert.ok(a.starterActions.some(s=>s.type==='rig'&&s.duration===2))
  assert.ok(!a.starterActions.some(s=>s.type==='walk'))
})
test('imported and baked speakers resolve registered audio shapes, expressions and manual overrides',async()=>{
  function tile(color,top=0){
    const c=createCanvas(640,640),g=c.getContext('2d')
    g.fillStyle=color;g.fillRect(270,top,100,32)
    return c.toDataURL('image/png')
  }
  const base=tile('#112233',400),closed=tile('#ffaabb',240),open=tile('#ee22aa',240)
  const blink=tile('#fafafa',180),happy=tile('#2030ff',180),brow=tile('#bb46ff',120),manual=tile('#ffff00',240)
  const view={mouthShapes:Object.fromEntries([...('XABCDEF')].map(k=>[k,{src:k==='D'?open:closed,x:64}])),
    eyeShapes:{blink,happy},browShapes:{raised:brow}}
  const canvas=createCanvas(480,270),ctx=canvas.getContext('2d')
  const color=(x,y)=>[...ctx.getImageData(x/4,y/4,1,1).data].slice(0,3)
  for(const kind of ['image','rig']){
    const a={id:'speaker',name:'Speaker',kind,x:960,y:900,view:'front',height:640,
      views:{front:view},...(kind==='image'?{src:base}:{frames:[base]}),
      keys:[{frame:5,expression:'happy'}],cels:[{target:'mouth',start:6,end:7,src:manual,x:64}]}
    const q={...p,shots:[{...shot,actors:[a],background:'blank'}],
      audio:[{actorId:a.id,shotId:'a',start:0,duration:12,mouth:[{frame:3,shape:'D'}],
        acting:[{start:2,end:9,type:'blink'},{start:2,end:9,type:'brow'}],overrides:[{start:7,end:8,shape:'X'}]}]}
    const cache=await prepare(q,loadImage)
    assert.equal(canSpeak(a),true)
    assert.equal(canSpeak(a,'profile'),false)
    draw(ctx,q,0,cache)
    assert.deepEqual(color(960,676),[17,34,51])
    assert.deepEqual(color(1024,516),[255,170,187])
    draw(ctx,q,3,cache)
    assert.deepEqual(color(1024,516),[238,34,170])
    assert.deepEqual(color(960,456),[250,250,250])
    assert.deepEqual(color(960,396),[187,70,255])
    draw(ctx,q,6,cache)
    assert.deepEqual(color(960,456),[32,48,255])
    assert.deepEqual(color(1024,516),[255,255,0])
    draw(ctx,q,7,cache)
    assert.deepEqual(color(1024,516),[255,170,187])
    draw(ctx,q,8,cache)
    assert.deepEqual(color(1024,516),[238,34,170])
  }
})
test('fit, repeat, trim and speed use source-local frames',()=>{
  assert.equal(actionTiming({...walk,timing:'fit',repeat:false},24).local,12)
  assert.equal(actionTiming(walk,24).local,0)
  assert.equal(actionTiming({...walk,repeat:2},47).local,23)
  assert.equal(actionTiming({...walk,trimStart:4,trimEnd:4},16).local,4)
  assert.equal(actionTiming({...walk,speed:2},12).local,0)
})
test('two cycles plant the soles and begin the eight-frame incoming join without sliding',()=>{
  const c=joinInterval(bird.clips,wave)
  assert.deepEqual([c.start,c.end,c.change],[44,52,48])
  const pos=f=>pose(bird,f)
  for(let f=0;f<12;f++)near(pos(f).x+pos(f).footL,295)
  const foot=pos(44).x+pos(44).footR
  for(let f=44;f<=48;f++)near(pos(f).x+pos(f).footR,foot)
  assert.equal(pos(48).x,750)
  assert.equal(pos(95).x,750)
  const key=basePosition(bird,48,800,950)
  assert.equal(pose({...bird,keys:[{frame:48,...key}]},48).x,800)
  assert.equal(pose({...bird,keys:[{frame:48,...key}]},48).y,950)
})
test('manual keys, including a local join edit, leave recipe data and endpoints intact',()=>{
  const edited={...bird,clips:[walk,{...wave,bridgeKeys:[{frame:4,arm:62,locked:true}]}]}
  near(pose(edited,44).arm,pose({...bird,clips:[walk]},44).arm)
  near(pose(edited,48).arm,62)
  near(pose(edited,52).arm,pose({...bird,clips:[{...wave,bridge:0}]},52).arm)
  const keyed={...bird,keys:[{frame:48,arm:90,view:'profile'},{frame:52,arm:120}]}
  near(pose(keyed,11).arm,pose(bird,11).arm)
  near(pose(keyed,50).arm,105)
  assert.equal(pose(keyed,50).view,'profile')
  assert.equal(wave.bridgeKeys,undefined)
})
test('a custom action and a hard view switch are local to their clip',()=>{
  const a={name:'custom',start:0,end:12,keys:[{frame:0,head:12,view:'back'}]}
  const b={name:'custom',start:12,end:24,keys:[{frame:0,head:-12,view:'profile'}],bridge:8,switchFrame:14}
  const actor={...bird,clips:[a,b]}
  assert.equal(pose(actor,13).view,'back')
  assert.equal(pose(actor,14).view,'profile')
  near(pose(actor,12).head,0)
  near(pose(actor,16).head,-12)
  near(pose(actor,24).head,0)
})
test('a prop follows a transformed hand and detaches without changing location',()=>{
  const parent={...bird,flip:true,rotation:26}
  const at=hand(pose(parent,9))
  const child={kind:'prop',id:'box',attach:[{frame:0,parentId:'t'},{frame:10,parentId:null,...at}]}
  const s={actors:[parent,child]}
  for(const f of [9,10,11]){
    const q=actorPose(s,child,f)
    near(q.x,at.x);near(q.y,at.y)
  }
  assert.throws(()=>actorPose({actors:[child,{...parent,attach:[{frame:0,parentId:'box'}]}]},child,0),/cycle/)
})
test('cue timing is local and a manual mouth overrides the automatic one',()=>{
  const cue={actorId:'t',shotId:'a',start:4,duration:12,mouth:[{frame:0,shape:'B'}],
    acting:[{start:4,end:7,type:'blink'}],overrides:[{start:5,end:8,shape:'C'}]}
  const at=f=>performancePose({...p,audio:[cue]},shot,bird,f,99+f)
  assert.equal(at(3).mouth,'X')
  assert.equal(at(8).mouth,'B')
  assert.equal(at(9).mouth,'C')
  assert.equal(at(10).blink,true)
  assert.equal(at(11).blink,false)
  assert.equal(at(16).mouth,'X')
})
test('camera, rendered views and registered cels use the same shot-local transforms at either scale',async()=>{
  const src=createCanvas(640,640),g=src.getContext('2d')
  g.fillStyle='#ee5566';g.fillRect(316,276,8,8)
  const url=src.toDataURL('image/png')
  const actor={...bird,x:960,y:900,scale:1,clips:[],head:43,cels:[{target:'face',src:url,start:8,end:16}]}
  const close={...shot,actors:[actor],camera:{x:0,y:0,zoom:1,keys:[{frame:20,zoom:2}]}}
  assert.equal(camera(close,10).zoom,1.5)
  const q={...p,shots:[close]}
  const cache=await prepare(q,loadImage)
  for(const factor of [1,2]){
    const canvas=createCanvas(480*factor,270*factor),ctx=canvas.getContext('2d')
    ctx.scale(factor,factor)
    for(const frame of [7,8,12,15,16]){
      draw(ctx,q,frame,cache)
      const rgba=ctx.getImageData(240*factor,135*factor,1,1).data
      assert.equal(rgba[0]===238&&rgba[1]===85,frame>=8&&frame<16)
      near(ctx.getTransform().a,factor)
    }
  }
})
test('renderer draws all practice views and artwork without relying on frame order',async()=>{
  const canvas=createCanvas(480,270),ctx=canvas.getContext('2d')
  const project={...p,shots:[shot,{...shot,id:'b',background:'tower',actors:[]}]}
  const render=frame=>{draw(ctx,project,frame);return canvas.toBuffer('image/png')}
  const before=render(12)
  assert.notDeepEqual(render(96),before)
  for(const view of ['front','profile','back','left','leftProfile']){
    draw(ctx,{...p,shots:[{...shot,actors:[{...bird,view}]}]},12)
    assert.notDeepEqual(canvas.toBuffer('image/png'),before)
    near(ctx.getTransform().a,1)
  }
  assert.deepEqual(render(12),before)
})

import {actorControls,continuationActor} from './visual.mjs'
test('manual holds win independent of array order and future head keys leave earlier nods intact',()=>{
  const actor={...bird,clips:[],keys:[{frame:50,head:14}]}
  const cue={actorId:actor.id,shotId:shot.id,start:0,duration:96,acting:[
    {start:30,end:44,type:'blink',manual:true,amount:0},
    {start:35,end:39,type:'blink',amount:1},
    {start:20,end:40,type:'nod',amount:8}]}
  const resolve=f=>performancePose({...p,audio:[cue]},shot,actor,f,f)
  near(resolve(30).head,8)
  assert.equal(resolve(36).blink,false)
  cue.acting.reverse()
  assert.equal(resolve(36).blink,false)
})
test('continuing a cut preserves evaluated motion and active drawings without copying future animation',()=>{
  const a={...bird,clips:[{id:'c',start:0,end:10,type:'custom',keys:[{frame:0,offsetX:30,tilt:7}]}],
    cels:[{id:'e',start:0,end:8,target:'eyes',src:'kept'},{id:'f',start:8,end:9,target:'eyes',src:'out'}]}
  const still=continuationActor(p,shot,a,5,'next',43)
  const out=pose(still,23)
  near(out.x,260);near(out.rotation,7)
  assert.deepEqual(still.cels.map(c=>[c.start,c.end,c.src]),[[0,43,'kept']])
  assert.equal(still.clips.length,0)
  assert.equal(a.cels[0].end,8)
})
test('articulated cutout rotates at the marked pivot, with matching hand attachment and world-space drag',async()=>{
  const c=createCanvas(640,640),g=c.getContext('2d')
  const body=c.toDataURL('image/png')
  g.fillStyle='#aa0022';g.fillRect(315,198,10,108)
  const arm=c.toDataURL('image/png')
  const a=registerActions({id:'c',kind:'image',src:body,x:960,y:900,height:640,view:'front',keys:[{frame:0,arm:90}],
    views:{front:{src:body}},cutout:{view:'front',arm:{src:arm,x:320,y:200,tipX:320,tipY:300}}})
  assert.equal(actorControls(a,'front').arm,true)
  assert.equal(actorControls(a,'back').arm,false)
  assert(a.starterActions.some(k=>k.recipe==='wave'))
  assert(!a.starterActions.some(k=>k.recipe==='walk'))
  const prop={id:'prop',kind:'prop',hidden:true,attach:[{frame:0,parentId:'c'}]}
  const s={...shot,background:'blank',actors:[a,prop]}
  const q={...p,shots:[s],width:1920,height:1080}
  const canvas=createCanvas(1920,1080),ctx=canvas.getContext('2d')
  draw(ctx,q,4,await prepare(q,loadImage))
  const at=actorPose(s,prop,4)
  near(at.x,1060);near(at.y,460)
  assert.deepEqual([...ctx.getImageData(at.x,at.y,1,1).data],[170,0,34,255])
  prop.keys=[{frame:4,...basePosition(prop,4,at.x+1,at.y,24,s)}]
  near(actorPose(s,prop,4).x,1061)
})
test('baked starter recipes have one local key per frame',()=>{
  const a=registerActions({kind:'rig',id:'b',view:'front',frames:['one','two'],views:{front:{eyeShapes:{blink:'x'}},profile:{src:'a'}}})
  for(const clip of a.starterActions)assert.equal(new Set(clip.keys.map(k=>k.frame)).size,clip.keys.length)
})
test('additional articulated views turn at the keyed frame with their own layer and hand registration',async()=>{
  const c=createCanvas(640,640),g=c.getContext('2d')
  const body=c.toDataURL('image/png')
  function arm(x,color){
    g.clearRect(0,0,640,640);g.fillStyle=color;g.fillRect(x-5,198,10,108)
    return {src:c.toDataURL('image/png'),x,y:200,tipX:x,tipY:300}
  }
  const a=registerActions({id:'c',kind:'image',src:body,x:960,y:900,height:640,view:'front',views:{front:{src:body},profile:{src:body}},
    keys:[{frame:0,arm:90},{frame:4,view:'profile'}],cutout:{view:'front',arm:arm(320,'red')},
    cutouts:{profile:{view:'profile',arm:arm(400,'blue')}}})
  const prop={id:'prop',kind:'prop',hidden:true,attach:[{frame:0,parentId:'c'}]}
  const s={...shot,background:'blank',actors:[a,prop]},q={...p,shots:[s],width:1920,height:1080}
  const ctx=createCanvas(1920,1080).getContext('2d'),cache=await prepare(q,loadImage)
  for(const [frame,x,rgb] of [[3,1060,[255,0,0,255]],[4,1140,[0,0,255,255]]]){
    draw(ctx,q,frame,cache)
    const at=actorPose(s,prop,frame)
    near(at.x,x);near(at.y,460)
    assert.deepEqual([...ctx.getImageData(at.x,at.y,1,1).data],rgb)
  }
})
test('fractional edge trims preserve the retained walk phase and stage travel',()=>{
  const a={...walk,speed:1.25,travel:240}
  const b={...a,start:21,sourceOffset:26.25,travelOffset:105,travel:135}
  near(pose({...bird,clips:[b]},20).x,bird.x)
  for(let f=21;f<48;f++){
    near(actionTiming(a,f).local,actionTiming(b,f).local)
    near(pose({...bird,clips:[a]},f).x,pose({...bird,clips:[b]},f).x)
  }
})

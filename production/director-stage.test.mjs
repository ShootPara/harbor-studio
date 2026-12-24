import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {compileStage,reviseStage,STRIDE} from './director/stage.mjs'
import {footPose} from './director/art.mjs'
import {actorPose,draw,actorControls} from './visual.mjs'
import {applyPlan} from './plan.mjs'
import {validate} from './storage.mjs'

test('Distinct guests emerge before the cut and continue on the same foot',()=>{
  const p=compileStage({},'stage'), [opening,arrival]=p.shots
  validate(p)
  assert.deepEqual(p,compileStage({},'stage'))
  assert.equal(opening.actors.length,4)
  assert.equal(arrival.actors.length,6)
  assert.equal(new Set(arrival.actors.map(a=>a.seat)).size,6)
  const times=p.director.contacts.map(e=>e.frame)
  assert.equal(new Set(times).size,4)
  assert.equal(arrival.actors.filter(a=>a.seated).length,2)
  for(const a of opening.actors){
    const b=arrival.actors.find(b=>b.role===a.role)
    assert.notEqual(b.id,a.id)
    assert.equal(a.variant,b.variant)
    assert.ok(actorControls(a).head)
    const k=actorPose(opening,a,opening.duration-1)
    assert.ok(k.x>165&&k.x<1760)
    const t=actorPose(arrival,b,0)
    for(let i=0;i<4;i++){
      const x=footPose(k.x/k.scale,a.phase,i),y=footPose(t.x/t.scale,b.phase,i)
      assert.ok(Math.abs(x.x-y.x)<1e-7)
    }
    assert.ok(actorPose(arrival,b,1).x>t.x)
    assert.ok(arrival.duration-b.clips.at(-1).start>=12)
  }
})

test('All four soles stay planted in terrain coordinates through stance, across negative positions',()=>{
  for(let leg=0;leg<4;leg++)for(const scale of [.41,.75,1]){
    let planted=0
    for(let x=-400;x<500;x+=3){
      const f=footPose(x/scale,.31,leg),g=footPose((x+3)/scale,.31,leg)
      if(!f.ground||!g.ground)continue
      assert.ok(Math.abs(x+scale*f.x-(x+3+scale*g.x))<1e-7)
      planted++
    }
    assert.ok(planted>100)
  }
  assert.ok(STRIDE>0)
})

test('Arrival and sit order can differ. Revisions preserve the camera, other actors and contact clocks',()=>{
  const spec={guests:2,hosts:0,pause:'guest-a',sitOrder:['guest-b','guest-a']}
  const p=compileStage(spec,'pass'),s=p.shots[1],[a,b]=s.actors
  s.camera.keys=[{frame:1,zoom:1.15,manual:true}]
  assert.ok(a.scale<b.scale)
  assert.ok(a.water.frame<b.water.frame)
  assert.ok(a.clips.find(c=>c.type==='idle'))
  assert.ok(a.clips.find(c=>c.type==='sit').start>b.clips.find(c=>c.type==='sit').start)
  const q=reviseStage(p)
  validate(q)
  applyPlan(q,{version:1})
  assert.deepEqual(q.shots[1].camera,s.camera)
  assert.deepEqual(q.shots[1].actors[0],a)
  assert.equal(q.shots[1].actors[1].water.frame,b.water.frame+8)
  assert.equal(q.shots[1].actors[1].water.size,'large')
  assert.equal(q.director.contacts[1].frame,b.water.frame+8)
  b.water.ripple.locked=true
  assert.throws(()=>reviseStage(p),{code:'LOCKED'})
  assert.equal(b.water.size,'normal')
  const paused=q.shots[1].actors[1]
  const hold=paused.clips.find(c=>c.type==='idle')
  for(let f=hold.start;f<hold.end;f++){
    const pose=actorPose(q.shots[1],paused,f)
    assert.ok(pose.x+216*pose.scale<=532,'pause stays on the bank')
  }
})

test('Unsupported seats and casting stop before creating a stage',()=>{
  assert.throws(()=>compileStage({guests:5,hosts:2},'x'),{code:'SEAT_CAPACITY'})
  assert.throws(()=>compileStage({guests:2,seats:{'guest-a':0,'guest-b':0}},'x'),{code:'SEAT_CONFLICT'})
  assert.throws(()=>compileStage({enterOrder:['unknown']},'x'),{code:'ROLE_MISMATCH'})
})

test('Dry lookout portrait and pier use different shots. Each frame can be evaluated in isolation.',()=>{
  const p=compileStage({destination:'lookout',guests:3,closeup:'guest-b'},'lookout')
  assert.equal(p.director.contacts.length,0)
  assert.deepEqual(p.shots.map(s=>s.background),['jungle','lookout','lookout'])
  assert.ok(p.shots[2].camera.zoom>2)
  const q=compileStage({show:'harbor',pierAction:'wave'},'pier')
  assert.deepEqual(q.shots.map(s=>s.background),['pier','tower'])
  assert.equal(q.shots[0].actors[0].clips.at(-1).type,'wave')
  const c=createCanvas(320,180),ctx=c.getContext('2d')
  for(const film of [p,q,compileStage({},'pool')]){
    validate(film)
    film.width=c.width
    film.height=c.height
    const paint=frame=>{draw(ctx,film,frame);return c.toBuffer('image/png')}
    const start=paint(0)
    const end=paint(film.sheetDuration-1)
    assert.ok(!start.equals(end))
    assert.ok(start.equals(paint(0)))
  }
})

test('A small guest pausing for a passing guest keeps its waterline and ripple inside the spring',()=>{
  for(const duration of [12,14,16,20]) {
    const p=compileStage({guests:2,hosts:0,duration,pause:'guest-a',sitOrder:['guest-b','guest-a']},'pause')
    const s=p.shots[1],a=s.actors.find(i=>i.role==='guest-a')
    const idle=a.clips.find(c=>c.type==='idle')
    for(let frame=idle.start;frame<idle.end;frame++) {
      const pose=actorPose(s,a,frame)
      for(const y of [pose.y-122*pose.scale,pose.y+40*pose.scale]){
        const x=pose.x-235*pose.scale
        assert.ok(((x-1255)/723)**2+((y-781)/231)**2<=1,'ripples cannot reach across the shore')
      }
    }
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {placement,audioPatch} from '../apps/editor/src/timeline-trim.mjs'
import {pose,actionTiming} from './visual.mjs'
import {applyPlan} from './plan.mjs'
import {validate} from './storage.mjs'

function fixture(extra={}){
  const item={id:'walk',name:'walk',start:6,end:54,sourceDuration:24,travel:100,...extra}
  const actor={id:'tavi',kind:'tavi',x:200,y:900,clips:[item]}
  return {item,actor,shot:{id:'shot',actors:[actor],duration:96},fps:24}
}
test('trimming fit and loop preserves fractional cursor, walk and stage position on retained frames',()=>{
  for(const spec of [{timing:'fit'},{repeat:2},{repeat:true,speed:1.25,trimStart:2,trimEnd:4}]){
    const d=fixture(spec), original=structuredClone(d.actor)
    Object.assign(d.item,placement({...d,edge:'start',delta:7}))
    Object.assign(d.item,placement({...d,edge:'end',delta:-13}))
    assert.equal(d.item.start,13)
    assert.equal(d.item.end,41)
    for(let f=13;f<41;f++){
      const before=pose(original,f), after=pose(d.actor,f)
      assert.ok(Math.abs(before.x-after.x)<1e-7)
      assert.equal(after.arm,before.arm)
      assert.equal(actionTiming(original.clips[0],f).local,actionTiming(d.item,f).local)
    }
    Object.assign(d.item,placement({...d,edge:'start',delta:-30}))
    assert.equal(d.item.start,6)
    assert.equal(d.item.sourceOffset,0)
  }
})
test('trim respects locks, joins, neighbor ranges, one-frame minimum and shot duration',()=>{
  const d=fixture({repeat:2})
  assert.equal(placement({...d,edge:'end',delta:99}).end,96)
  assert.equal(placement({...d,edge:'end',delta:-99}).end,7)
  const next={id:'turn',start:54,end:76,bridge:6}
  d.actor.clips.push(next)
  const trim=delta=>placement({...d,edge:'end',delta})
  assert.throws(()=>trim(-6),/join/)
  assert.throws(()=>trim(6),/occupies/)
  delete next.bridge
  d.item.locked=true
  assert.throws(()=>trim(-6),/Unlock/)
  delete d.item.locked
  d.item.keys=[{frame:2,arm:5,locked:true}]
  assert.throws(()=>trim(-6),/protected/)
})
test('v1 plan and project validation preserve offsets and reject invalid values',()=>{
  const d=fixture({timing:'fit'})
  Object.assign(d.item,placement({...d,edge:'start',delta:7}))
  const p={id:'demo',name:'Example',width:1920,height:1080,fps:24,shots:[d.shot],audio:[]}
  const plan={version:1,replace:true,shots:[d.shot]}
  const restored=applyPlan(validate(p),plan)
  assert.equal(restored.shots[0].actors[0].clips[0].sourceOffset,3.5)
  assert.equal(restored.shots[0].actors[0].clips[0].travelOffset,d.item.travelOffset)
  d.item.sourceOffset=-1
  assert.throws(()=>applyPlan(restored,plan),/offset/)
  assert.throws(()=>validate(p),/offset/)
  d.item.sourceOffset=1
  d.item.travelOffset='45'
  assert.throws(()=>applyPlan(restored,plan),/offset/)
  assert.throws(()=>validate(p),/offset/)
})
test('audio trim preserves speed, manual shapes and untampered cue-local direction',()=>{
  const cue={bus:'dialogue',duration:48,start:20,trim:.25,speed:1.5,mouth:[{frame:10,shape:'F',manual:true}],
    acting:[{type:'blink',start:8,end:14,manual:true}],overrides:[{start:8,end:9,shape:'A',manual:true}]}
  const d={item:cue,fps:24,total:192,edge:'start'}
  const patch=placement({...d,delta:6})
  assert.deepEqual(patch,{start:26,duration:42,trim:.625})
  const meta={duration:60,mouth:[{frame:4,shape:'C'},{frame:11,shape:'E'}]}
  const updated=audioPatch(cue,patch,meta)
  assert.equal(updated.mouth.length,2)
  assert.equal(updated.mouth[0].shape,'F')
  assert.equal(updated.mouth[0].frame,4)
  assert.equal(updated.acting[0].start,2)
  assert.equal(updated.overrides[0].start,2)
  assert.equal(cue.acting[0].start,8)
  assert.throws(()=>audioPatch(cue,patch,{duration:39}),/ends too early/)
  assert.throws(()=>placement({...d,delta:12}),/manual/)
  cue.acting[0].locked=true
  assert.throws(()=>placement({...d,delta:2}),/locked/)
})

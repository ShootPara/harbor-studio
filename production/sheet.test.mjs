import {test} from "node:test"
import assert from "node:assert/strict"
import {applyPlan,fillSheet,formatTime,parseTime,sheetTable,parseSheetTable} from "./plan.mjs"

test("42s and 3s sheets, mixed intervals, authored ranges and shortening conflicts",()=>{
  const first=fillSheet([],42*24,10*24)
  assert.deepEqual(first.map(r=>r.end),[240,480,720,960,1008])
  assert.equal(fillSheet([],42*24,5*24).length,9)
  assert.equal(fillSheet([],3*24,10*24).length,1)
  first[1].direction="Hold Tavi’s gaze"
  const next=fillSheet(first,42*24,5*24)
  assert.equal(next.length,8)
  assert.deepEqual(next[2],first[1])
  assert.throws(()=>fillSheet(next,15*24,5*24),/Hold Tavi/)
  assert.equal(next[2].id,first[1].id)
})
test("frame parsing and direction exchange preserve multiline text and stable IDs",()=>{
  for(const fps of [12,24,30,60,120]) for(const n of [0,1,19,240,801,150000,3000011])
    assert.equal(parseTime(formatTime(n,fps),fps),n)
  assert.equal(parseTime("24f",24),24)
  assert.equal(parseTime("01:21",24),81*24)
  assert.throws(()=>parseTime("00:15:24",24),/frame/)
  const rows=fillSheet([],1008,240)
  rows[2].direction='Tavi says, "Here"\nThen points.\tHold!'
  assert.deepEqual(parseSheetTable(sheetTable(rows,24),24),rows)
  assert.equal(parseSheetTable('start,end,direction\n0,2,"Walk, then turn"',24)[0].direction,"Walk, then turn")
})
test("sparse actor merge, plan omissions, manual retime, collision and reference validation",()=>{
  const p={id:"test",fps:24,shots:[{id:"intro",duration:96,actors:[{id:"artist",kind:"tavi",keys:[],clips:[]}]}],audio:[]}
  const update=actors=>({version:1,shots:[{id:"intro",actors}]})
  const clip=patch=>update([{id:"artist",clips:[{id:"a",name:"walk",start:0,end:48,...patch}]}])
  const made=applyPlan(p,clip({}))
  assert.equal(p.shots[0].actors[0].clips.length,0)
  made.shots[0].actors[0].clips[0].end=42
  assert.throws(()=>applyPlan(made,clip({end:52})),/manual/)
  const merged=applyPlan(made,update([{id:"artist",view:"right"}]))
  assert.equal(merged.shots[0].actors[0].clips[0].end,42)
  assert.equal(applyPlan(made,clip({end:52,acceptManual:true})).shots[0].actors[0].clips[0].end,52)
  assert.throws(()=>applyPlan(p,update([{id:"artist",view:"unknown"}])),/view/)
  assert.throws(()=>applyPlan(p,update([{id:"artist"},{id:"artist"}])),/repeated/)
  assert.throws(()=>applyPlan(p,clip({actionId:"unknown"})),/action/)
  assert.throws(()=>applyPlan(made,update([{id:"artist",clips:[{id:"b",start:30,end:50}]}])),/Overlapping/)
  assert.throws(()=>applyPlan(p,{version:1,sheet:[{id:"a",start:0,end:40},{id:"b",start:20,end:60}]}),/Overlaps/)
  assert.throws(()=>applyPlan(p,{version:1,fps:60}),/frame rates/)
  p.shots[0].actors[0].keys=[{frame:4,arm:32,manual:true}]
  const pose=keys=>update([{id:"artist",keys}])
  const retained=applyPlan(p,pose([{frame:8,view:"left"}]))
  assert.equal(retained.shots[0].actors[0].keys.length,2)
  assert.throws(()=>applyPlan(p,pose([{frame:4,arm:90}])),/manual/)
  assert.equal(applyPlan(p,pose([{frame:4,arm:90,acceptManual:true}])).shots[0].actors[0].keys[0].arm,90)
})

test("clip channels preserve independent same-frame curves and resolve reusable action data",()=>{
  const p={fps:24,shots:[{id:"s",duration:20,actors:[{id:"a",kind:"tavi"}]}]}
  const keys=[{frame:0,arm:102,curve:"linear"},{frame:0,head:20,curve:"smooth"}]
  const action={id:"point",name:"Point hand",type:"custom",duration:10,keys}
  const ref={id:"play",start:0,end:10,actionId:"point"}
  const patch=clip=>({version:1,shots:[{id:"s",actors:[{id:"a",clips:[clip]}]}]})
  const made=applyPlan(p,{...patch(ref),actions:[action]})
  const first=p=>p.shots[0].actors[0].clips[0]
  assert.deepEqual(first(made).keys,keys)
  assert.equal(first(made).sourceDuration,10)
  const again=applyPlan(p,{version:1,replace:true,shots:made.shots,actions:made.actions})
  assert.deepEqual(first(again).keys,keys)
  const change=applyPlan(again,patch({id:"play",keys:[{frame:0,head:4}]}))
  assert.deepEqual(first(change).keys,[keys[0],{frame:0,head:4}])
  assert.throws(()=>applyPlan(change,patch({...ref,keys:[...keys,keys[0]]})),/Repeated arm/)
})

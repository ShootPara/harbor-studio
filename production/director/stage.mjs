// Director v1. This compiler accepts resolved, structured choices, never prose.
// Its outputs are ordinary shot-local keys, independent clips and actor instances.
const fps=24
const names=['Caju','Mel','Iara','Bento','Pitanga','Pingo']
const roleAt=(i,kind='guest')=>kind+'-'+String.fromCharCode(97+i)
const seq=n=>Array.from({length:n},(_,i)=>i)
const bad=(message,code='DIRECTOR_INVALID',context={})=>{
  throw Object.assign(new Error(message),{code,context})
}
function range(x,lo,hi,name,integer=false){
  if(!Number.isFinite(x)||x<lo||x>hi||integer&&!Number.isInteger(x))
    bad(name+' must be '+(integer?'a whole number ':'')+'between '+lo+' and '+hi+'.')
  return x
}
function rolesOf(list,n,possible){
  if(!Array.isArray(list)||list.length!==n||new Set(list).size!==n||
    list.some(x=>typeof x!=='string'||!/^[a-zA-Z][a-zA-Z0-9_.-]{0,49}$/.test(x)||x==='last'||
      (possible?!possible.includes(x):x.startsWith('host-'))))
    bad('Supply each guest role exactly once, such as guest-a and guest-b.','ROLE_MISMATCH')
  return list
}
const camera=(zoom=1,x=0,y=0)=>({x,y,zoom,keys:[]})
const shot=(id,name,duration,background,cam=camera())=>({id,name,duration,background,camera:cam,actors:[]})
const key=(frame,values)=>({frame,...values,generated:true})
function clip(a,type,start,end,rest={}){
  if(end<=start)return
  a.clips.push({id:a.id+'-'+type+'-'+start,type,name:type,start,end,keys:[],generated:true,...rest})
}
function finish(project){
  let t=0
  project.sheet=project.shots.map(s=>{
    const start=t
    t+=s.duration
    return {id:'beat-'+s.id,start,end:t,direction:s.name,shotId:s.id}
  })
  project.sheetDuration=t
  project.director.contacts.sort((a,b)=>a.frame-b.frame)
  project.director.steps.sort((a,b)=>a.shotId.localeCompare(b.shotId)||a.frame-b.frame)
  return project
}
function harbor(p,total,spec) {
  const signal=spec.lighthouse!==false, action=spec.pierAction??'point'
  if(!['point','wave','nod','idle'].includes(action))bad('Select point, wave, nod or idle at the pier.','MISSING_ACTION')
  const duration=signal?Math.round(total*.62):total
  const pier=shot('pier','Tavi · '+action,duration,'pier',camera(spec.zoom||1))
  const a={id:'pier-tavi',role:'tavi',kind:'tavi',name:'Tavi',x:256,y:940,scale:.93,view:'right',keys:[],clips:[],cels:[],attach:[]}
  const stop=Math.min(duration-34,Math.round(Math.min(6*fps,total*.37)))
  pier.finitePier=true
  const strides=5, travel=1040
  clip(a,'walk',0,stop,{repeat:strides,sourceDuration:24,stride:travel/strides/(2*a.scale),travel})
  clip(a,action,stop,duration,{repeat:action==='idle'})
  for(let n=0;n<2*strides;n++)
    p.director.steps.push({role:a.role,actorId:a.id,shotId:pier.id,frame:Math.round(stop*n/(2*strides))})
  pier.actors.push(a)
  p.shots.push(pier)
  if(signal)p.shots.push(shot('tower','The lighthouse',total-duration,'tower',{...camera(),keys:[key(0,{zoom:1}),key(total-duration-1,{zoom:1.08,curve:'smooth'})]}))
  return finish(p)
}

// One gait cycle advances STRIDE stage units at unit scale. This is also the
// distance used for the four independent contact arcs in the paint routine.
export const STRIDE=212
function footfalls(p,shot,a,start,end,x0,x1){
  const phase=x0/a.scale/STRIDE+a.phase
  const cycles=(x1-x0)/a.scale/STRIDE
  if(cycles<=0)return
  for(let i=Math.ceil(phase*2);i<(phase+cycles)*2;i++){
    const u=(i/2-phase)/cycles
    if(x0+(x1-x0)*u<30)continue
    p.director.steps.push({role:a.role,actorId:a.id,shotId:shot.id,frame:Math.min(end-1,Math.round(start+(end-start)*u))})
  }
}
function mark(a,sec,role,i,x,y,scale,phase){
  Object.assign(a,{id:sec.id+'-'+role,role,name:names[i],kind:'capybara',variant:i,
    x,y,scale,phase,view:'right',z:y,height:315,keys:[],clips:[],attach:[],cels:[]})
  sec.actors.push(a)
  return a
}
const split=(i,n)=>n<2?.5:i/(n-1)
function seatsFor(roles,sitOrder,seats={}){
  const n=roles.length, free=new Set(seq(n))
  if(!seats||typeof seats!=='object'||Array.isArray(seats))bad('Seats must map role IDs to seat numbers.')
  for(const [role,index] of Object.entries(seats)){
    if(!roles.includes(role)||!free.delete(index))bad('Choose a free seat for '+role+'.','SEAT_CONFLICT',{role,index})
  }
  const available=[...free].reverse()
  return new Map(sitOrder.map(role=>[role,Object.hasOwn(seats,role)?seats[role]:available.shift()]))
}
export function compileStage(input,id) {
  const spec=structuredClone(input??{})
  const total=Math.round(range(spec.duration??16,8,60,'Duration')*fps)
  const zoom=range(spec.zoom??1,1,1.14,'Zoom')
  const p={id,name:spec.name||(spec.show==='harbor'?'At the pier':'Morning at the spring'),
    width:1920,height:1080,fps,shots:[],audio:[],mix:{},notes:[],director:{version:1,spec,contacts:[],steps:[]}}
  if(spec.show==='harbor')return harbor(p,total,spec)
  if(spec.show!=null&&spec.show!=='spring')bad('Select the spring or harbor collection.','SHOW_UNAVAILABLE')
  const dest=spec.destination??'spring', wet=dest==='spring'
  if(!wet&&dest!=='lookout')bad('Choose spring or lookout.','SET_UNAVAILABLE')
  const n=range(spec.guests??spec.roles?.length??4,1,6,'Guests',true)
  const m=range(spec.hosts??(wet?Math.min(2,6-n):0),0,6,'Hosts',true)
  const capacity=6
  if(m+n>capacity)bad('Only '+(capacity-m)+' guest seats available at '+dest+'. Reduce the party or select another set.',
    'SEAT_CAPACITY',{beatId:'arrive',destination:dest,missing:n+m-capacity,available:capacity-m})
  const roles=rolesOf(spec.roles??seq(n).map(i=>roleAt(i)),n)
  const enterOrder=rolesOf(spec.enterOrder??roles,n,roles)
  const sitOrder=rolesOf(spec.sitOrder??enterOrder,n,roles)
  const seats=seatsFor(roles,sitOrder,spec.seats)
  const spacing=range(spec.spacing??366,320,425,'Spacing')
  const phase=range(spec.phase??0,0,1,'Phase')
  const ridge=spec.path==='ridge'
  if(spec.path!=null&&!ridge&&spec.path!=='bank')bad('Choose the bank or ridge approach.','PATH_UNAVAILABLE')
  const hostRoles=seq(m).map(i=>roleAt(i,'host'))
  if(spec.pause&&!roles.includes(spec.pause))bad('Choose an arriving role for the pause.','ROLE_MISMATCH')
  if(spec.closeup&&![...roles,...hostRoles].includes(spec.closeup))bad('Choose a cast member for the close-up.','ROLE_MISMATCH')
  const intro=Math.round(total*.325), portrait=spec.closeup?Math.round(total*.19):0
  const length=total-intro-portrait
  const trainGap=Math.min(spacing,1440/Math.max(1,n-1))
  const laneGap=Math.min(330,trainGap)
  const lane=(role,i)=>ridge?(i%2?45:-20):Math.sin(i*4.7)*14
  const sizes=[.75,1,.88,.94,.87,.95]
  const jungle=shot('trail','Out of the jungle',intro,'jungle',{
    ...camera(),keys:[key(0,{x:-75,zoom:1.1,y:38,curve:'smooth'}),key(intro-1,{x:0,zoom:1,y:0})]})
  const basin=shot('arrival',wet?'Into the hot spring':'At the lookout',length,dest,camera(zoom,0,(zoom-1)*420))
  basin.steam=wet&&spec.steam!==false
  p.shots.push(jungle,basin)
  const waterBase=wet?898:854
  const frontLow=wet?(n<3?905:745):416,frontHigh=wet?(n<3?1480:1610):1510
  const audienceGap=(frontHigh-frontLow)/Math.max(1,n-1)
  const factor=Math.min(.71,audienceGap/473)
  for(const [i,role] of hostRoles.entries()){
    const x=wet?970+split(i,m)*514:465+split(i,m)*1000
    const a=mark({},basin,role,n+i,x,(wet?692:614)+16*Math.sin(i*3.8),
      Math.min(.59,650/Math.max(1,m-1)/452)*sizes[n+i],phase+i*.177)
    a.view='left'
    a.seated=true
    a.submerged=wet
    a.seat='rear-'+i
    clip(a,'idle',0,length,{repeat:true})
  }
  for(const [i,role] of enterOrder.entries()){
    const v=roles.indexOf(role)
    const y=795+lane(role,i), scale=Math.min(.83,trainGap/482)*sizes[v]
    const endX=960+(n-1)*trainGap/2-i*trainGap
    const startX=-55-i*trainGap
    const a=mark({},jungle,role,v,startX,y,scale,phase+i*.274)
    a.keys=[key(0,{x:startX}),key(intro-1,{x:endX})]
    clip(a,'walk',0,intro,{repeat:true})
    footfalls(p,jungle,a,0,intro,startX,endX)
    const slot=seats.get(role), seatX=frontLow+split(slot,n)*(frontHigh-frontLow)
    const seatY=waterBase+(slot%2?-31:5)
    const beginX=210-i*laneGap
    // Keep a small party moving together. In particular a passing guest needs
    // time to wade across the pool at a walk before assuming the far seat.
    const contact=Math.round(length*(.10+.36*(n===1?.3:i/Math.max(wet?3:2,n-1))))
    const sit=Math.round(length*(.56+.17*split(sitOrder.indexOf(role),n)))
    const done=sit+Math.max(10,Math.round(length*.097))
    const passing=seats.get(role)<n-i-1
    const overtakes=slot>n-i-1
    const coastY=!wet?seatY:(passing?865:overtakes?767:791)+lane(role,i)
    const guestScale=factor*sizes[v]
    const offset=a.phase+(endX/scale-beginX/guestScale)/STRIDE
    const b=mark({},basin,role,v,beginX,coastY,guestScale,offset)
    b.seat='front-'+slot
    b.z=seatY
    const hold=spec.pause===role?Math.max(6,Math.round(length*.11)):0
    // The paused wader must fit entirely inside the pool, including the
    // expanding ring. Use the ellipse at the outer limits of the contact band.
    const dy=Math.max(Math.abs(coastY-781-122*guestScale),Math.abs(coastY-781+40*guestScale))
    const rim=1255-723*Math.sqrt(Math.max(0,1-(dy/231)**2))
    const edge=wet?(hold?Math.min(seatX,Math.ceil(rim+236*guestScale)):600):360
    b.keys=[key(0,{x:beginX,y:coastY}),key(contact,{x:edge,y:coastY})]
    if(hold)b.keys.push(key(contact+hold,{x:edge,y:coastY,head:2}))
    if(passing){
      // Leave a clear upper lane when a later guest needs to pass a paused one.
      const crossing=contact+hold+Math.round((sit-contact-hold)*.28)
      b.keys.push(key(crossing,{x:edge+(seatX-edge)*.47,y:seatY+41}))
    }else if(overtakes) {
      const crossing=contact+hold+Math.round((sit-contact-hold)*.5)
      b.keys.push(key(crossing,{x:edge+(seatX-edge)*.5,y:coastY+23}))
    }
    b.keys.push(key(sit,{x:seatX,y:seatY}))
    clip(b,'walk',0,contact,{repeat:true})
    clip(b,'idle',contact,contact+hold,{repeat:true})
    clip(b,wet?'wade':'walk',contact+hold,sit,{repeat:true})
    clip(b,'sit',sit,done)
    clip(b,'rest',done,length,{repeat:true})
    footfalls(p,basin,b,0,contact,beginX,edge)
    if(!wet)footfalls(p,basin,b,contact+hold,sit,edge,seatX)
    if(wet){
      b.water={frame:contact,size:'normal',ripple:{offset:0},splash:{offset:0}}
      p.director.contacts.push({role,actorId:b.id,shotId:basin.id,frame:contact,size:'normal'})
    }
  }
  if(portrait) {
    const target=basin.actors.find(a=>a.role===spec.closeup)
    const end=target.keys.at(-1)??target
    const close=shot('portrait',target.name+' · close-up',portrait,dest,camera(Math.min(3.6,1.86/target.scale),end.x-960,end.y-540-191*target.scale))
    close.steam=basin.steam
    for(const prev of basin.actors){
      const pos=prev.keys.at(-1)??prev
      const a=mark({},close,prev.role,prev.variant,pos.x,pos.y,prev.scale,prev.phase)
      Object.assign(a,{view:prev.view,seat:prev.seat,submerged:wet,seated:true,z:prev.z,timeOffset:length})
      clip(a,'idle',0,portrait,{repeat:true})
    }
    p.shots.push(close)
  }
  return finish(p)
}

// Update only one generated performance. All art and audio links use the same
// shot-local marker. The caller retimes linked audio before the atomic commit.
export function reviseStage(project,{role='last',delay=0,size:requestedSize}={delay:8,size:'large'}){
  const p=structuredClone(project)
  const events=p.director?.contacts??[]
  const all=p.shots.flatMap(shot=>shot.actors.filter(a=>a.water).map(actor=>({shot,actor})))
  const sorted=all.sort((a,b)=>b.actor.water.frame-a.actor.water.frame)
  const entry=role==='last'?sorted[0]:sorted.find(({actor})=>actor.role===role)
  if(!entry||role==='last'&&sorted[1]?.actor.water.frame===entry.actor.water.frame)
    bad('Choose one unambiguous water entry.','ROLE_MISMATCH')
  const {shot:s,actor:a}=entry
  const event=events.find(c=>c.actorId===a.id&&c.shotId===s.id)??events.find(c=>c.role===a.role)
  if(!event)bad('Refresh the contact links for '+a.name+'.','MISSING_CONTACT')
  const frame=a.water.frame,newFrame=frame+delay
  const size=requestedSize??a.water.size
  if(!['normal','large'].includes(size))bad('Select a normal or large splash.')
  range(delay,0,s.duration,'Delay',true)
  const protectedItem=x=>x?.locked||x?.manual||x?.mode==='locked'
  const locked=[a,s,event,a.water,a.water.ripple,a.water.splash,...a.keys,...a.clips].some(protectedItem)
  if(locked)bad('Keep the protected performance or release the locked contact first.','LOCKED')
  const approach=a.clips.find(c=>c.type==='walk'&&c.end===frame)
  const rest=a.clips.find(c=>c.type==='rest')
  const contact=a.keys.find(k=>k.frame===frame)
  if(!approach||!rest||!contact||a.keys.some(k=>!k.generated)||a.clips.some(c=>!c.generated)||
     a.cels?.some(c=>c.end>frame&&c.start<rest.start+delay))
    bad('Review manual changes to '+a.name+' before delaying this entry.','MANUAL_CONFLICT')
  if(rest.start+delay>=rest.end)bad('Leave enough frames to settle before the cut.','TIMING_CONFLICT')
  const hold=a.clips.find(c=>c.type==='idle'&&c.end===approach.start)
  function shiftFrom(resume,firstStep){
    for(const k of a.keys)if(k.frame>=resume)k.frame+=delay
    for(const c of a.clips)if(c.start>=resume){c.start+=delay;if(c!==rest)c.end+=delay}
    for(const c of p.director.steps||[])if(c.role===a.role&&c.shotId===s.id&&c.frame>=firstStep)c.frame+=delay
  }
  if(delay&&hold){
    // Extend the existing bank hold. A second split would cut the short
    // approach backwards and create overlapping holds.
    shiftFrom(hold.end,hold.end)
    hold.end+=delay
  }else if(delay){
    // Both toes and the shadow must be on shore while the guest hesitates.
    // The ellipse starts at x=532. Keep the original approach speed on either side.
    const origin=a.keys[0]
    const bank=532-216*a.scale
    const lead=Math.min(frame-1,Math.max(5,Math.ceil((contact.x-bank)*frame/(contact.x-origin.x))))
    const anchor=frame-lead
    const x=contact.x-(contact.x-origin.x)*lead/frame
    const y=contact.y-(contact.y-origin.y)*lead/frame
    shiftFrom(frame,anchor)
    approach.end=anchor
    a.keys.push(key(anchor,{x,y,head:0}),key(anchor+delay,{x,y,head:-8}),key(newFrame-1,{x:contact.x-(contact.x-x)/lead,y,head:0}))
    a.keys.sort((a,b)=>a.frame-b.frame)
    clip(a,'idle',anchor,anchor+delay,{repeat:true})
    clip(a,'walk',anchor+delay,newFrame,{repeat:true})
    a.clips.sort((a,b)=>a.start-b.start)
  }
  for(const fx of [a.water.ripple,a.water.splash]){
    if(fx?.detached||fx?.mode==='detached')fx.frame??=frame+(fx.offset??0)
  }
  Object.assign(event,{frame:newFrame,size,actorId:a.id,shotId:s.id})
  Object.assign(a.water,{frame:newFrame,size})
  return p
}

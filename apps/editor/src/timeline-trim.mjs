import {actionTiming, joinInterval} from '../../../production/visual.mjs'

// Endpoints are exclusive. Work on copies until the host accepts a single edit.
// A drag changes visibility at the existing playback rate, including subframes.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
function requireEdit(condition,message) {
  if(!condition)throw Error(message)
}

export function placement({item,actor,shot,total,fps,edge,delta}) {
  requireEdit(Number.isSafeInteger(delta),'Choose a whole-frame trim.')
  requireEdit(!item.locked&&!actor?.locked&&!shot?.locked,'Unlock this item before trimming it.')
  const left=edge==='start'
  let start=item.start, end=actor?item.end:start+item.duration
  const limit=shot?.duration??total
  const timing=actor?actionTiming(item,start,fps):null
  const available=actor? (item.sourceOffset??0)/timing.speed : (item.trim??0)*fps/(item.speed||1)
  if(left){
    const first=Math.max(0,start-Math.floor(available+1e-7))
    start=clamp(start+delta,first,end-1)
  } else {
    // Older non-looping actions can hold a final pose. Permit shortening
    // their existing hold while respecting the original source boundary.
    const span=actor
      ? (item.repeat?Infinity:Math.ceil((timing.playable-(item.sourceOffset??0))/timing.speed-1e-7))
      : (item.seconds?Math.ceil(item.seconds*fps-1e-7):Infinity)
    const last=Math.min(limit,Math.max(end,start+span))
    requireEdit(last>start,'Move this event inside the shot first.')
    end=clamp(end+delta,start+1,last)
  }
  if(start===item.start&&end===(actor?item.end:item.start+item.duration))return null
  if(!actor) {
    const frames=start-item.start
    if(item.bus==='dialogue'){
      const affected=[...(item.acting||[]),...(item.overrides||[]),...(item.mouth||[])]
      requireEdit(!affected.some(k=>k.locked&&(frames!==0||(k.end??k.frame+1)>end-start)),
        'Review locked speech or acting keys in Record before trimming.')
      requireEdit(!frames||(!affected.some(k=>k.manual&&(k.start??k.frame)<frames)&&
        !item.overrides?.some(k=>k.start<frames)),
        'This would remove a manual correction. Move it in Record first.')
    }
    return {start,duration:end-start,trim:Math.max(0,(item.trim||0)+frames*(item.speed||1)/fps)}
  }
  const siblings=actor.clips.filter(c=>c!==item)
  requireEdit(!siblings.some(c=>!c.muted&&c.start<end&&start<c.end),
    'Another action occupies those frames. Trim it first.')
  requireEdit(![...(item.keys||[]),...(item.cels||[])].some(k=>k.locked),
    'Unlock the protected action keys or drawings before trimming.')
  const next={...item,start,end}
  for(const c of actor.clips){
    if(!c.bridge)continue
    const old=joinInterval(actor.clips,c), changed=joinInterval([...siblings,next],c===item?next:c)
    if(c!==item&&old?.left!==item&&changed?.left!==next)continue
    requireEdit((old?.left?.id===changed?.left?.id)&&old?.start===changed?.start&&old?.end===changed?.end,
      'This edge belongs to a join. Open the action and edit the join first.')
  }
  const frames=start-item.start
  const step=(item.travel||0)/timing.span
  const patch={
    start,end,timing:'speed',speed:timing.speed,sourceDuration:timing.duration,
    sourceOffset:Math.max(0,(item.sourceOffset||0)+frames*timing.speed)
  }
  if(step){
    patch.travel=step*(end-start)
    patch.travelOffset=(item.travelOffset||0)+step*frames
  }
  return patch
}

export function audioPatch(cue,patch,meta){
  requireEdit(meta.duration>=patch.duration,'This take ends too early. Shorten the event or choose another take.')
  const result={...meta,...patch,mouth:[]}
  if(cue.bus!=='dialogue')return result
  const shift=cue.start-patch.start
  const keep=(cue.mouth||[]).filter(k=>k.manual||k.locked).map(k=>({...k,frame:k.frame+shift}))
  const occupied=new Set(keep.map(k=>k.frame))
  result.mouth=[...keep,...(meta.mouth||[]).filter(k=>k.frame<patch.duration&&!occupied.has(k.frame))].sort((a,b)=>a.frame-b.frame)
  for(const list of ['overrides','acting']) if(cue[list]){
    result[list]=cue[list].filter(k=>k.end+shift>0).map(k=>({...k,start:Math.max(0,k.start+shift),end:k.end+shift}))
  }
  result.reviewTiming=true
  return result
}

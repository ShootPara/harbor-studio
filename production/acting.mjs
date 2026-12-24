// One pure proposal function for both the director and command clients.
// Time is cue-local. Only generated keys wholly inside the selection can move.
const defaults=["blink","brow","nod"]
// Early practice files and imported plans can contain authored gestures
// without ownership flags. Only explicitly generated events are disposable.
export const keepGesture = e => !!(e.locked || e.manual || e.generated !== true)
export function acting(cue,fps,options={}) {
  const {channels=defaults,seed=0,frequency=1,amount=1,start=0,end=cue.duration,
    blinkFrames=Math.max(1,Math.round(.13*fps))}=options
  if(!Array.isArray(channels) || channels.some(ch=>!defaults.includes(ch)) ||
    !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 || start>=end || end>cue.duration ||
    !Number.isInteger(blinkFrames) || blinkFrames<1 || !Number.isInteger(fps) || fps<1 ||
    !Number.isFinite(frequency) || frequency<0 || frequency>5 || !Number.isFinite(amount) || amount<0 || amount>3)
    throw Error("Use cue-local acting frames and valid channel, frequency and amount settings.")
  const keep=(cue.acting||[]).filter(e=>keepGesture(e) || e.start<start || e.end>end ||
    channels.length && !channels.includes(e.type))
  const out=[...keep]
  const wave=cue.waveform||[]
  // Favor gaps for blinks, local energy maxima for brow and nod accents.
  function beat(t,halfWindow,type) {
    let best=t,score=-Infinity
    for(let i=0;i<wave.length;i++) {
      const frame=Math.round(i*cue.duration/wave.length)
      const distance=Math.abs(frame-t)
      if(distance>halfWindow) continue
      const w=(type==="blink"?-wave[i]:wave[i])-.15*distance/halfWindow
      if(w>score) {best=frame;score=w}
    }
    return best
  }
  if(frequency>0 && amount>0) for(const type of new Set(channels)) {
    let state=1
    for(const ch of [cue.id,cue.actorId,type,seed].join("|")) state=(Math.imul(31,state)+ch.charCodeAt(0))>>>0
    const variation=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)
    const spacing=({blink:3.6,brow:2.1,nod:2.8}[type]*fps)/frequency
    const length=type==="blink"?blinkFrames:Math.max(2,Math.round(fps*(type==="nod"?.52:.32)))
    const value=type==="blink"?1:type==="brow"?amount:Math.min(14,6*amount)
    const lead=type==="blink"?.72:type==="brow"?.24:.45
    for(let t=start+Math.min((end-start)*lead,fps*(lead+.4*variation()));t<end;t+=Math.max(length,spacing*(.7+.6*variation()))) {
      const target=beat(t,Math.max(1,.22*fps),type)
      const a=Math.max(start,Math.min(end-length,Math.round(target-length/2)))
      const b=Math.min(end,a+length)
      if(b<=a || out.some(e=>e.type===type && e.end>a && e.start<b)) continue
      out.push({id:[cue.id,type,a].join("-"),type,start:a,end:b,amount:value,generated:true,
        recipe:{version:1,seed,frequency,amount,blinkFrames}})
    }
  }
  return out.sort((a,b)=>a.start-b.start || a.type.localeCompare(b.type))
}

import './dialogue.css'
import { acting, keepGesture } from '../../../production/acting.mjs'
import { prepare, draw } from '../../../production/visual.mjs'

const id = () => crypto.randomUUID()
const format = (value,fps) => (value/fps).toFixed(2)+' s'
const positive = v => Number.isSafeInteger(v) && v>0
const fileURL = blob => new Promise((resolve,reject)=>{
  const reader = new FileReader()
  reader.onload=()=>resolve(reader.result)
  reader.onerror=()=>reject(reader.error)
  reader.readAsDataURL(blob)
})
const loadImage = src => new Promise((resolve,reject)=>{
  const img=new Image()
  img.onload=()=>resolve(img)
  img.onerror=()=>reject(Error('Preview image unavailable.'))
  img.src=src
})
function snapshot(cue){
  const {takes,...take}=cue
  return structuredClone(take)
}
export function mergeMouth(cue,keys,duration) {
  const manual=(cue.mouth||[]).filter(k=>k.manual||k.locked)
  return [...manual,...keys.filter(k=>k.frame<duration && !manual.some(m=>m.frame===k.frame))]
    .sort((a,b)=>a.frame-b.frame)
}

// Recording and provider results follow the same replacement contract. A
// replacement is already measured on its own playback clock, starting at zero.
export function adoptTake(cue,src,meta,fps,options={}) {
  if(cue.locked)throw Error('Unlock the cue before replacing this line.')
  if(!src || !positive(meta.duration))throw Error('Select a usable replacement first.')
  const takes=[...(cue.takes||[])]
  if(cue.src)takes.unshift(snapshot(cue))
  const {duration,seconds,waveform,analysis,analyzer}=meta
  const next={...cue,src,takes,duration,seconds,waveform,analysis,analyzer,trim:0,speed:1,
    mouth:mergeMouth(cue,meta.mouth||[],duration),acting:(cue.acting||[]).filter(keepGesture),
    reviewTiming:!!(cue.src && (cue.duration!==duration || cue.overrides?.length)),
    takeId:id(),origin:options.origin||'import',placeholder:!!options.placeholder}
  for(const field of ['model','provider','voiceId','voiceName','voiceSettings','transcript','final','approvedForFinal']) {
    if(options[field]==null)delete next[field]
    else next[field]=options[field]
  }
  if(next.actingSettings?.channels?.length){
    const {start,end,...recipe}=next.actingSettings
    next.acting=acting(next,fps,recipe)
  }
  for(const key of Object.keys(cue)) if(!(key in next))delete cue[key]
  return Object.assign(cue,next)
}
const ui = `
<section class="dialogue-work">
  <div class="row voice-nav"><button id="lineMode" aria-pressed="true">Script &amp; recording</button><button id="performMode" aria-pressed="false">Focus on timing</button><small id="activeLine"></small></div>
  <div class="voice-columns">
    <section class="voice-card stack">
      <div class="row"><label>Speaker<select id="speaker"></select></label>
      <label>Line in this shot<select id="lines"></select></label></div>
      <button id="convertReading" hidden>Change my voice with ElevenLabs…</button>
      <div id="reading" class="row" hidden><span id="readingState"></span><button id="approveReading" class="primary">Use in final</button></div>
      <label>Script<textarea id="script" rows="2" placeholder="Enter a line or improvise"></textarea></label>
      <label>Direction<input id="direction" placeholder="Delivery, emphasis or timing"></label>
      <div class="row">
        <label>Start frame<input id="in" type="number" min="0"></label>
        <label>Reserved frames<input id="reserve" type="number" min="1"></label>
        <span id="slot"></span>
      </div>
      <div class="row"><button id="listen">Play line</button><button id="prev">Audition</button>
        <select id="takes" aria-label="Take history"></select><button id="restore">Use take</button>
      </div>
    </section>
    <section class="voice-card stack">
      <div class="row"><label>Microphone<select id="device"><option value="">System default</option></select></label>
      <button id="enable" class="primary">Enable microphone</button></div>
      <div class="row">
        <div class="input-level" role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="100"><i></i></div>
        <span id="level">Off</span><span id="clock">0.00 s</span>
      </div>
      <button id="hold" disabled><i></i><span>Hold to record</span></button>
      <small>Hold here, or focus Record and hold Space or Enter. Release to save. Esc cancels.</small>
      <small>Earlier takes stay available. Audition one before choosing Use take.</small>
      <div id="pending" class="row" hidden>
        <button id="audition">Listen</button><button id="retry">Retry save</button>
        <button id="shorten">Trim to fit</button><button id="grow">Extend shot</button>
        <button id="discard">Discard</button>
      </div>
      <span id="voice-status" role="status"></span>
    </section>
  </div>
  <section class="voice-card stack">
    <div class="row">
      <b>Performance</b><small id="summary"></small><button id="analyze">Analyze take</button>
    </div>
    <div class="performance">
      <canvas id="face" width="320" height="180" aria-label="Actor preview"></canvas>
      <div>
        <canvas id="envelope" width="1000" height="104" aria-label="Waveform and mouth timing"></canvas>
        <div class="row"><input id="at" type="range" min="0" value="0" aria-label="Cue frame"><span id="time"></span></div>
        <div class="row">
          <label>From<input id="from" type="number" min="0"></label>
          <label>To, exclusive<input id="until" type="number" min="1"></label>
          <label>Shape<select id="shape"><option>X</option><option>A</option><option>B</option><option>C</option><option>D</option><option>E</option><option>F</option></select></label>
          <button id="correct">Hold mouth</button>
        </div>
      </div>
    </div>
    <details id="gestures">
      <summary>Acting and manual corrections</summary>
      <div class="row">
        <label><input type="checkbox" id="blink">Blink</label>
        <label><input type="checkbox" id="brow">Brow</label>
        <label><input type="checkbox" id="nod">Head</label>
        <label>Intensity<input type="number" id="amount" value="1" min="0" max="3" step=".1"></label>
        <label>Frequency<input type="number" id="frequency" value="1" min="0" max="5" step=".1"></label>
        <label>Seed<input type="number" id="seed" value="0" min="0"></label>
        <button id="generate">Regenerate</button><button id="clear">Clear generated</button>
      </div>
      <div class="row">
        <select id="gesture" aria-label="Manual action"><option value="blink">Blink</option><option value="brow">Brow</option><option value="nod">Nod</option></select>
        <label>Amount<input id="strength" type="number" value="1" min="-45" max="45" step=".5"></label>
        <button id="add">Add manual action</button>
        <small>Uses the frame range above. Zero holds still.</small>
      </div>
      <div id="events"></div>
    </details>
  </section>
  <div class="row voice-footer"><small id="review"></small>
    <button id="cancel">Cancel</button><button class="primary" id="accept">Save line</button>
  </div>
</section>`

export function record(options) {
  const {p,shot,actor,cue,commit,api,toast,modal,close}=options
  const revision=options.revision?.()
  if(cue?.locked){toast('Unlock the dialogue cue before editing.');return}
  const fps=p.fps
  const episodeStart=p.shots.slice(0,p.shots.indexOf(shot)).reduce((sum,s)=>sum+s.duration,0)
  const start=cue?.start ?? Math.max(0,Math.min(shot.duration-1,options.frame||0))
  const draft=cue ? structuredClone(cue) : {
    id:id(),name:'New dialogue',actorId:actor?.id,shotId:shot.id,bus:'dialogue',start,
    duration:Math.max(1,shot.duration-start),gain:1,trim:0,speed:1,placeholder:true
  }
  const budget=()=>draft.shotId ? shot.duration : p.shots.reduce((n,s)=>n+s.duration,0)
  draft.overrides ??=[]
  draft.acting ??=[]
  draft.takes ??=[]
  const base=modal('Dialogue  /  '+shot.name,ui)
  const panel=base.querySelector('.dialogue-work'), dialog=panel.closest('dialog')
  const $=selector=>panel.querySelector(selector)
  const n=selector=>Number($(selector).value)
  const status=message=>{
    $('#voice-status').textContent=message
    if(panel.classList.contains('timing-only'))$('#review').textContent=message
  }
  const alive=new AbortController()
  const {signal}=alive
  let stream,context,monitorId,player,cache,recorder,pending,playId
  let busy=false,closing=false,edited=false,restored=false
  const stopPlayback=()=>{cancelAnimationFrame(playId);player?.pause();player=null}
  function disconnect() {
    cancelAnimationFrame(monitorId)
    stream?.getTracks().forEach(t=>t.stop())
    stream=null
    context?.close().catch(()=>{})
    context=null
    $('#hold').disabled=true
    $('#enable').textContent='Enable microphone'
    $('#enable').classList.add('primary')
    $('#level').textContent='Off'
    $('.input-level i').style.width='0%'
  }
  function dispose(){
    if (closing) return
    closing=true
    alive.abort()
    stopCapture(true)
    disconnect()
    stopPlayback()
    observer.disconnect()
  }
  const observer=new MutationObserver(()=>{if(!panel.isConnected) dispose()})
  observer.observe(dialog||base,{childList:true,subtree:true})
  dialog?.addEventListener('close',()=>{if(!dialog.open)dispose()},{signal})
  function finish(){dispose();close()}
  $('#cancel').onclick=finish
  function lockUI(lock) {
    busy=lock
    panel.classList.toggle('working',busy)
    for (const element of panel.querySelectorAll('button,input,textarea,select'))
      if(lock && !element.disabled && element.id!=='hold'){element.dataset.blocked='true';element.disabled=true}
      else if(!lock && element.dataset.blocked){delete element.dataset.blocked;element.disabled=false}
    $('#hold').disabled=!stream || !!pending || busy && !recorder
  }
  const listener = (selector,handler) => $(selector).onclick=async()=>{
    if (busy || closing) return
    try {await handler()} catch(e){if(!closing)status(e.message)}
  }
  $('#speaker').add(new Option('Off screen',''))
  for(const a of shot.actors)$('#speaker').add(new Option(a.name,a.id))
  $('#speaker').value=draft.actorId||''
  $('#script').value=draft.text||''
  $('#direction').value=draft.direction||''
  $('#in').value=start
  $('#reserve').value=draft.reserved ?? draft.duration
  $('#reserve').max=budget()
  $('#in').max=budget()-1
  const lines=()=>{
    $('#lines').replaceChildren(new Option('New line',''))
    for(const c of p.audio.filter(c=>c.bus==='dialogue' && c.shotId===shot.id && (c.actorId||'')===$('#speaker').value))
      $('#lines').add(new Option(c.start+'f  '+(c.text||c.name),c.id))
    $('#lines').value=cue?.id||''
  }
  lines()
  $('#speaker').onchange=()=>{draft.actorId=$('#speaker').value||undefined;lines();preview()}
  $('#lines').onchange=()=>{
    if ((edited || pending) && !window.confirm('Discard unsaved changes to this line?')) {
      $('#lines').value=cue?.id||''
      return
    }
    const next=p.audio.find(c=>c.id===$('#lines').value)
    const actor=shot.actors.find(a=>a.id===$('#speaker').value)
    if(next?.locked){toast('Unlock the dialogue cue before editing.');$('#lines').value=cue?.id||'';return}
    dispose()
    record({...options,cue:next,actor})
  }
  panel.addEventListener('input',ev=>{if(!['lines','at','device','takes'].includes(ev.target.id))edited=true})
  const sync=()=>{
    draft.text=$('#script').value
    draft.name=draft.text.trim().slice(0,64)||draft.name
    draft.direction=$('#direction').value
    draft.start=n('#in')
    draft.reserved=n('#reserve')
    if (!draft.src) draft.duration=draft.reserved
  }
  const slot=()=>{
    sync()
    $('#slot').textContent=format(Math.max(0,budget()-draft.start),fps)+' left'
    preview()
  }
  $('#in').oninput=$('#reserve').oninput=slot

  function preview(){
    const canvas=$('#face')
    if(!cache) return
    const ctx=canvas.getContext('2d')
    const at=(draft.shotId ? episodeStart : 0) + draft.start + n('#at')
    ctx.save()
    try {
      ctx.scale(canvas.width/p.width,canvas.height/p.height)
      draw(ctx,{...p,audio:[...p.audio.filter(c=>c.id!==draft.id),draft]},Math.min(at,episodeStart+shot.duration-1),cache)
    } finally {ctx.restore()}
  }
  prepare(p,loadImage).then(res=>{if(!closing){cache=res;preview()}}).catch(()=>status('Preview image unavailable.'))
  function play(take,follow=false){
    if(player && !player.paused && player.src===take.src){stopPlayback();return}
    stopPlayback()
    if(!take.src) return status('This line has no recorded audio.')
    const current=player=new Audio(take.src)
    const trim=take.trim||0, speed=take.speed||1
    current.currentTime=trim
    current.playbackRate=speed
    current.preservesPitch=false
    const followTime=()=>{
      if (closing || player!==current || current.ended) return
      const frame=Math.max(0,Math.floor((current.currentTime-trim)*fps/speed))
      if(frame>=take.duration){stopPlayback();return}
      if(follow && frame!==n('#at')){ $('#at').value=frame;seek(false) }
      playId=requestAnimationFrame(followTime)
    }
    current.play().then(followTime).catch(()=>{if(player===current)status('This take could not be played.')})
  }
  listener('#listen',()=>play(draft,true))
  function focusTiming(on){
    panel.classList.toggle('timing-only',on)
    $('#lineMode').setAttribute('aria-pressed',String(!on))
    $('#performMode').setAttribute('aria-pressed',String(on))
    $('#activeLine').textContent=on?($('#speaker').selectedOptions[0]?.textContent+'   ·   '+($('#script').value||'New line')):''
    base.scrollTop=0
    if(on)seek(false)
  }
  listener('#performMode',()=>focusTiming(true))
  listener('#lineMode',()=>focusTiming(false))
  const prior=()=>draft.takes[n('#takes')]
  listener('#prev',()=>play(prior()))
  listener('#restore',()=>{
    const wanted=prior()
    if(!wanted?.src)throw Error('Choose a recorded take first.')
    sync()
    stopPlayback()
    draft.takes=draft.takes.filter(t=>t!==wanted)
    // Keep the live line's identity and manual performance, even in a copied shot.
    const timing=!!(draft.overrides?.length||draft.acting?.some(e=>e.manual||e.locked)||draft.duration!==wanted.duration)
    adoptTake(draft,wanted.src,{...wanted,mouth:(wanted.mouth||[]).filter(k=>!k.manual&&!k.locked)},fps,wanted)
    Object.assign(draft,{takeId:wanted.takeId||id(),trim:wanted.trim||0,speed:wanted.speed||1,reviewTiming:timing})
    restored=true
    edited=true
    refresh()
    status('Previous take selected. Check timing and save the line to use it.')
  })
  function seek(move=true) {
    const at=n('#at')
    $('#time').textContent=at+'f / '+draft.duration+'f'
    if(move){$('#from').value=at;$('#until').value=Math.min(draft.duration,at+2)}
    let shape='X'
    for (const m of draft.mouth||[]) if(m.frame<=at)shape=m.shape
    for (const m of draft.overrides) if(m.shape && !m.disabled && m.start<=at && at<m.end)shape=m.shape
    $('#shape').value=shape
    const c=$('#envelope'),g=c.getContext('2d')
    const {width:w,height:h}=c
    g.clearRect(0,0,w,h)
    const wave=draft.waveform||[]
    g.fillStyle='#69cebd'
    const unit=w/Math.max(wave.length,1)
    const max=Math.max(.01,...wave)
    wave.forEach((peak,i)=>g.fillRect(i*unit,34-30*peak/max,Math.ceil(unit),Math.max(1,60*peak/max)))
    const step=w/Math.max(1,draft.duration)
    g.font='bold 22px sans-serif'
    for(const [i,key] of (draft.mouth||[]).entries()){
      const end=draft.mouth[i+1]?.frame??draft.duration
      g.fillStyle=key.shape==='X'?'#354456':'#376979'
      g.fillRect(step*key.frame,70,Math.max(1,(end-key.frame)*step-2),32)
      if((end-key.frame)*step>17){g.fillStyle='#fafafa';g.fillText(key.shape,key.frame*step+2,95)}
    }
    for(const m of draft.overrides)if(!m.disabled && m.shape){
      g.fillStyle='#edbc65'
      g.fillRect(m.start*step,70,(m.end-m.start)*step,31)
      g.fillStyle='#17212b'
      g.fillText(m.shape,m.start*step+1,94)
    }
    g.fillStyle='#fff'
    g.fillRect(at*step,0,3,h)
    preview()
  }
  $('#at').oninput=()=>{stopPlayback();seek()}
  $('#envelope').onclick=e=>{
    $('#at').value=Math.floor(e.offsetX*draft.duration/e.currentTarget.clientWidth)
    $('#at').oninput()
  }
  listener('#convertReading',()=>{
    if(edited||pending||restored)throw Error('Save your edits and reopen the line before changing its voice.')
    if(options.revision?.()!==revision)throw Error('Reopen the current line first.')
    options.convertReading(cue)
  })
  listener('#approveReading',async()=>{
    if(edited||pending||restored)throw Error('Save your edits and reopen this line before approving the reading.')
    if(options.revision?.()!==revision)throw Error('Reopen the current line before approval.')
    stopPlayback()
    lockUI(true)
    try { await options.approveReading(cue) } finally {lockUI(false)}
  })
  function refresh(){
    slot()
    const reading=draft.origin==='synthetic'&&draft.provider==='openai'&&!!draft.src
    $('#convertReading').hidden=!options.convertReading||!draft.actorId||!draft.shotId||!draft.src||draft.placeholder||
      ['synthetic','conversion'].includes(draft.origin)
    $('#reading').hidden=!reading
    $('#readingState').textContent='OpenAI · '+(draft.voiceName||draft.voiceId||'Speech')+(draft.placeholder?' · Draft':' · Final')
    $('#approveReading').hidden=!draft.placeholder||!options.approveReading
    $('#takes').replaceChildren()
    for (const [i,t] of draft.takes.entries()) $('#takes').add(new Option('Take '+(draft.takes.length-i)+' · '+format(t.duration,fps),i))
    if(!draft.takes.length)$('#takes').add(new Option('No earlier takes',''))
    $('#prev').disabled=$('#restore').disabled=!draft.takes.length
    $('#analyze').disabled=$('#listen').disabled=!draft.src
    $('#summary').textContent=(draft.mouth?.length||0)+' mouth keys · '+draft.overrides.length+
      (draft.overrides.length===1?' correction':' corrections')
    $('#review').textContent=draft.overrides.some(e=>e.end>draft.duration)?'Review corrections past this take. They are inactive beyond its end.':draft.reviewTiming?'Retake changed timing. Check manual corrections.':''
    $('#at').max=Math.max(0,draft.duration-1)
    $('#from').max=$('#at').max
    $('#until').max=draft.duration
    events()
    seek()
  }
  const gestures=['blink','brow','nod']
  const defaults=draft.actingSettings??actor?.actingSettings??{}
  for(const k of gestures) $('#'+k).checked=defaults.channels?.includes(k)??false
  for(const k of ['amount','frequency','seed']) $('#'+k).value=defaults[k]??$('#'+k).value
  function settings(){
    return {channels:gestures.filter(k=>$('#'+k).checked),amount:n('#amount'),frequency:n('#frequency'),seed:n('#seed')}
  }
  function interval(){
    const start=n('#from'),end=n('#until')
    if(!positive(end) || !Number.isInteger(start) || start<0 || start>=end || end>draft.duration)throw Error('Choose a valid cue-local range.')
    return {start,end}
  }
  function changed(){
    edited=true
    $('#gestures').open=true
    refresh()
  }
  listener('#correct',()=>{
    draft.overrides.push({id:id(),manual:true,shape:$('#shape').value,...interval()})
    changed()
  })
  listener('#add',()=>{
    draft.acting.push({id:id(),manual:true,type:$('#gesture').value,amount:n('#strength'),...interval()})
    changed()
  })
  listener('#generate',()=>{
    const s=settings()
    if(!s.channels.length)throw Error('Enable at least one acting channel.')
    draft.acting=acting(draft,fps,s)
    draft.actingSettings=s
    changed()
  })
  listener('#clear',()=>{
    draft.acting=acting(draft,fps,{channels:[]})
    for(const c of gestures)$('#'+c).checked=false
    changed()
  })
  function events() {
    const items=$('#events')
    items.replaceChildren()
    for(const list of [draft.overrides,draft.acting]) for(const ev of list) {
      const row=document.createElement('div')
      row.className='row'
      const button=(name,fn)=>{
        const el=document.createElement('button')
        el.textContent=name
        el.onclick=()=>{try{fn()}catch(e){status(e.message)}}
        row.append(el)
      }
      button((ev.shape?'Mouth '+ev.shape:ev.type+' '+ev.amount)+'  ·  '+ev.start+'–'+ev.end+'f',()=>{
        $('#at').value=ev.start
        seek(false)
        $('#from').value=ev.start;$('#until').value=ev.end
        if(ev.shape)$('#shape').value=ev.shape
        if(ev.type){$('#gesture').value=ev.type;$('#strength').value=ev.amount}
      })
      if(!ev.locked)button('Use range',()=>{
        Object.assign(ev,interval(),{manual:true},ev.shape?{shape:$('#shape').value}:{amount:n('#strength')})
        changed()
      })
      button(ev.locked?'Unlock':'Lock',()=>{ev.locked=!ev.locked;changed()})
      if(!ev.locked){
        button(ev.disabled?'Enable':'Suppress',()=>{ev.disabled=!ev.disabled;ev.manual=true;changed()})
        button('Delete',()=>{list.splice(list.indexOf(ev),1);changed()})
      }
      items.append(row)
    }
  }

  listener('#analyze',async()=>{
    if(!draft.src)return
    lockUI(true)
    status('Analyzing the dry take…')
    try {
      const {duration,mouth,waveform,seconds,analyzer,analysis}=await api('analyze',{
        src:draft.src,fps,trim:draft.trim??0,speed:draft.speed??1
      })
      if(closing)return
      const applied=Math.min(duration,draft.duration)
      Object.assign(draft,{mouth:mergeMouth(draft,mouth,applied),waveform,seconds,analyzer,analysis})
      edited=true
      refresh()
      status('Mouth keys updated. Manual corrections are preserved.')
    } finally {lockUI(false)}
  })

  async function save(strategy){
    stopPlayback()
    sync()
    if(!Number.isInteger(draft.start) || draft.start<0 || draft.start>=budget() || !positive(draft.reserved))
      throw Error('Set a valid start and reservation in frames.')
    const updated=structuredClone(draft)
    updated.actingSettings=settings()
    if(!pending&&!restored)updated.reviewTiming=false
    if(pending) {
      const {meta,src}=pending
      if(!meta)throw Error('Retry the recording analysis first.')
      adoptTake(updated,src,meta,fps,{origin:'recording'})
    }
    const room=Math.min(updated.reserved,budget()-updated.start)
    if(updated.duration>room && !strategy){
      focusTiming(false)
      $('#pending').hidden=false
      for(const key of ['#audition','#retry','#discard'])$(key).hidden=!pending
      $('#shorten').hidden=false
      $('#grow').hidden=!updated.shotId
      throw Error('Take runs '+(updated.duration-room)+' frames over. Adjust the reservation, trim or extend the shot.')
    }
    if(strategy==='trim'){
      updated.duration=Math.min(updated.duration,room)
      updated.mouth=(updated.mouth||[]).filter(k=>k.frame<updated.duration || k.manual || k.locked)
    }
    if(strategy==='extend') updated.reserved=updated.duration
    if(pending && strategy==='trim' && updated.actingSettings.channels.length)
      updated.acting=acting(updated,fps,updated.actingSettings)
    const current=options.live?.()??p
    const owner=current.shots.find(s=>s.id===shot.id)
    const index=cue ? current.audio.findIndex(c=>c.id===cue.id) : current.audio.length
    if(current.id!==p.id || index<0 || !owner || options.revision?.()!==revision)
      throw Error('The project changed elsewhere. Reopen the current line before saving.')
    if(updated.actorId&&current.audio.some(c=>c.id!==updated.id&&c.shotId===updated.shotId&&c.actorId===updated.actorId&&c.bus==='dialogue'&&c.start<updated.start+updated.duration&&updated.start<c.start+c.duration))
      throw Error('This speaker already has a line here. Move the start or choose another speaker.')
    const original=current.audio[index],originalLength=owner.duration
    if(strategy==='extend')owner.duration=Math.max(originalLength,updated.start+updated.duration)
    current.audio[index]=updated
    lockUI(true)
    let ok=false
    try {
      ok=await commit(pending ? 'Record dialogue':'Edit dialogue')
      if(!ok)throw Error('Could not save. The previous take is unchanged. Retry when the project is available.')
      finish()
      toast(pending?'Take saved':'Line saved')
    } finally {
      if(!ok){
        owner.duration=originalLength
        if(cue)current.audio[index]=original
        else current.audio.splice(index,1)
        lockUI(false)
      }
    }
  }

  async function adopt() {
    if(!pending)return
    if(!pending.meta){
      lockUI(true)
      try {
        status('Measuring the take and finding mouth keys…')
        pending.src??=await fileURL(pending.blob)
        pending.meta=await api('analyze',{src:pending.src,fps})
      } finally {lockUI(false)}
    }
    if(!closing)await save()
  }
  listener('#retry',adopt)
  listener('#accept',()=>pending?adopt():save())
  listener('#shorten',()=>save('trim'))
  listener('#grow',()=>save('extend'))
  listener('#audition',()=>play({src:pending.src,duration:pending.meta?.duration??Infinity}))
  listener('#discard',()=>{
    pending=null
    stopPlayback()
    $('#pending').hidden=true
    $('#hold').disabled=!stream
    status('Unsaved take discarded.')
  })

  async function devices(){
    const preferred=$('#device').value
    const list=await navigator.mediaDevices.enumerateDevices()
    if(closing)return
    $('#device').replaceChildren(new Option('System default',''))
    for(const device of list.filter(d=>d.kind==='audioinput' && d.deviceId && d.deviceId!=='default'))
      $('#device').add(new Option(device.label||'Microphone '+$('#device').length,device.deviceId))
    if([...$('#device').options].some(o=>o.value===preferred))$('#device').value=preferred
  }
  async function enable(){
    if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      throw Error('Microphone access is unavailable. Use a recorded file instead.')
    disconnect()
    lockUI(true)
    try {
      const selected=$('#device').value
      const mic=await navigator.mediaDevices.getUserMedia({audio:{
        deviceId:selected ? {exact:selected} : undefined,echoCancellation:false,
        noiseSuppression:false,autoGainControl:false,channelCount:1}})
      if(closing){mic.getTracks().forEach(t=>t.stop());return}
      stream=mic
      mic.getAudioTracks()[0].onended=()=>{
        if(stream!==mic)return
        stopCapture(true)
        disconnect()
        status('Input disconnected. Choose another microphone. The previous take is unchanged.')
      }
      context=new AudioContext()
      const meter=context.createAnalyser()
      meter.fftSize=2048
      context.createMediaStreamSource(mic).connect(meter)
      const samples=new Float32Array(meter.fftSize)
      $('#enable').textContent='Disconnect'
      $('#enable').classList.remove('primary')
      const drawMeter=()=>{
        meter.getFloatTimeDomainData(samples)
        let peak=0
        for(const sample of samples) peak=Math.max(peak,Math.abs(sample))
        const db=Math.round(20*Math.log10(Math.max(.001,peak)))
        const width=Math.min(100,Math.max(0,Math.round((db+60)/60*100)))
        $('.input-level i').style.width=width+'%'
        $('.input-level').setAttribute('aria-valuenow',width)
        $('#level').textContent=db>=0?'CLIP':db+' dB'
        $('#level').classList.toggle('clip',db>=-1)
        if(recorder)$('#clock').textContent=((performance.now()-recorder.start)/1000).toFixed(2)+' s'
        monitorId=requestAnimationFrame(drawMeter)
      }
      drawMeter()
      status('Input ready. Hold to record.')
      await devices().catch(()=>{})
    } catch(e) {
      disconnect()
      status(e.name==='NotAllowedError'?'Microphone permission denied. Allow access in Windows or import a file.':'Could not open that microphone. Check the selected input.')
    } finally {lockUI(false);if(stream)$('#hold').focus({preventScroll:true})}
  }
  listener('#enable',()=>{if(stream){disconnect();status('Input off.')}else return enable()})
  $('#device').onchange=()=>{if(stream)enable().catch(e=>status(e.message))}
  if(navigator.mediaDevices){
    navigator.mediaDevices.addEventListener('devicechange',()=>devices().catch(()=>{}),{signal})
    devices().catch(()=>{})
  }
  function capture(trigger){
    if(!stream || recorder || busy || pending || closing)return
    stopPlayback()
    try{
      const media=new MediaRecorder(stream)
      const take={media,trigger,chunks:[],start:performance.now()}
      media.ondataavailable=e=>{if(e.data.size)take.chunks.push(e.data)}
      media.onerror=()=>{take.cancel=true;stopCapture(true);status('Recording failed. Try another input.')}
      media.onstop=async()=>{
        if(closing)return
        if(recorder===take) {
          recorder=null
          take.cancel=true
          status('Input stopped unexpectedly. The previous take is unchanged.')
        }
        lockUI(false)
        $('#hold').classList.remove('recording')
        $('#hold span').textContent='Hold to record'
        if(take.cancel)return
        if(!take.chunks.length || take.elapsed<120) return status('Take too short. Hold the button while speaking.')
        pending={blob:new Blob(take.chunks,{type:media.mimeType||take.chunks[0].type})}
        $('#pending').hidden=false
        for(const key of ['#audition','#retry','#discard'])$(key).hidden=false
        $('#shorten').hidden=$('#grow').hidden=true
        $('#hold').disabled=true
        try{await adopt()}catch(e){status(e.message)}
      }
      media.start()
      recorder=take
      lockUI(true)
      $('#hold').classList.add('recording')
      $('#hold span').textContent='Release to save'
      status('Recording…')
    }catch{status('Could not start capture. Reconnect the microphone and try again.')}
  }
  function stopCapture(cancel=false){
    const take=recorder
    if(!take)return
    recorder=null
    take.cancel=cancel
    take.elapsed=performance.now()-take.start
    if(cancel)status('Recording cancelled. The previous take is unchanged.')
    if(take.media.state!=='inactive') take.media.stop()
  }
  $('#hold').onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0)return
    e.preventDefault()
    $('#hold').setPointerCapture(e.pointerId)
    capture(e.pointerId)
  }
  $('#hold').onpointerup=e=>{if(recorder?.trigger===e.pointerId)stopCapture()}
  $('#hold').onlostpointercapture=$('#hold').onpointercancel=e=>{if(recorder?.trigger===e.pointerId)stopCapture(true)}
  const captureKey=e=>['Space','Enter'].includes(e.code)
  window.addEventListener('keydown',e=>{
    if(recorder && e.key==='Escape'){
      e.preventDefault();e.stopImmediatePropagation()
      stopCapture(true)
    } else if(stream && captureKey(e) && !e.altKey && !e.ctrlKey && !e.metaKey &&
      (e.target===$('#hold') || !e.target.closest('input,textarea,select,button,summary,[contenteditable]'))){
      e.preventDefault();e.stopImmediatePropagation()
      if(!e.repeat)capture(e.code)
    }
  },{capture:true,signal})
  window.addEventListener('keyup',e=>{
    if(recorder?.trigger===e.code){e.preventDefault();e.stopImmediatePropagation();stopCapture()}
  },{capture:true,signal})
  window.addEventListener('blur',()=>stopCapture(true),{signal})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCapture(true)},{signal})
  dialog?.addEventListener('cancel',e=>{if(recorder){e.preventDefault();stopCapture(true)}},{signal})
  refresh()
}


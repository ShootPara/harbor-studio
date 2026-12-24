import {actorControls,actionTiming,cutoutAt,draw,drawModel,joinInterval,pose,registerActions,setCutouts} from '../../../production/visual.mjs'
import './actions.css'

const names={walk:'Walk',wave:'Wave',point:'Point',idle:'Idle',turn:'Turn',sit:'Sit',stand:'Stand',nod:'Nod',rig:'Baked animation',custom:'New custom action'}
const controls={arm:'Front wing °',rearArm:'Rear wing °',head:'Head °',leg:'Leg °',brow:'Brow',expression:'Expression',mouth:'Mouth',bob:'Body Y',rotation:'Rotation °',view:'View',offsetX:'Local X',offsetY:'Local Y',scale:'Scale',opacity:'Opacity',footL:'Left foot X',footR:'Right foot X',liftL:'Left lift',liftR:'Right lift',rigFrame:'Rig frame',x:'Stage X',y:'Stage Y'}
const variants=['front','right','profile','back','left','leftProfile']
controls.tilt='Ground tilt °'
const choices={view:variants,expression:['neutral','happy','angry','sad','surprised','blink'],mouth:['X','A','B','C','D','E','F','G','H']}
const uid=()=>crypto.randomUUID()
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max))
const field=(key,label,step=1)=>`<label>${label}<input type="number" step="${step}" id="${key}" data-ac="${key}"></label>`
const select=(key,label,items=[])=>`<label>${label}<select data-ac="${key}" id="${key}">${items.map(s=>'<option>'+s+'</option>').join('')}</select></label>`
const button=(key,label,style='')=>`<button type="button" class="${style}" data-ac="${key}" id="${key}">${label}</button>`
const row=(...kids)=>'<div class="ac-row">'+kids.join('')+'</div>'
const numeric=(input,fallback=0)=>Number.isFinite(input.valueAsNumber)?input.valueAsNumber:fallback
const grouped=(keys,f)=>keys.filter(k=>k.frame===f)
function layout(edit){
  return `<div class="ac">
  <div class="ac-grid">
    <section>
      ${select('recipe','Action')}
      ${button('retarget','Adapt to actor')}
      ${row(field('begin','First frame'),field('end','End excl.'))}
      ${row(select('timing','Timing',['fit','speed']),'<label class="ac-check"><input id="repeat" data-ac="repeat" type="checkbox">Repeat</label>')}
      ${row(field('speed','Speed ×',.1),field('travel','Travel X'))}
      <details><summary>Source and trimming</summary>
      ${field('duration','Source frames')}
      ${row(field('trimStart','Trim start'),field('trimEnd','Trim end'))}
      ${row(field('sourceOffset','Start offset (frames)','any'),field('travelOffset','Start X offset','any'))}
      ${button('resetOffsets','Clear offsets')}
      </details>
      ${field('stride','Stride')}
      ${button('match','Match planted feet')}
      ${select('turn','Turn to',['cycle',...variants])}
      <small data-ac="rig"></small>
    </section>
    <section>
      <canvas width="800" height="450" aria-label="Action preview"></canvas>
      <div class="ac-play">${button('play','Play')}<input type="range" data-ac="scrub" aria-label="Preview frame"><output data-ac="counter"></output></div>
      <div class="ac-note" data-ac="notice" role="status"></div>
      <div class="ac-join">
        <b>Incoming join</b> <small data-ac="range"></small>
        ${row(field('bridge','Frames'),select('ease','Curve',['smooth','linear','ease-in','ease-out']),field('switchAt','Switch at'))}
        ${row(select('contact','Plant foot',['auto','L','R','free']),button('reset','Regenerate'),button('cut','Cut'))}
      </div>
    </section>
    <section>
      <details><summary>Edit keys and source</summary>
      ${select('track','Edit keys',['Action','Join'])}
      ${select('channel','Control')}
      <div class="ac-row">${field('at','Local frame')}<label>Value<input type="number" step="any" data-ac="value"><select data-ac="variant" hidden></select></label></div>
      ${row(select('curve','Interpolation',['linear','smooth','hold','ease-in','ease-out']),'<label class="ac-check"><input type="checkbox" data-ac="lock">Lock</label>')}
      ${row(button('setKey','Set key'),button('deleteKey','Delete'))}
      <div class="ac-keys" data-ac="keys"></div>
      ${button('capture','Capture shot range')}
      <small>Source edits stay local to this clip. Save a copy to reuse them.</small></details>
    </section>
  </div>
  <div class="ac-foot">${edit?button('delclip','Remove','warm'):''}<input aria-label="Action name" data-ac="name" placeholder="Name this action" maxlength="72"><input aria-label="Action tags" data-ac="tags" placeholder="Tags" maxlength="120">${button('master','Save copy')}${button('publish','Publish')}
    <span></span>${button('putclip','Apply action','primary')}
  </div></div>`
}

export function actions({p,shot,actor,frame,commit,api,modal,close,toast,cache,live},clip){
  if(!actor||actor.locked||clip?.locked){toast('Unlock this actor and clip to edit actions.');return}
  const host=modal(clip?'Edit action':'Place an action',layout(!!clip))
  const root=host.querySelector('.ac')
  const ui=Object.fromEntries([...root.querySelectorAll('[data-ac]')].map(n=>[n.dataset.ac,n]))
  const shotStart=p.shots.slice(0,p.shots.indexOf(shot)).reduce((n,s)=>n+s.duration,0)
  const list=actor.clips||[],others=list.filter(c=>c!==clip)
  const library=registerActions({...actor},p.fps)
  const {views:registered,articulated:tavi,gaps,confidence}=library.actionReadiness
  const hasRig=!!actor.frames?.length
  const supported=[...new Set(['idle','custom',...library.starterActions.map(x=>x.type)])]
  const ability=actorControls(actor,pose(actor,frame,p.fps).view)
  if(tavi)supported.push('walk','wave','point','sit','stand','nod')
  if(tavi||registered.length>=2)supported.push('turn')
  if(hasRig)supported.push('rig')
  const recipes=new Map()
  const group=document.createElement('optgroup')
  group.label=actor.name+' · Starter actions'
  if(!tavi)for(const a of library.starterActions){
    const value='starter:'+a.id
    const {generatedSpec,...spec}=a
    recipes.set(value,{...spec,starterId:a.id})
    group.append(new Option(a.name+' · '+a.sourceDuration+'f',value))
  }
  if(group.children.length)ui.recipe.append(group)
  for(const [type,name] of Object.entries(names)){
    if(!supported.includes(type)||!tavi&&type!=='custom'&&library.starterActions.some(a=>a.type===type))continue
    const option=new Option(name,type)
    ui.recipe.add(option)
    recipes.set(type,{name:type,type,kind:actor.kind,keys:[],sourceDuration:type==='rig'?actor.frames.length:p.fps,
      recipeVersion:1,rigRevision:actor.revision,origin:type==='custom'?'manual':'starter'})
  }
  for(const a of p.actions||[]){
    const value='saved:'+a.id
    recipes.set(value,{...a,type:a.type||'custom',actionId:a.id,sourceDuration:a.sourceDuration||a.duration})
    const opt=new Option(a.name+(a.kind&&a.kind!==actor.kind?' · remap':''),value)
    ui.recipe.add(opt)
  }
  if(clip){
    const type=clip.type||((clip.name in names)?clip.name:'custom')
    const local={...clip,type,sourceDuration:clip.sourceDuration||clip.duration||(clip.repeat?p.fps:clip.end-clip.start)}
    recipes.set('current',local)
    ui.recipe.add(new Option(clip.name+' · current','current'))
    ui.recipe.value='current'
  }
  const available=tavi?Object.keys(controls).filter(k=>k!=='rigFrame'):['bob','tilt','rotation','view','offsetX','offsetY','scale','opacity','x','y',...(hasRig?['rigFrame']:[]),
    ...(ability.arm?['arm']:[]),...(ability.rearArm?['rearArm']:[]),
    ...(ability.head?['head']:[]),...(ability.leg?['leg']:[]),...(ability.mouth?['mouth']:[]),
    ...(ability.expressions.length>1?['expression']:[])]
  for(const key of available)ui.channel.add(new Option(!tavi&&key==='arm'?'Front arm °':!tavi&&key==='rearArm'?'Rear arm °':controls[key],key))
  const earliest=clip?.start??frame
  const nearest=others.find(c=>earliest>=c.start&&earliest<c.end)
  const start=clip?.start??nearest?.end??frame
  ui.begin.value=start
  ui.end.value=clip?.end??Math.min(shot.duration,start+p.fps*2,...others.filter(c=>c.start>start).map(c=>c.start))
  ui.bridge.value=clip?.bridge??0
  ui.switchAt.value=clip?.switchFrame??start
  ui.ease.value=clip?.bridgeEase||'smooth'
  ui.contact.value=clip?.contact||'auto'
  ui.travel.value=clip?.travel??0
  const draftId=clip?.id||uid()
  let source,keys=[],bridgeKeys=structuredClone(clip?.bridgeKeys||[]),playing=false,timer,local=start,active,join,preview,problem
  const stage=root.querySelector('canvas').getContext('2d')
  const actionTrack=()=>ui.track.value==='Action'
  const keyList=()=>actionTrack()?keys:bridgeKeys
  const error=e=>toast(e.message||String(e))
  const linked=()=>!live||live()===p
  const keyEnd=()=>Math.max(0,(actionTrack()?numeric(ui.duration):join?join.end-join.start:0)-1)
  function setRecipe(){
    source=structuredClone(recipes.get(ui.recipe.value))
    keys=source.keys||[]
    ui.duration.value=source.sourceDuration||p.fps
    ui.trimStart.value=source.trimStart||0;ui.trimEnd.value=source.trimEnd||0
    ui.sourceOffset.value=source.sourceOffset??0;ui.travelOffset.value=source.travelOffset??0
    ui.timing.value=source.timing||(source.speed!=null||source.repeat?'speed':'fit')
    ui.repeat.checked=!!source.repeat;ui.speed.value=source.speed??1
    ui.stride.value=source.stride??130
    ui.turn.value=source.toView||'cycle'
    ui.name.value=source.type==='custom'&&source.name==='custom'?'':source.name
    ui.tags.value=Array.isArray(source.tags)?source.tags.join(', '):source.tags||''
    ui.at.value=0
    ui.track.value='Action'
    update(true)
  }
  function readClip(){
    const begin=numeric(ui.begin),end=numeric(ui.end)
    const type=source.type
    return {...source,id:draftId,type,manual:true,kind:actor.kind,name:ui.name.value.trim()||source.name||type,
      start:begin,end,sourceDuration:numeric(ui.duration),trimStart:numeric(ui.trimStart),trimEnd:numeric(ui.trimEnd),
      sourceOffset:numeric(ui.sourceOffset),travelOffset:numeric(ui.travelOffset),
      timing:ui.repeat.checked?'speed':ui.timing.value,speed:numeric(ui.speed,1),repeat:ui.repeat.checked,
      travel:numeric(ui.travel),stride:numeric(ui.stride),toView:ui.turn.value==='cycle'?undefined:ui.turn.value,
      views:type==='turn'&&!tavi?registered:source.views,
      bridge:numeric(ui.bridge),bridgeEase:ui.ease.value,switchFrame:numeric(ui.switchAt),
      contact:tavi?ui.contact.value:'free',bridgeKeys,keys}
  }
  function check(c){
    if(![c.start,c.end,c.sourceDuration,c.trimStart,c.trimEnd,c.bridge,c.switchFrame].every(Number.isInteger)||
      c.start<0||c.start>=c.end||c.end>shot.duration||c.sourceDuration<1)
      return 'Use whole frames within this shot (0–'+shot.duration+', end exclusive).'
    if(c.trimStart<0||c.trimEnd<0||c.trimStart+c.trimEnd>=c.sourceDuration)return 'Leave at least one source frame after trimming.'
    if(c.sourceOffset<0)return 'Use a nonnegative source offset.'
    if(c.speed<=0||c.speed>100||c.stride<0||c.bridge<0)return 'Use a positive speed and nonnegative stride and join.'
    if(others.some(v=>v.start<c.end&&v.end>c.start&&!v.muted))return 'This range overlaps an action. Move the first frame or trim its end.'
    if(c.bridge&&!join)return 'A join needs an action ending at frame '+c.start+'. Choose Cut or adjust the first frame.'
    if(join&&(join.end-join.start!==c.bridge||c.switchFrame<join.start||c.switchFrame>join.end))return 'Fit the join and drawing switch inside the neighboring clips.'
    if(!tavi&&['walk','point','wave','nod'].includes(c.type)){
      const facing=pose(actor,c.start,p.fps).view
      const group=cutoutAt(actor,facing)
      if(!(c.type==='walk'?group?.leg&&group?.rearLeg:c.type==='nod'?group?.head:group?.arm))
        return 'Map the missing parts in '+facing+' or choose another view for this motion.'
    }
    if(!supported.includes(c.type))return 'This actor lacks the controls for '+c.type+'. Choose a custom action.'
    if(!tavi&&keys.some(k=>k.view&&!registered.includes(k.view)))return 'This action needs missing views. Register them or adapt to the current actor.'
    if(c.type==='rig'&&source.rigAnimation&&source.rigAnimation!==actor.rigAnimation)return 'Different baked animation. Adapt to use this actor’s loop.'
    if(c.type==='turn'&&!tavi&&c.toView&&!registered.includes(c.toView))return 'Register artwork for '+c.toView+' first.'
    if(c.type==='rig'&&c.sourceDuration>actor.frames.length)return 'The baked rig contains '+actor.frames.length+' frames.'
    if(keys.some(k=>k.frame<0||k.frame>=c.sourceDuration))return 'A key lies outside the source. Extend the source or move the key.'
    if(keys.some(k=>k.locked&&(k.frame<c.trimStart||k.frame>=c.sourceDuration-c.trimEnd)))return 'A trim would exclude a locked key.'
    if(bridgeKeys.some(k=>k.locked&&(!join||k.frame>=join.end-join.start)))return 'A join edit would remove a locked key. Unlock it first.'
    if(others.some(k=>k.previousId===c.id&&k.start!==c.end&&k.bridgeKeys?.some(e=>e.locked)))return 'The next join has a locked key. Keep these actions adjacent.'
    const unmapped=[...new Set(keys.flatMap(k=>Object.keys(k)).filter(k=>k in controls&&!available.includes(k)))]
    if(unmapped.length)return 'Unmapped controls: '+unmapped.join(', ')+'. Choose another source or edit its rig.'
    if((c.travel||c.travelOffset)&&keys.some(k=>k.x!=null))return 'Stage X keys already move this action. Remove them or reset Travel X and its offset.'
    if(actor.attach?.length&&(c.travel||c.travelOffset))return 'Attached items inherit their parent’s movement. Reset Travel X and its offset.'
    return ''
  }
  function hint(c){
    const warnings=[]
    if(source.kind&&source.kind!==actor.kind)warnings.push('Retargeted common controls. Review before applying.')
    if(source.rigRevision&&source.rigRevision!==(actor.rigRevision??actor.revision))warnings.push('Source rig revision differs.')
    if(c.type==='walk'){
      const speed=actionTiming(c,c.start,p.fps).speed
      const expected=2*c.stride*speed/c.sourceDuration*(c.end-c.start)*(actor.scale||1)
      const displacement=pose({...actor,clips:others},c.end,p.fps).x-pose({...actor,clips:others},c.start,p.fps).x
      const actual=displacement+c.travel
      if(actual&&Math.abs(Math.abs(actual)-expected)>6)warnings.push('Possible slide. Match planted feet to align travel.')
    }
    const keyed=new Set((actor.keys||[]).filter(k=>k.frame<c.end).flatMap(k=>Object.keys(k)))
    const affected={walk:['arm','head'],wave:['arm','head'],point:['arm'],turn:['view'],nod:['head']}[c.type]||[]
    if([...affected,...keys.flatMap(k=>Object.keys(k))].some(k=>k in controls&&keyed.has(k)))warnings.push('Shot keys take priority on shared controls.')
    if(!warnings.length){
      const timing=actionTiming(c,c.start,p.fps)
      const cycles=(c.end-c.start)*timing.speed/timing.playable
      return c.repeat?cycles.toFixed(2)+' cycles · '+timing.playable+' source frames each.':timing.speed.toFixed(2)+'× playback · '+(c.end-c.start)+' shot frames.'
    }
    return warnings.join(' ')
  }
  function stop(){
    playing=false;cancelAnimationFrame(timer);ui.play.textContent='Play'
  }
  function show(){
    if(!preview)return
    ui.scrub.value=local
    const sourceTime=Math.floor(actionTiming(active,local,p.fps).local)
    ui.counter.value=local+' · src '+sourceTime
    draw(stage,preview,shotStart+local,cache)
  }
  function seek(value,follow=true){
    local=clamp(value,+ui.scrub.min,+ui.scrub.max)
    show()
    if(follow&&!problem){
      ui.at.value=actionTrack()?Math.floor(actionTiming(active,local,p.fps).local):clamp(local-join.start,0,keyEnd())
      keyFields()
    }
  }
  function update(reset=false){
    stop()
    active=readClip()
    join=joinInterval(others,active)
    const walk=active.type==='walk'
    ui.stride.parentElement.hidden=ui.match.hidden=!walk
    root.querySelector('.ac-join').hidden=!active.bridge&&!others.some(c=>c.end===active.start&&!c.muted)
    ui.stride.disabled=ui.match.disabled=!walk
    ui.turn.parentElement.hidden=active.type!=='turn'
    ui.speed.disabled=!active.repeat&&active.timing==='fit'
    ui.timing.disabled=active.repeat
    if(active.repeat)ui.timing.value='speed'
    ui.range.textContent=join?'['+join.start+', '+join.end+') from '+join.left.name:'Hard cut'
    ui.contact.disabled=!join||!tavi
    ui.reset.disabled=ui.switchAt.disabled=ui.ease.disabled=!join
    ui.track.options[1].disabled=!join
    if(!join)ui.track.value='Action'
    ui.rig.textContent=tavi?'Courier rig · wing, head and foot controls':confidence+' · '+registered.length+' view(s). '+gaps.join(' ')
    problem=check(active)
    ui.retarget.hidden=!(source.kind!==actor.kind||source.rigRevision&&source.rigRevision!==(actor.rigRevision??actor.revision)||source.actionId||problem)
    ui.notice.textContent=problem||hint(active)
    ui.notice.classList.toggle('ac-warn',!!problem)
    ui.putclip.disabled=ui.play.disabled=ui.scrub.disabled=!!problem
    if(!problem){
      const candidate={...actor,clips:[...others,active].sort((a,b)=>a.start-b.start)}
      const staged={...shot,actors:shot.actors.map(a=>a===actor?candidate:a)}
      preview={...p,width:800,height:450,shots:p.shots.map(s=>s===shot?staged:s)}
      ui.scrub.min=join?.start??active.start
      ui.scrub.max=active.end-1
      seek(reset?active.start:local,false)
    }else{
      preview=null
      draw(stage,{...p,width:800,height:450},shotStart+frame,cache)
    }
    renderKeys()
  }
  function keyFields(){
    const ch=ui.channel.value
    const at=clamp(Math.round(numeric(ui.at)),0,keyEnd())
    const key=grouped(keyList(),at).find(k=>k[ch]!=null)
    const evaluated=pose({...actor,keys:[],clips:active?[active]:[]},local,p.fps)
    const value=key?.[ch]??evaluated[ch]??0
    ui.at.max=keyEnd()
    ui.variant.hidden=!choices[ch]
    ui.value.hidden=!!choices[ch]
    if(choices[ch]){
      const values=ch==='view'?ability.views:ch==='expression'?ability.expressions:choices[ch]
      ui.variant.replaceChildren(...values.map(v=>new Option(v,v)))
      ui.variant.value=value
    }else ui.value.value=Math.round(value*100)/100
    ui.curve.value=key?.curve||'linear'
    ui.lock.checked=!!key?.locked
    ui.deleteKey.disabled=!key||key.locked
    ui.setKey.textContent=key?.locked?'Unlock':'Set key'
  }
  function atSourceFrame(n){
    const s=actionTiming(active,active.start,p.fps)
    let delta=n-s.local
    if(active.repeat&&delta<0)delta+=s.playable
    return active.start+Math.round(delta/s.speed)
  }
  function renderKeys(){
    ui.keys.replaceChildren()
    for(const k of keyList()){
      for(const channel of Object.keys(k).filter(q=>q in controls)){
        const row=document.createElement('button')
        row.textContent=(k.locked?'• ':'')+k.frame+'   '+controls[channel]+'  '+k[channel]
        row.onclick=()=>{
          stop();ui.at.value=k.frame
          if(!available.includes(channel))ui.channel.add(new Option(controls[channel]+' (unmapped)',channel))
          ui.channel.value=channel
          if(!problem)seek(actionTrack()?atSourceFrame(k.frame):join.start+k.frame,false)
          keyFields()
        }
        ui.keys.append(row)
      }
    }
    if(!ui.keys.children.length)ui.keys.textContent='No local keys'
    keyFields()
  }
  function editKey(remove=false){
    const at=numeric(ui.at),ch=ui.channel.value
    if(!Number.isInteger(at)||at<0||at>keyEnd())throw Error('Choose a local frame from 0 to '+keyEnd()+'.')
    const input=choices[ch]?ui.variant.value:numeric(ui.value,NaN)
    if(!remove&&!choices[ch]&&!Number.isFinite(input))throw Error('Enter a numeric key value.')
    const list=keyList(),item=grouped(list,at).find(k=>k[ch]!=null)
    if(item?.locked){item.locked=false;update();return}
    if(item){
      delete item[ch]
      if(!Object.keys(item).some(k=>!['frame','curve','ease','locked'].includes(k)))list.splice(list.indexOf(item),1)
    }
    if(!remove){
      const existing=grouped(list,at).find(k=>!k.locked&&!ui.lock.checked&&(k.curve||'linear')===ui.curve.value)
      if(existing)existing[ch]=input
      else list.push({frame:at,[ch]:input,curve:ui.curve.value,locked:ui.lock.checked})
    }
    list.sort((a,b)=>a.frame-b.frame)
    update()
  }
  function capture(){
    const {start,end}=active
    if(start<0||end<=start||end>shot.duration)throw Error('Choose a range within the shot.')
    if(keys.some(k=>k.locked))throw Error('Unlock your local keys before capturing another range.')
    const here=pose(actor,start,p.fps)
    const channels=available.filter(k=>!['x','y','offsetX','offsetY','rigFrame','footL','footR','liftL','liftR'].includes(k))
    const take=k=>Object.fromEntries(channels.filter(ch=>k[ch]!=null).map(ch=>[ch,k[ch]]))
    ui.recipe.value='custom'
    setRecipe()
    keys=[{frame:0,...take(here)}]
    for(const k of actor.keys||[])if(k.frame>start&&k.frame<end){
      keys.push({...take(k),frame:k.frame-start,curve:k.curve,locked:k.locked})
    }
    source.cels=(actor.cels||[]).filter(c=>c.end>start&&c.start<end).map(c=>({...c,
      id:uid(),start:Math.max(0,c.start-start),end:Math.min(c.end,end)-start}))
    ui.duration.value=end-start
    ui.name.value=actor.name+' take'
    update()
  }
  function actionCopy(){
    const name=ui.name.value.trim()
    if(!name)throw Error('Name the action before saving it.')
    if(keys.some(k=>k.frame<0||k.frame>=active.sourceDuration))throw Error('Move keys inside the source first.')
    return {id:uid(),name,kind:actor.kind,type:active.type,keys:structuredClone(keys),
      tags:ui.tags.value,origin:'manual',duration:active.sourceDuration,recipeVersion:1,rigRevision:actor.revision,
      stride:active.stride,toView:active.toView,views:active.views,cels:structuredClone(active.cels||[])}
  }
  async function apply(op){
    stop()
    if(!linked())throw Error('The project changed. Reopen the action before editing.')
    if(actor.locked||clip?.locked)throw Error('Unlock the actor or action first.')
    if(op==='publish'){
      const action=actionCopy()
      await api('publish',{requestId:uid(),asset:{type:'action',id:action.id,name:action.name,tags:ui.tags.value,action}})
      ui.notice.textContent='Published '+action.name+' to the library.'
      return
    }
    const oldActions=p.actions,oldClips=actor.clips
    let label
    if(op==='master'){
      const a=actionCopy()
      p.actions=[...(p.actions||[]),a]
      label='Save action '+a.name
    }else if(op==='delclip'){
      if(keys.some(k=>k.locked)||bridgeKeys.some(k=>k.locked)||others.some(k=>k.previousId===clip.id&&k.bridgeKeys?.some(e=>e.locked)))throw Error('Unlock all affected keys before removing this action.')
      if(!confirm('Remove this action from the shot?'))return
      actor.clips=others
      label='Remove action'
    }else{
      update()
      if(problem)throw Error(problem)
      const saved={...active}
      if(join){
        saved.previousId=join.left.id
        saved.bridgeStart=join.start
        saved.bridgeEnd=join.end
      }else{
        delete saved.previousId;delete saved.bridgeStart;delete saved.bridgeEnd
        saved.bridgeKeys=[]
      }
      delete saved.tags
      actor.clips=[...others,saved].sort((a,b)=>a.start-b.start)
      label=(clip?'Edit ':'Place ')+saved.name
    }
    let applied=false
    try{
      applied=await commit(label)
      if(applied)close()
    }finally{
      if(!applied){actor.clips=oldClips;p.actions=oldActions}
    }
  }
  const run=fn=>Promise.resolve().then(fn).catch(error)
  ui.recipe.onchange=()=>{
    if(keys.some(k=>k.locked)){ui.recipe.value=currentRecipe;toast('Unlock keys before replacing their action.');return}
    currentRecipe=ui.recipe.value;setRecipe()
  }
  let currentRecipe=ui.recipe.value
  ui.retarget.onclick=()=>run(()=>{
    const rejected=new Set()
    const next=keys.map(key=>{
      const adapted={...key}
      for(const k of Object.keys(key)){
        if(!(k in controls))continue
        if(!available.includes(k)||k==='view'&&!tavi&&!registered.includes(key.view)||k==='rigFrame'&&key[k]>=actor.frames?.length){
          if(key.locked)throw Error('Unlock incompatible keys first.')
          rejected.add(k);delete adapted[k]
        }
      }
      return adapted
    }).filter(k=>Object.keys(k).some(ch=>ch in controls))
    const type=supported.includes(source.type)?source.type:'custom'
    if(type==='custom'&&!next.length&&!source.cels?.length)throw Error('No matching controls. Choose an available starter or import a compatible rig.')
    if(type!==source.type)rejected.add(source.type)
    if(rejected.size&&!confirm('Omit '+[...rejected].join(', ')+' in this local copy? The original stays unchanged.'))return
    keys=next
    source={...source,type,keys,kind:actor.kind,rigRevision:actor.rigRevision??actor.revision}
    if(type==='rig'){
      source.rigAnimation=actor.rigAnimation
      ui.duration.value=actor.frames.length
    }
    if(type==='turn')ui.turn.value='cycle'
    update(true)
    if(!problem)ui.notice.textContent='Adapted locally. Review playback and save a copy to reuse.'
  })
  ui.resetOffsets.onclick=()=>{ui.sourceOffset.value=0;ui.travelOffset.value=0;update()}
  for(const field of ['begin','end','duration','timing','trimStart','trimEnd','sourceOffset','travelOffset','speed','repeat','stride','travel','turn','bridge','ease','switchAt','contact']){
    ui[field].oninput=()=>{
      if(field==='begin')ui.switchAt.value=ui.begin.value
      update()
    }
  }
  ui.match.onclick=()=>{
    const {start,end}=active
    const actorBase={...actor,clips:others}
    const a=pose(actorBase,start,p.fps),b=pose(actorBase,end,p.fps)
    const direction=(a.flip?-1:1)*(['left','leftProfile'].includes(a.view)?-1:1)
    ui.travel.value=Math.round(direction*2*active.stride*a.scale*(end-start)*actionTiming(active,start,p.fps).speed/active.sourceDuration-(b.x-a.x))
    update()
  }
  ui.cut.onclick=()=>{ui.bridge.value=0;update()}
  ui.reset.onclick=()=>{bridgeKeys=bridgeKeys.filter(k=>k.locked);ui.switchAt.value=active.start;ui.ease.value='smooth';update()}
  ui.track.onchange=()=>{ui.at.value=0;renderKeys();if(!problem)seek(actionTrack()?active.start:join.start)}
  ui.channel.onchange=keyFields
  ui.at.onchange=()=>{
    if(!problem){
      const n=numeric(ui.at)
      seek(actionTrack()?atSourceFrame(n):join.start+n,false)
    }
    keyFields()
  }
  ui.setKey.onclick=()=>run(()=>editKey())
  ui.deleteKey.onclick=()=>run(()=>editKey(true))
  ui.capture.onclick=()=>run(capture)
  for(const op of ['master','publish','delclip','putclip'])if(ui[op])ui[op].onclick=()=>run(()=>apply(op))
  ui.scrub.oninput=()=>{stop();seek(+ui.scrub.value)}
  ui.play.onclick=()=>{
    if(playing){stop();return}
    const start=performance.now(),from=+ui.scrub.min,to=+ui.scrub.max
    playing=true;ui.play.textContent='Pause'
    function tick(now){
      if(!playing||!root.isConnected){stop();return}
      const frame=from+Math.floor((now-start)*p.fps)%(to-from+1)
      if(local!==frame)seek(frame,false)
      timer=requestAnimationFrame(tick)
    }
    timer=requestAnimationFrame(tick)
  }
  host.closest('dialog')?.addEventListener('close',stop,{once:true})
  setRecipe()
}

// Every detached part shares the body canvas. Keep original PNGs alongside
// editable joint coordinates. Only Apply commits to the current shot.
export function cutout({actor,p,frame,live,modal,close,toast,commit,cache}){
  if(actor?.kind!=='image'||actor.locked)return toast('Select an unlocked flat character first.')
  const views=actorControls(actor).views
  const groups=structuredClone([actor.cutout,...Object.values(actor.cutouts||{})].filter(Boolean))
  const drafts=new Map(groups.map(group=>[group.view,group]))
  let view,body,base,pieces,unit
  function selectView(name){
    const art=actor.views?.[name]
    const src=typeof art==='string'?art:art?.src||(name===actor.view?actor.src:null)
    if(!cache.get(src))return false
    body=src;view=name;base=cache.get(src)
    unit=Math.min(1,base.height/base.width)
    if(!drafts.has(view))drafts.set(view,{view})
    pieces=drafts.get(view)
    return true
  }
  if(!selectView(pose(actor,frame,p.fps).view))return toast('Load this view’s body artwork first.')
  const images=new Map(cache)
  const roles={arm:'Front arm',rearArm:'Rear arm',head:'Head',leg:'Front leg',rearLeg:'Rear leg'}
  const host=modal('Build a layered cutout',`<div class="ac cut-builder">
  <div><b data-part="who"></b>
  <label>Registered view<select data-part="view"></select></label>
  <p>Use the body canvas size for each detached PNG. Apply saves all edited views together.</p>
  <div class="cut-list"></div>
  <input type="file" hidden accept="image/png" data-part="file">
  <div class="ac-row"><button data-part="load">Load layer</button><button data-part="remove">Clear</button></div>
  <p class="ac-note" data-part="info" role="status"></p></div>
  <div><canvas width="800" height="800" aria-label="Click to place the pivot or endpoint"></canvas></div>
  <div><b>Joint placement</b><p>Click the artwork to position a marker. Check both markers before applying.</p>
  <div class="ac-row"><button data-part="pivot">Pivot</button><button data-part="tip">Tip</button></div>
  <div class="ac-row"><label>X<input data-part="x" type="number"></label><label>Y<input data-part="y" type="number"></label></div>
  <p><label>Test rotation<input data-part="angle" type="range" min="-120" max="120" value="0"></label></p>
  <button data-part="reset">Rest pose</button>
  <p data-part="ready"></p><button class="primary" data-part="apply">Apply to shot</button>
  </div></div>`)
  const root=host.querySelector('.cut-builder')
  const ui=Object.fromEntries([...root.querySelectorAll('[data-part]')].map(el=>[el.dataset.part,el]))
  const canvas=root.querySelector('canvas'),g=canvas.getContext('2d')
  let selected='arm',tip=false,loading=false
  ui.who.textContent=actor.name
  for(const name of views)ui.view.add(new Option(name==='right'?'Three-quarter':name,name))
  ui.view.value=view
  ui.view.onchange=()=>{
    if(!selectView(ui.view.value)){
      ui.view.value=view
      return toast('Load the registered body artwork for that view first.')
    }
    ui.angle.value=0;tip=false;render()
  }
  const buttons={}
  for(const [key,label] of Object.entries(roles)){
    const b=document.createElement('button')
    b.dataset.layer=key
    b.onclick=()=>{selected=key;tip=false;ui.angle.value=0;render()}
    root.querySelector('.cut-list').append(b)
    buttons[key]=b
  }
  function render(){
    const part=pieces[selected]
    const label=roles[selected]
    for(const [key,b]of Object.entries(buttons)){
      b.textContent=(pieces[key]?'✓  ':'＋  ')+roles[key]
      b.setAttribute('aria-pressed',key===selected)
      b.disabled=loading
    }
    ui.load.textContent=part?'Replace layer':'Load layer'
    ui.load.disabled=loading
    ui.view.disabled=loading
    for(const key of ['remove','pivot','tip','x','y','angle','reset'])ui[key].disabled=!part||loading
    ui.pivot.setAttribute('aria-pressed',!tip)
    ui.tip.setAttribute('aria-pressed',tip)
    ui.tip.textContent=selected==='head'?'Crown':selected.toLowerCase().endsWith('leg')?'Foot':'Hand'
    ui.x.value=part?.[tip?'tipX':'x']??''
    ui.y.value=part?.[tip?'tipY':'y']??''
    ui.info.textContent=part?label+' · pivot at '+(selected==='head'?'neck':selected.toLowerCase().endsWith('leg')?'hip':'shoulder')+'. Adjust the suggested location.':'Choose the '+label.toLowerCase()+' PNG. Match '+base.width+' × '+base.height+' pixels.'
    const preview={...actor,view,height:640,cutout:pieces,cutouts:undefined,views:{[view]:{src:body}},keys:[],clips:[],cels:[]}
    const starters=registerActions(preview,p.fps).starterActions.filter(a=>['wave','nod','point','walk'].includes(a.type))
    ui.ready.textContent='Motion · '+(starters.map(a=>a.name).join(', ')||'Load an arm, a head or both legs.')
    ui.apply.disabled=loading||(!groups.length&&![...drafts.values()].some(group=>Object.keys(group).length>1))
    g.clearRect(0,0,800,800)
    g.save()
    g.translate(400,400);g.scale(unit,unit);g.translate(-320,-320)
    const k={...pose(preview,0),view,head:0,arm:0,rearArm:0,leg:0}
    const angle=Number(ui.angle.value)
    k[selected==='rearLeg'?'leg':selected]=angle
    drawModel(g,preview,k,0,images,'actor')
    if(part){
      g.lineWidth=2/unit;g.strokeStyle='white'
      g.beginPath();g.moveTo(part.x,part.y);g.lineTo(part.tipX,part.tipY);g.stroke()
      for(const mark of [false,true]){
        g.fillStyle=mark?'#ffb957':'#47e0cb'
        g.beginPath();g.arc(part[mark?'tipX':'x'],part[mark?'tipY':'y'],(mark===tip?11:7)/unit,0,Math.PI*2)
        g.fill();g.stroke()
      }
    }
    g.restore()
  }
  function set(x,y){
    const part=pieces[selected]
    if(!part||loading)return
    part[tip?'tipX':'x']=Math.round(clamp(x,320-320*base.width/base.height,320+320*base.width/base.height))
    part[tip?'tipY':'y']=Math.round(clamp(y,0,640))
    ui.angle.value=0
    render()
  }
  canvas.onclick=e=>{
    const b=canvas.getBoundingClientRect()
    set(((e.clientX-b.left)/b.width-.5)*800/unit+320,((e.clientY-b.top)/b.height-.5)*800/unit+320)
  }
  ui.x.onchange=ui.y.onchange=()=>set(+ui.x.value,+ui.y.value)
  ui.pivot.onclick=()=>{tip=false;render()}
  ui.tip.onclick=()=>{tip=true;render()}
  ui.angle.oninput=render
  ui.reset.onclick=()=>{ui.angle.value=0;render()}
  ui.remove.onclick=()=>{delete pieces[selected];ui.angle.value=0;render()}
  ui.load.onclick=()=>ui.file.click()
  ui.file.onchange=async()=>{
    const file=ui.file.files[0];ui.file.value=''
    if(!file)return
    loading=true;render()
    let problem=''
    try{
      if(file.type!=='image/png'||file.size>16*1024*1024)throw Error('Choose a PNG up to 16 MiB.')
      const src=await new Promise((ok,no)=>{
        const reader=new FileReader()
        reader.onload=()=>ok(reader.result);reader.onerror=()=>no(Error('Cannot read this layer.'))
        reader.readAsDataURL(file)
      })
      const image=new Image()
      image.src=src;await image.decode()
      if(image.width!==base.width||image.height!==base.height)throw Error('Use the same uncropped canvas size as the body.')
      const temp=document.createElement('canvas'),s=temp.getContext('2d')
      temp.width=640;temp.height=640;s.drawImage(image,0,0,640,640)
      const pixels=s.getImageData(0,0,640,640).data
      let l=640,r=-1,t=640,b=-1,transparent=false
      for(let y=0;y<640;y++)for(let x=0;x<640;x++){
        if(pixels[(y*640+x)*4+3]<32){transparent=true;continue}
        l=Math.min(x,l);r=Math.max(x,r);t=Math.min(t,y);b=Math.max(b,y)
      }
      if(r<0||!transparent)throw Error('Use a visible layer with transparency around the part.')
      const center=Math.round(320+((l+r)/2-320)*base.width/base.height)
      const top=Math.round(t+(b-t)*.12),bottom=Math.round(b-(b-t)*.07)
      pieces[selected]=pieces[selected]?{...pieces[selected],src}:{src,x:center,y:selected==='head'?bottom:top,tipX:center,tipY:selected==='head'?top:bottom}
      images.set(src,image)
      ui.angle.value=0;tip=false
    }catch(e){problem=e.message}
    finally{loading=false;render();if(problem)ui.info.textContent=problem}
  }
  ui.apply.onclick=async()=>{
    if(live&&live()!==p)return toast('The shot changed. Reopen Build cutout.')
    if(loading)return
    const old=actor.cutout,others=actor.cutouts
    const revision=actor.rigRevision
    setCutouts(actor,[...drafts.values()].filter(group=>Object.keys(group).length>1))
    actor.rigRevision=(revision||0)+1
    registerActions(actor,p.fps)
    ui.apply.disabled=true
    if(await commit('Register cutout layers'))close()
    else{actor.cutout=old;actor.cutouts=others;actor.rigRevision=revision;registerActions(actor,p.fps);render()}
  }
  render()
}

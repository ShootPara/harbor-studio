import './artwork.css'
import { registerActions } from '../../../production/visual.mjs'

const views={front:'Front',right:'Three-quarter',profile:'Profile',back:'Back'}
const parts={body:'Body', 'mouthShapes.X':'X · Rest','mouthShapes.A':'A · Closed','mouthShapes.B':'B · Teeth',
  'mouthShapes.C':'C · Open','mouthShapes.D':'D · Wide','mouthShapes.E':'E · Rounded','mouthShapes.F':'F · Pursed',
  'eyeShapes.neutral':'Eyes · Open','eyeShapes.blink':'Eyes · Blink','eyeShapes.happy':'Eyes · Happy',
  'browShapes.neutral':'Brows · Rest','browShapes.raised':'Brows · Raised','browShapes.lowered':'Brows · Lowered'}
const blank=()=>({id:crypto.randomUUID(),name:'New character',brief:'',asymmetry:'',height:640,
  slots:{},view:'front',part:'body',stage:'concept',attempts:[]})
const image=src=>new Promise((resolve,reject)=>{
  if(!/^data:image\/(png|jpeg|webp);base64,/i.test(src))return reject(Error('Use a PNG, JPEG or WebP image.'))
  const img=new Image()
  img.onload=()=>resolve(img)
  img.onerror=()=>reject(Error('Could not read this image. Choose another file.'))
  img.src=src
})
const read=file=>new Promise((resolve,reject)=>{
  if(!file||file.size>24*1024*1024)return reject(Error('Select an image under 24 MiB.'))
  const reader=new FileReader()
  reader.onerror=()=>reject(Error('Cannot read local artwork.'))
  reader.onload=()=>resolve(reader.result)
  reader.readAsDataURL(file)
})
async function inspect(src) {
  const img=await image(src)
  const {width,height}=img
  if(!width||!height||Math.max(width,height)>4096)throw Error('Choose artwork up to 4096 px on each side.')
  const c=document.createElement('canvas')
  c.width=width;c.height=height
  const g=c.getContext('2d')
  g.drawImage(img,0,0)
  const rgba=g.getImageData(0,0,width,height).data
  let left=width,right=-1,top=height,bottom=-1,hasAlpha=false
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const alpha=rgba[(y*width+x)*4+3]
    if(alpha<255)hasAlpha=true
    if(alpha<8)continue
    if(x<left)left=x
    if(x>right)right=x
    if(y<top)top=y
    if(y>bottom)bottom=y
  }
  if(right<0)throw Error('This image has no visible artwork.')
  return {src,width,height,hasAlpha,bounds:[left,top,right+1,bottom+1]}
}
const ui=`
<section class="creator">
  <div class="ac-bar row">
    <select id="ac-drafts" aria-label="Working draft"></select>
    <button id="ac-new">New draft</button>
    <button id="ac-save">Save draft</button>
    <small id="ac-note" role="status"></small>
  </div>
  <div class="ac-grid">
    <div class="ac-left stack">
      <div class="ac-nav"></div>
      <label>Character name<input id="ac-name" maxlength="100"></label>
      <label>Design brief<textarea id="ac-brief" rows="3" placeholder="Role, silhouette, style, colors, costume"></textarea></label>
      <label>Details to preserve<input id="ac-asymmetry" placeholder="Badge on left, split tail…"></label>
      <label>Height in stage pixels<input id="ac-height" type="number" min="32" max="4000"></label>
      <div id="ac-guide"></div>
      <button id="ac-existing">Use selected art as reference</button>
      <button id="ac-ref">Choose reference file</button>
      <div class="row" id="ac-reference"><img alt="Design reference"><button id="ac-remove">Remove reference</button></div>
    </div>
    <div class="ac-center stack">
      <div class="ac-views"></div>
      <div class="row">
        <strong id="ac-target"></strong>
        <select id="ac-part" aria-label="Target drawing"></select>
        <button class="primary" id="ac-file">Load artwork</button>
        <input type="file" id="ac-upload" accept="image/png,image/jpeg,image/webp" hidden>
      </div>
      <canvas id="ac-canvas" width="640" height="640" aria-label="Registered character preview"></canvas>
      <div id="ac-transform" class="row">
        <label>X<input type="number" id="ac-x" step="1"></label>
        <label>Y<input type="number" id="ac-y" step="1"></label>
        <label>Scale<input type="number" id="ac-scale" step="0.05" min=".01" max="8"></label>
        <label>Rotate<input type="number" id="ac-rotation" step="1"></label>
        <button id="ac-reset">Reset</button>
      </div>
      <small id="ac-inspect"></small>
      <div class="row"><button id="ac-use" class="primary">Accept drawing</button><button id="ac-next">Next</button></div>
    </div>
    <div class="ac-right stack">
      <details id="ac-generate"><summary>Generate with OpenAI</summary><div class="stack">
        <label>OpenAI image model<input id="ac-model" list="ac-models" placeholder="Choose or enter a model ID"></label>
        <datalist id="ac-models"><option value="gpt-image-2.6-flare"><option value="gpt-image-2.6-sunburst"></datalist>
        <label>Exact prompt<textarea rows="5" id="ac-prompt"></textarea></label>
        <div class="row"><button id="ac-default">Rebuild prompt</button><button id="ac-match">Match input</button></div>
        <small id="ac-input"></small>
        <button id="ac-quote">Review request</button>
        <div class="ac-confirm stack" hidden><small id="ac-warning"></small>
          <div class="row"><button id="ac-send" class="warm">Send once</button><button id="ac-stop">Cancel</button></div>
        </div>
      </div></details>
      <div class="stack" id="ac-review" hidden></div>
      <strong id="ac-history-label">Compare candidates</strong>
      <div id="ac-history"></div>
      <small id="ac-usage"></small>
    </div>
  </div>
</section>`

export function artwork({p,shot,actor,commit,api,toast,modal,close,live=()=>p,revision=()=>0,selectActor}){
  const root=modal('Create character',ui).querySelector('.creator')
  const $=key=>root.querySelector('#ac-'+key)
  const nav=root.querySelector('.ac-nav'),strip=root.querySelector('.ac-views')
  const note=text=>{$('note').textContent=text}
  const canvas=$('canvas'),ctx=canvas.getContext('2d')
  const dialog=root.closest('dialog')
  const cache=new Map()
  let rev=revision(), draft=structuredClone(p.artworkDrafts?.[0]||blank()), busy=false,dirty=false
  let selected,confirmed,matched,loadingReference=false,paintId=0
  const stage=()=>draft.stage
  const key=()=>stage()==='concept'?'concept':draft.view+'.'+(stage()==='parts'?draft.part:'body')
  const slot=()=>draft.slots[key()]??={items:[]}
  const accepted=k=>draft.slots[k]?.items.find(a=>a.id===draft.slots[k].approved)
  const target=()=>stage()==='concept'?'Concept':views[draft.view]+' / '+(stage()==='parts'?parts[draft.part]:'Body')
  const ref=()=>stage()==='concept'?draft.reference:stage()==='parts'?accepted(draft.view+'.body'):accepted('concept')
  // Keep one copy of each source in the working draft. Repeating a concept
  // inside every view and face drawing quickly exceeds the project transfer limit.
  const referenceById=id=>id && [draft.reference,...(draft.previousReferences||[]),
    ...Object.values(draft.slots).flatMap(slot=>slot.items)].find(item=>item?.id===id)
  const changed=()=>{dirty=true;note('Unsaved changes');cancelRequest()}
  const active=()=>root.isConnected && dialog?.open!==false
  const fail=e=>{if(active())note(e.message||String(e))}
  const run=fn=>async e=>{if(busy)return;try{await fn(e)}catch(err){fail(err)}}
  const on=(key,fn)=>$(key).onclick=run(fn)
  const button=(title,fn,active=false)=>{
    const b=document.createElement('button')
    b.textContent=title;b.onclick=run(fn);b.classList.toggle('active',active);return b
  }
  const getImage=src=>{if(!cache.has(src))cache.set(src,image(src));return cache.get(src)}
  for(const [id,label] of Object.entries(parts))if(id!=='body')$('part').add(new Option(label,id))

  function cancelRequest(){
    confirmed=null
    root.querySelector('.ac-confirm').hidden=true
    $('quote').hidden=false
  }
  function requestInfo(){
    const reference=matched?referenceById(matched.referenceId):ref()
    $('input').textContent=matched?'Matched source and prompt. Choose a different model.':
      (reference?'Reference · '+(reference.label||'accepted drawing'):'Text only')+' · 1024 × 1024 PNG'
  }
  function defaultPrompt(){
    const stagePrompt=stage()==='concept'?'Draw a single neutral full body concept, including face and costume.':
      stage()==='parts'?'Draw ONLY the '+parts[draft.part]+' artwork for the '+views[draft.view]+
        ' view. Preserve position and size on the original square canvas. Leave all other pixels transparent.':
        'Draw one '+views[draft.view]+' view, full body and neutral stance. Match the reference exactly in proportion and costume. '+
        (draft.view==='back'?'Show the back of the head.':'Leave clean facial areas for separate mouth, eye and brow artwork.')
    return [draft.brief,draft.asymmetry,stagePrompt,'Single character asset, transparent background. No labels, sheet, shadow or border. Center feet at bottom.'].filter(Boolean).join('\n')
  }
  function referencePanel(){
    $('reference').hidden=!draft.reference
    if(draft.reference)$('reference').querySelector('img').src=draft.reference.src
    $('existing').hidden=!actor?.src
    for(const k of ['reference','existing'])$(k).hidden||=stage()!=='concept'
    $('ref').hidden=stage()!=='concept'
    requestInfo()
  }
  function load(){
    $('drafts').replaceChildren()
    for(const d of [draft,...(live().artworkDrafts||[]).filter(d=>d.id!==draft.id)])
      $('drafts').add(new Option(d.name,d.id))
    for(const k of ['name','brief','asymmetry','height'])$(k).value=draft[k]
    $('model').value=draft.model||''
    dirty=false;note('');show()
  }
  function show(){
    cancelRequest();matched=null
    const review=stage()==='review'
    $('next').disabled=false
    if(stage()==='parts' && (draft.part==='body'||draft.view==='back')){
      draft.part='mouthShapes.X'
      if(draft.view==='back')draft.view='front'
    }
    selected=accepted(key())??slot().items.at(-1)
    nav.replaceChildren()
    for(const [s,label] of Object.entries({concept:'1   Concept',views:'2   Views',parts:'3   Face parts',review:'4   Review'}))
      nav.append(button(label,()=>{draft.stage=s;show()},stage()===s))
    $('guide').textContent={
      concept:'Start from a local design or a generated candidate. Accept one concept to use as the reference for body views.',
      views:'Accept each view separately. Register the feet at bottom center. Adjust offsets and scale by hand.',
      parts:'Use transparent square artwork. Mouth, eyes and brows stay separate. Drag to register on the selected body.',
      review:'Check all four views. Add to shot creates a local actor. Use Publish on that actor to store a reusable library revision.'
    }[stage()]
    strip.hidden=stage()==='concept'
    strip.replaceChildren()
    for(const [v,label] of Object.entries(views)){
      const body=accepted(v+'.body')
      const b=button(label,()=>{draft.view=v;show()},draft.view===v)
      b.disabled=stage()==='parts'&&v==='back'
      if(body){
        const img=new Image()
        img.src=body.src;img.alt=''
        b.prepend(img)
      }
      strip.append(b)
    }
    $('part').hidden=stage()!=='parts'
    $('part').value=draft.part
    $('target').textContent=target()
    for(const k of ['file','use','generate','history','history-label'])$(k).hidden=review
    $('transform').hidden=review||stage()==='concept'
    $('review').hidden=!review
    $('prompt').value=slot().prompt??defaultPrompt()
    $('next').textContent=review?'Add to shot':stage()==='concept'?'Next · Views':stage()==='views'?'Next · Face parts':'Review'
    $('next').classList.toggle('primary',review)
    referencePanel()
    inspectSelected()
    if(review)reviewPanel()
  }
  function inspectSelected(){
    for(const k of ['x','y','scale','rotation'])$(k).value=selected?.[k]??(k==='scale'?1:0)
    $('inspect').textContent=selected?
      selected.width+' × '+selected.height+' · '+(selected.hasAlpha?'Alpha present':'Opaque')+' · Bounds '+selected.bounds.join(', ')+
      (selected.id===slot().approved?' · Accepted':' · Candidate'):'No drawing yet. Load a local file or review a generation request.'
    $('use').disabled=!selected||slot().approved===selected.id
    $('match').disabled=!selected?.prompt
    $('history-label').textContent=slot().items.length?'Compare candidates':'Local artwork'
    $('history').replaceChildren()
    if(!slot().items.length)$('history').textContent='Load a PNG from disk, then accept it to keep this drawing. You can compare other versions here.'
    for(const item of [...slot().items].reverse()){
      const b=button((item.id===slot().approved?'✓ ':'')+item.label,()=>{selected=item;inspectSelected()},item===selected)
      const img=new Image()
      img.src=item.src;img.alt=''
      b.prepend(img)
      b.title=item.prompt||item.label
      $('history').append(b)
    }
    $('usage').textContent=draft.attempts.length+' requests · '+draft.attempts.reduce((n,a)=>n+(a.tokens||0),0)+' reported tokens · '+draft.attempts.filter(a=>a.failed).length+' failed'
    paint().catch(fail)
  }
  async function paint(){
    const token=++paintId
    const body=stage()==='parts'?accepted(draft.view+'.body'):selected
    const list=body?[body]:[]
    if(stage()==='parts'||stage()==='review'){
      for(const part of ['eyeShapes.neutral','browShapes.neutral','mouthShapes.X']){
        const layer=stage()==='parts'&&part.split('.')[0]===draft.part.split('.')[0]?selected:accepted(draft.view+'.'+part)
        if(layer)list.push(layer)
      }
    }
    const imgs=await Promise.all(list.map(a=>getImage(a.src)))
    if(token!==paintId||!active())return
    ctx.clearRect(0,0,640,640)
    imgs.forEach((img,i)=>{
      const a=list[i],isBody=a===body
      const width=isBody?640*img.width/img.height:640
      ctx.save()
      ctx.translate(320+(a.x||0),640+(a.y||0))
      ctx.rotate((a.rotation||0)*Math.PI/180)
      ctx.scale(a.scale,a.scale)
      ctx.drawImage(img,-width/2,-640,width,640)
      ctx.restore()
    })
    ctx.fillStyle='#68ddcbaa'
    ctx.fillRect(305,634,30,3);ctx.fillRect(319,618,2,20)
  }
  function reviewPanel(){
    const box=$('review');box.replaceChildren()
    for(const [view,label] of Object.entries(views)){
      const count=channel=>Object.keys(parts).filter(k=>k.startsWith(channel+'.')&&accepted(view+'.'+k)).length
      const b=button(label+' · '+(accepted(view+'.body')?'Body ready':'Needs body'),()=>{draft.stage='views';draft.view=view;show()})
      box.append(b)
      const desc=document.createElement('small')
      desc.textContent=view==='back'?'Rear view · face hidden':count('mouthShapes')+'/7 mouth · '+count('eyeShapes')+'/3 eyes · '+count('browShapes')+'/3 brows'
      box.append(desc)
    }
    const note=document.createElement('small')
    note.textContent='Flat body views are ready for staging. Add individual facial parts for performance. Use the rig editor to build joint motion.'
    box.append(note)
    $('next').disabled=!Object.keys(views).every(v=>accepted(v+'.body'))
  }
  function useReference(art){
    if(draft.reference&&draft.attempts.some(a=>a.referenceId===draft.reference.id))
      (draft.previousReferences??=[]).push(draft.reference)
    draft.reference=art;matched=null;changed();referencePanel()
  }
  function addCandidate(art){
    if(stage()==='parts'&&(!art.hasAlpha||art.width!==art.height))throw Error('Choose a square face drawing with transparency.')
    slot().items.push(art);selected=art;changed();inspectSelected()
    note('Inspect this candidate before accepting it.')
  }
  function candidate(meta,label){
    return {...meta,id:crypto.randomUUID(),label,scale:Math.min(1,meta.height/meta.width),x:0,y:0,rotation:0}
  }
  async function local(src,label,reference){
    const meta=candidate(await inspect(src),label)
    if(reference)useReference(meta)
    else addCandidate(meta)
  }
  function mark(){
    if(!selected)return
    for(const k of ['x','y','scale','rotation']){
      const value=Number($(k).value)
      if(!Number.isFinite(value)||Math.abs(value)>8192||k==='scale'&&(value<.01||value>8))return
      selected[k]=value
    }
    changed();paint().catch(fail)
  }
  function promptChanged(){
    changed();matched=null;slot().prompt=$('prompt').value;requestInfo()
  }
  function block(value){
    busy=value
    root.inert=value
    const exit=dialog?.querySelector('header [data-do="close"]')
    if(exit)exit.disabled=value
    if(value)note('Working…')
  }
  dialog?.addEventListener('cancel',e=>{if(active()&&busy)e.preventDefault()})
  async function generate(){
    if(!confirmed)return
    const exact=confirmed
    cancelRequest();block(true)
    const attempt={target:key(),model:exact.model,time:new Date().toISOString(),prompt:exact.text,referenceId:exact.reference?.id}
    draft.attempts.push(attempt);dirty=true
    try {
      const result=await api('generate',{kind:'art',provider:'openai',model:exact.model,text:exact.text,src:exact.reference?.src,consent:true})
      attempt.tokens=result.tokens
      const art=candidate(await inspect(result.src),exact.model+' · '+(result.tokens??'?')+' tokens')
      Object.assign(art,{model:exact.model,prompt:exact.text,referenceId:exact.reference?.id,tokens:result.tokens})
      addCandidate(art)
      if(result.originalPath)note('Original saved. To reopen without generating again, choose Load artwork and select '+result.originalPath)
    }catch(err){
      attempt.failed=true
      note(err.message+' Prior choices are intact. Use Load artwork for saved files. A new generation can incur another charge.')
      inspectSelected()
    }finally{block(false)}
  }
  function actorData(){
    const id=crypto.randomUUID()
    const registered={}
    const drawing=a=>({id:a.id,src:a.src,x:a.x,y:a.y,scale:a.scale,rotation:a.rotation,
      provenance:{label:a.label,model:a.model,prompt:a.prompt,tokens:a.tokens,referenceId:a.referenceId}})
    for(const v of Object.keys(views)){
      const body=accepted(v+'.body')
      if(!body)throw Error('Accept the '+views[v]+' body before publishing.')
      const view=registered[v]=drawing(body)
      for(const part of Object.keys(parts).slice(1)){
        const a=accepted(v+'.'+part)
        if(!a)continue
        const [group,key]=part.split('.')
        ;(view[group]??={})[key]=drawing(a)
      }
    }
    return {id,name:draft.name,kind:'image',view:draft.view,views:registered,src:registered.front.src,
      x:960,y:930,rotation:0,scale:draft.height/640,height:640,keys:[],clips:[],cels:[],attach:[],
      provenance:{draftId:draft.id,brief:draft.brief,asymmetry:draft.asymmetry,concept:accepted('concept')?.src,reference:draft.reference?.src}}
  }
  async function save(publish){
    const current=live()
    if(rev!==revision()||current.id!==p.id)throw Error('The project changed. Reopen the draft before saving.')
    if(!draft.name.trim()||!Number.isFinite(draft.height)||draft.height<32||draft.height>4000)throw Error('Enter a character name and height from 32 to 4000.')
    const target=current.shots.find(s=>s.id===shot.id)
    if(publish&&(!target||target.locked))throw Error('Choose an unlocked shot before publishing.')
    const newActor=publish?actorData():null
    if(newActor)registerActions(newActor,current.fps)
    const old=current.artworkDrafts
    current.artworkDrafts=[structuredClone(draft),...(old||[]).filter(d=>d.id!==draft.id)]
    if(newActor)target.actors.push(newActor)
    let ok=false
    block(true)
    try{
      ok=await commit(publish?'Publish character':'Save character draft')
      if(!ok)throw Error('Draft not saved. Keep this dialog open to retry.')
      rev=revision();dirty=false
      if(newActor){close();selectActor?.(newActor.id);toast('Character added to '+shot.name)}
      else {$('drafts').options[0].text=draft.name;note('Draft saved. Resume from Create character.')}
    }finally{
      if(!ok){
        current.artworkDrafts=old
        if(newActor)target.actors.pop()
      }
      block(false)
    }
  }
  on('save',()=>save(false))
  on('new',async()=>{if(dirty)await save(false);draft=blank();load()})
  $('drafts').onchange=run(async()=>{
    const next=$('drafts').value
    if(dirty)await save(false)
    const item=live().artworkDrafts?.find(d=>d.id===next)
    if(item){draft=structuredClone(item);load()}
  })
  $('part').onchange=()=>{draft.part=$('part').value;show()}
  for(const k of ['name','brief','asymmetry','height'])$(k).oninput=()=>{
    draft[k]=k==='height'?Number($(k).value):$(k).value
    if(!slot().prompt)$('prompt').value=defaultPrompt()
    changed()
  }
  for(const k of ['x','y','scale','rotation'])$(k).oninput=mark
  $('prompt').oninput=promptChanged
  $('model').oninput=()=>{draft.model=$('model').value.trim();changed()}
  on('default',()=>{$('prompt').value=defaultPrompt();promptChanged()})
  on('match',()=>{
    matched=selected
    $('prompt').value=selected.prompt
    slot().prompt=selected.prompt
    changed();requestInfo()
  })
  on('quote',()=>{
    const model=$('model').value.trim(),text=$('prompt').value.trim()
    if(!model.startsWith('gpt-image-')||!text)throw Error('Choose an image model and enter a prompt.')
    const reference=matched?referenceById(matched.referenceId):ref()
    if(matched?.referenceId&&!reference)throw Error('The comparison reference is unavailable. Rebuild the prompt.')
    if(!reference&&stage()!=='concept')throw Error('Accept a reference drawing first or load artwork directly.')
    confirmed={model,text,reference}
    $('warning').textContent='Send this prompt'+(reference?' and '+reference.label:'')+' to OpenAI for '+target()+' with '+model+'? One image request can incur a charge.'
    root.querySelector('.ac-confirm').hidden=false
    $('quote').hidden=true
  })
  on('send',generate)
  on('stop',cancelRequest)
  on('use',()=>{
    if(!selected)return
    slot().approved=selected.id;changed();show()
    note('Accepted '+target()+'. Save the draft to keep your choices.')
  })
  on('reset',()=>{if(selected){Object.assign(selected,{x:0,y:0,rotation:0,scale:1});changed();inspectSelected()}})
  on('next',async()=>{
    if(stage()==='review')return save(true)
    draft.stage=({concept:'views',views:'parts',parts:'review'})[stage()]
    show()
  })
  on('existing',()=>local(actor.src,actor.name,true))
  on('remove',()=>useReference(null))
  on('ref',()=>{loadingReference=true;$('upload').click()})
  on('file',()=>{loadingReference=false;$('upload').click()})
  $('upload').onchange=run(async()=>{
    const file=$('upload').files[0]
    $('upload').value=''
    if(file){block(true);try{await local(await read(file),file.name,loadingReference)}finally{block(false)}}
  })
  let drag
  canvas.onpointerdown=e=>{
    if(!selected||$('transform').hidden)return
    canvas.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,dx:selected.x,dy:selected.y}
  }
  canvas.onpointermove=e=>{
    if(!drag)return
    const unit=640/canvas.getBoundingClientRect().width
    $('x').value=Math.round(drag.dx+(e.clientX-drag.x)*unit)
    $('y').value=Math.round(drag.dy+(e.clientY-drag.y)*unit)
    mark()
  }
  canvas.onlostpointercapture=()=>{drag=null}
  load()
}

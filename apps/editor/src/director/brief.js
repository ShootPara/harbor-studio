// Codex owns interpretation. The desktop can also run a brief from explicit controls.
import { supported, titleLayout } from '../../../../production/director/titles.mjs'
const modes = [['storyboard','Show storyboard'], ['collaborate','Work with me'], ['finish','Finish it']]
const total = p => p.shots.reduce((n,s)=>n+s.duration,0)
const names = n => Array.from({length:n},(_,i)=>'guest-'+String.fromCharCode(97+i))
const label = role => role?.replace(/^guest-([a-z])$/,(_,v)=>'Guest '+v.toUpperCase())
const chain = items => items.map(label).join(' → ')
const presets = {
  spring:{show:'spring',name:'Morning at the spring',guests:4,hosts:2,duration:16,destination:'spring',title:'BOM DIA!',music:true,effects:true,steam:true},
  harbor:{show:'harbor',name:'On the pier',duration:10,pierAction:'point',signal:true,lighthouse:true,music:true,effects:true,title:'',dialogue:false}
}

export async function brief(ctx) {
  const {p, rev, api, modal, command, close, uid, esc, toast, draw, image, prepare, reveal} = ctx
  const request = (action, values={}) => api('director',{action,...values})
  const post = (action, values) => request(action,{requestId:uid(),...values})
  const btn = (id,text,style='') => '<button type="button" data-direct="'+id+'" class="'+style+'">'+esc(text)+'</button>'
  const input = (id,title,v,attrs='') => '<label>'+esc(title)+'<input id="db-'+id+'" value="'+esc(v)+'" '+attrs+'></label>'
  const num = (id,title,v,min,max,step=1)=>input(id,title,v,'type="number" required min="'+min+'" max="'+max+'" step="'+step+'"')
  const pick = (id,title,v,opts)=>'<label>'+esc(title)+'<select id="db-'+id+'">'+opts.map(([k,t])=>
    '<option value="'+esc(k)+'" '+(v===k?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>'
  const check = (id,title,v) => '<label class="db-check"><input id="db-'+id+'" type="checkbox" '+(v?'checked':'')+'>'+esc(title)+'</label>'
  const row = (...parts) => '<div class="db-row">'+parts.join('')+'</div>'
  const tag = t=>'<small class="db-tag">'+esc(t)+'</small>'
  const tabs = [['new','New film'],...(p?[['edit','Current episode']]:[]),['runs','Jobs'],['help','Guide']]
  const r = modal('Director Mode', '<div id="director-brief">'+
    '<div class="db-tabs">'+tabs.map(([k,v])=>btn(k,v)).join('')+'</div>'+
    '<main id="db-content" class="stack"><p>Checking production tools…</p></main>'+
    '<div class="db-error" role="alert" hidden></div></div>').querySelector('#director-brief')
  const body = r.querySelector('#db-content'), err = r.querySelector('.db-error')
  const $ = id=>r.querySelector('#db-'+id)
  const val = id=>$(id)?.value
  const n = id=>Number(val(id))
  const yes = id=>$(id)?.checked===true
  const focus = id=>r.querySelector('[data-direct="'+id+'"]')
  const active = ()=>r.isConnected && r.closest('dialog')?.open
  const guard = (ok,why)=>{if(!ok)throw Error(why)}
  let generation=0, working=false, shows=[], variants=[], variantId, runs=[], item, candidate, form, selectedRole, titleIndex=ctx.titleIndex??0
  function error(e) {
    if(!active()) return
    err.textContent=[e.message||String(e),...(e.issues||[]).map(i=>i.message)].join(' ')
    err.hidden=false
    err.scrollIntoView({block:'nearest'})
  }
  function paint(tab,html) {
    generation++
    err.hidden=true
    for(const [key] of tabs)focus(key).setAttribute('aria-pressed',String(key===tab))
    body.innerHTML=html
    r.parentElement.scrollTop=0
  }
  const pane = (a,b)=>'<div class="db-pane"><section class="stack">'+a+'</section><aside class="stack db-info">'+b+'</aside></div>'
  const show = id=>shows.find(a=>a.id===id)
  function showFacts(id) {
    const info=show(id)
    if(!info) return '<p class="warm">This show is not installed. Open Guide for recovery instructions.</p>'
    return tag('Show collection · r'+info.revision)+'<h2>'+esc(info.name)+'</h2>'+
      [['Moves',info.moves],['Locations',info.sets],['Sound library',info.sounds]].map(([title,values])=>
        '<div><h3>'+title+'</h3><p>'+esc((values||[]).join(' · '))+'</p></div>').join('')+
      (id==='spring'?'<p>The spring has six seats. Guest A is smallest. Waiting bathers already occupy their seats.</p>':'<p>Add the practice reading to hear Tavi. After opening, use Record to create a different performance.</p>')
  }
  const hint = '<div class="db-callout"><strong>Direct with Codex</strong><p>Ask Codex to make the film using Harbor Studio. Choose a mode in your request. Here, the controls determine the animation. The brief records your intention.</p></div>'
  function directions(s) {
    const roles=names(n('guests')), opts=roles.map(k=>[k,label(k)])
    const order=(id,title,order)=>'<fieldset><legend>'+title+'</legend>'+row(...roles.map((key,i)=>
      pick(id+i,'No. '+(i+1),order?.[i]||key,opts)))+'</fieldset>'
    const spring=val('destination')==='spring'
    $('hosts').disabled=!spring
    $('steam').disabled=!spring
    $('directions').innerHTML=order('enter','Walk in',s.enterOrder)+
      (spring ? order('sit','Sit down',s.sitOrder)+order('seat','Seats · left to right',roles.slice().sort((a,b)=>s.seats?.[a]-s.seats?.[b])) : '')+
      row(pick('pause','Pause first',s.pause||'',[['','Nobody'],...opts]),pick('closeup','Close-up',s.closeup||'',[['','None'],...opts]))
  }
  function setup(showId='spring',editingRun=null,description='',mode='storyboard',variant=null) {
    form=editingRun
    variantId=variant?.id
    const s={...presets[showId],...variant?.spec,...form?.spec}
    const cap=showId==='spring'
    paint('new',pane(
      row(pick('show','Show',variantId||showId,[...shows.map(a=>[a.id,a.name]),...variants.map(a=>[a.id,a.name+' · saved'])]),input('name','Episode',s.name,'maxlength="96" required'))+
      '<label>Brief<textarea id="db-brief" maxlength="4000" placeholder="What should happen?">'+esc(description)+'</textarea></label>'+
      row(num('duration','Seconds',s.duration,8,60),input('title','End title · optional',s.title||'','maxlength="48"'))+
      (cap?row(num('guests','Arrivals',s.guests,1,6),num('hosts','Waiting',s.hosts,0,5),
        pick('destination','Destination',s.destination,[['spring','Hot spring'],['lookout','Dry lookout']]))+
        '<details><summary>Path, camera and cast order</summary><div class="stack">'+row(
          pick('path','Path',s.path||'bank',[['bank','Bank'],['ridge','Ridge']]),
          num('spacing','Spacing · px',s.spacing??350,320,425),
          num('phase','Cycle offset',s.phase??0,0,1,.01),num('zoom','Zoom',s.zoom??1,1,1.14,.01))+
          '<div id="db-directions" class="stack"></div></div></details>':
        row(pick('pierAction','Pier action',s.pierAction,['point','wave','nod','idle'].map(v=>[v,v])),
          check('lighthouse','Lighthouse',s.lighthouse),check('dialogue','“There it is!”',s.dialogue)))+
      row(check('music','Music',s.music),check('effects','Effects',s.effects),
        cap?check('steam','Steam',s.steam):check('signal','Fog signal',s.signal))+
      row(pick('mode','Codex direction',mode,modes),btn('stage',form?'Replace draft':'Create storyboard','primary'))+
      '<p>Staging creates a separate draft. Review it here before applying. For unattended delivery, ask Codex to finish it.</p>',
      showFacts(showId)+(form?'':'<details><summary>Save these show settings</summary><div class="stack">'+
        input('variantName','Collection name',variant?.name||'','maxlength="80"')+
        btn('register','Save as new show')+'</div></details>')+hint))
    if(cap)directions(s)
    if(form)$('show').disabled=true
  }
  function valid() {
    for(const input of body.querySelectorAll('input,textarea,select'))if(!input.validity.valid){
      const details=input.closest('details')
      if(details)details.open=true
      input.reportValidity()
      return false
    }
    return true
  }
  function spec() {
    const show=variants.find(v=>v.id===variantId)?.spec.show||val('show')
    const s={name:val('name').trim(),show,duration:n('duration'),title:val('title'),music:yes('music'),effects:yes('effects')}
    guard(s.name,'Name this episode.')
    if(s.show==='harbor')return {...s,pierAction:val('pierAction'),lighthouse:yes('lighthouse'),dialogue:yes('dialogue'),signal:yes('lighthouse')&&yes('effects')&&yes('signal')}
    const guests=n('guests'),spring=val('destination')==='spring',hosts=spring?n('hosts'):0
    guard(guests+hosts<=6,'Six seats are available. Reduce the arrivals or the number already waiting.')
    const order=id=>{
      const result=names(guests).map((_,i)=>val(id+i))
      guard(new Set(result).size===guests && result.every(Boolean),'Each order must contain each guest exactly once. Review Path, camera and cast order.')
      return result
    }
    Object.assign(s,{guests,hosts,destination:val('destination'),steam:spring&&yes('steam'),phase:n('phase'),path:val('path'),
      spacing:n('spacing'),zoom:n('zoom'),enterOrder:order('enter')})
    if(spring)Object.assign(s,{sitOrder:order('sit'),seats:Object.fromEntries(order('seat').map((role,i)=>[role,i]))})
    for(const id of ['pause','closeup'])if(val(id))s[id]=val(id)
    return s
  }
  function guide() {
    paint('help',pane('<h2>Make a short from a brief</h2>'+
      '<ol><li>Choose New film. Select the capybaras, change the title and describe your idea. Set the cast and location, then create a storyboard.</li>'+
      '<li>Inspect the shots. Choose Render review. Play the movie and listen to the mix. Revise the draft if needed. Check the review boxes only after inspecting it.</li>'+
      '<li>Apply and open. Click a bather, then Adjust entry and splash. Delay the contact and choose Large. Review and apply the result.</li>'+
      '<li>Open the Titles lane and change the wording. Use Ctrl Z to undo that change. Save and reopen your project through File.</li></ol>'+
      row(btn('new','Start a new film','primary'),btn('runs','Review jobs')),
      hint+'<h3>Recovery</h3><p>Open Jobs to resume an interrupted draft. If a show or encoder is missing, restore the matching Harbor installation or FFmpeg and reopen Harbor. Use File → Import ZIP to restore a complete existing project.</p>'))
  }
  function edit(role) {
    const contacts=p.director?.contacts||[]
    const spec=p.director?.spec
    selectedRole=role||contacts.at(-1)?.role
    const contact=contacts.find(c=>c.role===selectedRole)
    const shot=contact&&p.shots.find(s=>s.id===contact.shotId)
    const water=shot?.actors.find(a=>a.id===contact.actorId)?.water
    const cast=contacts.map(c=>[c.role,label(c.role)+' · F '+c.frame])
    const links=p.audio.filter(c=>c.link?.role===selectedRole&&c.link.kind==='splash')
    paint('edit',pane(tag(p.fps+' fps · Revision '+rev)+'<h2>'+esc(p.name)+'</h2>'+
      '<p>'+esc(p.director?.brief||'This project can be edited by hand. Start a separate production with New film.')+'</p>'+
      (contact&&shot?'<hr><h2>Entry and splash</h2>'+
        row(pick('role','Performer',selectedRole,cast),num('delay','Delay · frames',8,0,shot.duration-contact.frame-1),
          pick('size','Splash',contact.size||'normal',[['normal','Normal'],['large','Large']]))+
        '<p>'+esc(shot.name)+' · F '+contact.frame+' of '+shot.duration+' · '+esc(links.map(c=>c.locked?'Sound locked':c.link.mode==='detached'?'Sound detached':'Sound follows contact').join(' · ')||'No linked sound')+'</p>'+
        row(btn('seek','Go to contact'),btn('adjust','Stage this revision','primary'))+
        (water?'<details><summary>Ripple and spray timing</summary><div class="stack">'+
          ['ripple','splash'].map(kind=>{
            const fx=water[kind]||{}
            return row(pick(kind,kind==='ripple'?'Ripple':'Spray',fx.locked?'locked':fx.mode||'follow',
              [['follow','Follow contact'],['detached','Detached'],['locked','Locked']]),
              num(kind+'Frame','Shot frame',fx.frame??contact.frame+(fx.offset||0),0,shot.duration-1))
          }).join('')+btn('links','Save timing links')+'</div></details>':''):'')+
      '<hr>'+row(btn('titles',p.titles?.length?'Edit titles':'Add a title'),btn('mix','Mixer'),btn('save','Save'))+
      '<p>To detach or protect a splash, select its sound clip on the timeline.</p>',
      (spec?showFacts(spec.show):hint)+'<h3>Storyboard</h3>'+p.shots.map((s,i)=>btn('jump-'+i,(i+1)+' · '+s.name+' · '+s.duration+'f')).join('')))
  }
  async function changeLinks() {
    if(!valid())return
    const next=structuredClone(p)
    const contact=next.director.contacts.find(c=>c.role===selectedRole)
    const water=next.shots.find(s=>s.id===contact.shotId).actors.find(a=>a.id===contact.actorId).water
    for(const kind of ['ripple','splash']){
      const mode=val(kind),fx=water[kind],frame=n(kind+'Frame')
      const initial=fx.frame??contact.frame+(fx.offset||0)
      if(fx.locked){
        guard(frame===initial,'Unlock the effect before moving it.')
        if(mode!=='locked')fx.locked=false
      }else if(mode==='locked'){
        guard(frame===initial,'Save the new timing before locking the effect.')
        fx.locked=true
      }else if(mode!==(fx.mode||'follow')||frame!==initial){
        fx.mode=mode
        if(mode==='detached')fx.frame=frame
        else {fx.offset=frame-contact.frame;delete fx.frame}
      }
    }
    if(await command('edit',{project:next,label:'Change water timing'}))close()
  }
  function titles(index=0) {
    titleIndex=index
    const end=total(p), all=p.titles||[], t=all[index]
    const start=Math.max(0,Math.min(ctx.frame,end-1))
    paint('edit',pane('<h2>Screen title</h2>'+
      pick('selectTitle','Title',String(index),[...all.map((a,i)=>[String(i),a.text]),[String(all.length),'＋ New title']])+
      '<fieldset class="stack" '+(t?.locked?'disabled':'')+'>'+
      input('text','Exact wording',t?.text||'','maxlength="48" required')+
      row(num('start','Start · episode frame',t?.start??start,0,end-1),num('end','End · exclusive',t?.end??Math.min(end,start+p.fps*3),1,end))+
      row(num('x','Center X',t?.x??960,110,1810),num('y','Center Y',t?.y??210,170,900),
        num('size','Size',t?.size??150,50,190),input('color','Color',t?.color||'#fff8dc','type="color"'))+
      row(btn('applytitle','Apply title','primary'),t?btn('remove','Remove','warm'):'')+'</fieldset>'+
      row(t?btn('locktitle',t.locked?'Unlock title':'Lock title'):'',btn('edit','Back to episode')),
      tag('Screen space')+'<canvas width="640" height="360" id="db-titlePreview"></canvas><p>Preview at the first frame. The title stays in place when the camera moves. Use the center and size controls to fit the text.</p>'))
    renderTitle()
  }
  function titleValue() {
    return {...p.titles?.[titleIndex],text:val('text'),x:n('x'),y:n('y'),size:n('size'),color:val('color'),start:n('start'),end:n('end')}
  }
  async function renderTitle() {
    const c=$('titlePreview'), t=titleValue()
    if(!c||!t.size)return
    const titles=[...(p.titles||[])]
    titles[titleIndex]=t
    const art=ctx.cache
    if(c.isConnected)draw(c.getContext('2d'),{...p,titles,width:c.width,height:c.height},t.start,art)
  }
  async function changeTitle(action) {
    const next=structuredClone(p), titles=next.titles??=[], old=titles[titleIndex]
    if(action==='locktitle')old.locked=!old.locked
    else if(action==='remove')titles.splice(titleIndex,1)
    else {
      if(!valid())return
      const t=titleValue()
      t.text=t.text.normalize('NFC')
      guard(t.text.trim()&&t.start<t.end,'Enter text and a positive time range.')
      guard(supported(t.text)&&titleLayout(t).scale>=.045,'Use supported Latin characters. Shorten long titles or move closer to center.')
      guard(!titles.some((v,i)=>i!==titleIndex&&t.start<v.end&&t.end>v.start),'Another title uses this range.')
      titles[titleIndex]={...t,id:old?.id||uid(),manual:true}
    }
    if(next.director&&action!=='locktitle')next.director.spec.title=titles.find(t=>!t.hidden&&t.end===total(next))?.text||''
    if(await command('edit',{project:next,label:'Edit screen title'}))close()
  }
  const controls = run=>({runId:run.id,digest:run.digest})
  async function list(){
    runs=(await request('list')).runs
    paint('runs',row('<h2>Productions</h2>',btn('runs','Refresh'))+(runs.map((v,i)=>
      '<div class="db-run"><div>'+tag(v.stage)+'<h2>'+esc(v.name)+'</h2><small>'+esc(v.updated?new Date(v.updated).toLocaleString():'')+
      '</small></div>'+btn('run-'+i,'Inspect')+'</div>').join('')||'<p>No productions yet. Choose New film to begin.</p>'))
  }
  async function inspect(runId) {
    const data=await request('get',{runId})
    item=data.run
    candidate=data.project
    const {stage,preview,delivery,issues,attempt,change}=item
    const running=['previewing','delivering'].includes(stage)
    const committed=['committed','delivered','delivering'].includes(stage)
    const done=stage==='delivered',reviewed=stage==='reviewed'
    const spec=candidate?.director?.spec||item.spec
    const scenes=candidate?.shots||[]
    const findings=(issues||[]).map(entry=>'<p class="warm">'+esc(entry.message||entry.code||entry)+'</p>').join('')
    const urls=delivery?['movie','zip','manifest'].filter(k=>delivery[k]).map(k=>
      '<div class="db-file">'+btn('file-'+k,'Show '+k)+'<small>'+esc(delivery[k])+'</small></div>').join(''):''
    paint('runs',pane(
      tag(stage+(attempt?' · version '+attempt:''))+'<h2>'+esc(item.name)+'</h2>'+
      '<p>'+esc(item.brief)+'</p>'+findings+(item.message?'<p class="warm">'+esc(item.message)+'</p>':'')+
      (running?'<progress id="db-progress" max="1"></progress><p role="status">Rendering… You can close this window and return to Jobs.</p>':'')+
      (data.stale?'<p class="warm">This version has changed. Review the current project before staging a new edit.</p>':'')+
      (reviewed&&!data.stale?'<video id="db-video" controls playsinline></video>'+
        row(btn('watch','Load movie'),preview?.path?btn('reveal','Show in folder'):'')+
        '<p>Watch the entire review. Check the cast, movement, timing and title. Listen for missing or unwanted sounds.</p>'+
        check('picture','I checked the picture against the brief')+
        check('sound','I checked the mix or intended silence')+
        input('notes','Review notes · required','','maxlength="1000" required'):'')+
      urls+
      row(stage==='staged'?btn('preview','Render review','primary'):'',
        reviewed&&!data.stale?btn('commit','Apply and open','primary'):'',
        committed?btn('open','Open project','primary'):'',
        stage==='committed'&&!data.stale?btn('deliver','Deliver MP4 + ZIP','active'):'',
        stage==='paused'?btn('resume','Resume','primary'):'',
        stage==='failed'?btn('resume','Recover','primary'):'',
        ['staged','reviewed'].includes(stage)&&attempt<3?btn('repair','Revise draft'):'',
        ['staged','reviewed'].includes(stage)?btn('pause','Pause'):'',
        !['delivered','cancelled','committed'].includes(stage)?btn('cancel','Cancel run','warm'):'',
        btn('refresh','Refresh'))+
      (stage==='committed'?'<p>Delivery uses this approved version. If you have since edited the episode, use Export in the editor.</p>':''),
      (change?'<h3>Proposed change</h3><p>'+esc(change.role?label(change.role)+' · delay '+change.delay+' frames · '+change.size+' splash':change.title)+'</p>':'')+
      (candidate?'<h3>Storyboard · '+candidate.fps+' fps</h3>'+
        '<div class="db-scenes">'+scenes.map((s,i)=>'<div><canvas width="336" height="189" aria-label="'+esc(s.name)+'"></canvas>'+
          '<small>'+esc((i+1)+' · '+s.name+' · '+s.duration+'f')+'</small></div>').join('')+'</div>':'')+
      (spec?.enterOrder?'<h3>Entry order</h3><p>'+esc(chain(spec.enterOrder))+'</p>':'')+
      (candidate?.director?.contacts?.length?'<h3>Water contacts</h3><p>'+esc(candidate.director.contacts.map(c=>label(c.role)+' F '+c.frame).join(' · '))+'</p>':'')+
      '<small>Run '+esc(item.id)+'</small>'))
    const serial=generation
    if(running){
      const poll=async()=>{
        if(!active()||serial!==generation)return
        const status=await api('status')
        if(!active()||serial!==generation)return
        const job=status.jobs?.find(j=>j.id===item.jobId)
        if(!job||!['queued','running','cancelling'].includes(job.state))return inspect(runId)
        $('progress').value=job.progress||0
        setTimeout(()=>poll().catch(error),900)
      }
      setTimeout(()=>poll().catch(error),900)
    }
    if(candidate){
      const art=await prepare(candidate,image)
      if(!active()||serial!==generation)return
      let at=0
      for(const [i,canvas] of [...body.querySelectorAll('.db-scenes canvas')].entries()){
        const shot=scenes[i],f=at+(i===scenes.length-1?shot.duration-1:Math.floor(shot.duration/2))
        draw(canvas.getContext('2d'),{...candidate,width:canvas.width,height:canvas.height},f,art)
        at+=shot.duration
      }
    }
    if(reviewed&&!data.stale)await playback()
  }
  async function playback(){
    const video=$('video')
    const {src}=await request('playback',controls(item))
    if(!video.isConnected)return
    video.src=src
    video.onerror=()=>error(Error('The review cannot play here. Use Show in folder to inspect the movie.'))
    focus('watch').hidden=true
  }
  async function perform(id) {
    if(id==='new')return setup()
    if(id==='runs')return list()
    if(id==='edit')return edit()
    if(id==='help')return guide()
    if(id==='save'){if(await command('save')){close();toast('Saved')}return}
    if(id==='mix'){close();return ctx.mix()}
    if(id==='titles')return titles()
    if(id==='links')return changeLinks()
    if(['applytitle','remove','locktitle'].includes(id))return changeTitle(id)
    if(id.startsWith('jump-'))return ctx.navigate(p.shots[Number(id.slice(5))].id,0)
    if(id==='seek'){
      const c=p.director.contacts.find(c=>c.role===selectedRole)
      return ctx.navigate(c.shotId,c.frame,c.actorId)
    }
    if(id.startsWith('run-'))return inspect(runs[Number(id.slice(4))].id)
    if(id==='watch')return playback()
    if(id==='refresh')return inspect(item.id)
    if(id==='open')return command('open',{projectId:item.projectId},true)
    if(id==='reveal')return reveal(item.preview.path)
    if(id.startsWith('file-'))return reveal(item.delivery[id.slice(5)])
    if(id==='repair'){
      if(item.change){
        guard(p?.id===item.projectId&&rev===item.revision,'Open the original project at its unchanged revision to correct this draft.')
        form=item
        edit(item.change.role==='last'?null:item.change.role)
      }else setup((item.spec||candidate.director.spec).show,item,item.brief,item.mode)
      return
    }
    if(id==='register'){
      if(!valid())return
      const name=val('variantName').trim()
      guard(name,'Name this collection first.')
      const {show}=await post('register',{name,spec:spec()})
      variants=(await request('catalogue')).variants||[]
      setup(show.spec.show,null,val('brief'),val('mode'),show)
      toast('Saved '+show.name)
      return
    }
    if(id==='stage'||id==='adjust'){
      if(!valid())return
      let args
      if(id==='stage'){
        const plan=spec()
        args={mode:val('mode'),spec:plan,variantId,brief:val('brief').trim()||plan.name}
      }else{
        const change={role:val('role'),delay:n('delay'),size:val('size')}
        args={mode:'collaborate',change,brief:label(change.role)+' · delay '+change.delay+' frames, '+change.size+' splash',projectId:p.id,expectedRevision:rev}
      }
      if(form)Object.assign(args,controls(form))
      const {run}=await post('stage',args)
      form=null
      return inspect(run.id)
    }
    const args=controls(item)
    if(id==='commit'){
      if(!valid())return
      guard(yes('picture')&&yes('sound'),'Review both picture and sound before applying this cut.')
      args.review={picture:true,sound:true,notes:val('notes').trim()}
      const result=await post('commit',args)
      if(active()&&await command('open',{projectId:result.projectId},true))toast('Applied. Return to Brief → Jobs to deliver the MP4 and ZIP.')
      return
    }
    if(['pause','cancel','resume','preview','deliver'].includes(id)){
      await post(id,id==='preview'?{...args,preset:'review'}:args)
      return inspect(args.runId)
    }
  }
  r.onclick=async e=>{
    const id=e.target.closest('[data-direct]')?.dataset.direct
    if(!id||working)return
    working=true
    r.setAttribute('aria-busy','true')
    err.hidden=true
    try {
      if(id!=='adjust'&&id!=='stage')form=null
      await perform(id)
    }catch(ex){error(ex)}
    finally{working=false;r.removeAttribute('aria-busy')}
  }
  r.onchange=e=>{
    if(e.target===$('show')){
      const variant=variants.find(a=>a.id===val('show'))
      setup(variant?.spec.show||val('show'),null,val('brief'),val('mode'),variant)
    }
    else if((e.target===$('guests')||e.target===$('destination'))&&$('guests').validity.valid)directions({})
    else if(e.target===$('role'))edit(val('role'))
    else if(e.target===$('selectTitle'))titles(Number(val('selectTitle')))
  }
  r.oninput=()=>{if($('titlePreview'))void renderTitle().catch(error)}
  try{
    const catalogue=await request('catalogue')
    shows=catalogue.shows
    variants=catalogue.variants||[]
    if(!active())return
    if(ctx.runId)await inspect(ctx.runId)
    else if(ctx.titleIndex!==undefined)titles(titleIndex)
    else if(p?.director)edit(ctx.role)
    else setup()
  } catch(e){error(e)}
}

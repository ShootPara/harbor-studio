import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {compileStage,reviseStage} from './stage.mjs'
import {validateDirector,reconcileLinks} from './links.mjs'
import {supported,titleLayout} from './titles.mjs'
import {guardLocks} from '../plan.mjs'
import {analyze} from '../media.mjs'

const files={morning:'shows/morning',splash:'shows/splash',plunge:'shows/plunge',step:'shows/step',bed:'sample/bed',line:'sample/line',signal:'shows/signal'}
const read=path=>readFileSync(new URL('../'+path,import.meta.url))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const sounds=new Map()
function source(name){
  if(!sounds.has(name)){
    if(!Object.hasOwn(files,name))throw Error('Unknown recording '+name)
    const bytes=read(files[name]+'.wav')
    sounds.set(name,{src:'data:audio/wav;base64,'+bytes.toString('base64'),sourceDigest:sha(bytes)})
  }
  return sounds.get(name)
}
export function catalogue(){
  return [
    {id:'spring',name:'Morning at the spring',revision:1,roles:['guest-a','guest-b','guest-c','guest-d','guest-e','guest-f'],capacity:6,
      moves:['walk','pause','wade','sit','rest'],sets:['jungle','spring','lookout'],paths:['bank','ridge'],sounds:['step','splash','plunge','morning']},
    {id:'harbor',name:'Harbor Post',revision:1,roles:['tavi'],moves:['walk','point','wave','nod','idle'],sets:['pier','tower'],sounds:['bed','signal','line']}]
    .map(s=>({...s,assets:s.sounds.map(id=>({id,revision:1,digest:source(id).sourceDigest}))}))
}
const frames=p=>p.shots.reduce((t,s)=>t+s.duration,0)
function title(p,settings){
  const titles=(p.titles??=[]), end=frames(p)
  // A saved sequence can have remapped IDs and manual cards before the ending.
  const endings=titles.filter(card=>card.end===end)
  if(endings.length>1||endings[0]?.hidden)throw Error('Choose a single visible end title in the editor before revising it.')
  const t=endings[0]
  if(t?.locked) throw Error('Unlock the title before revising it.')
  const text=(settings.title??t?.text??'').normalize('NFC')
  if(!supported(text))throw Error('The title font needs a supported Latin character.')
  const props=settings.titleStyle||{}
  if(text){
    let id=t?.id??'end-title'
    if(!t)for(let i=2;titles.some(card=>card.id===id);i++)id='end-title-'+i
    const card={x:960,y:210,color:'#fff8dc',size:150,start:end-72,end,...t,...props,id,text}
    if(card.end!==end)throw Error('Keep the end title visible through the final frame.')
    if(titles.some(other=>other!==t&&other.start<card.end&&other.end>card.start))
      throw Error('Another title uses this range. Shorten the end title or move the earlier card.')
    if(t)titles[titles.indexOf(t)]=card
    else titles.push(card)
    p.titleTypeface??={name:'Lilita One',src:'data:font/ttf;base64,'+read('shows/LilitaOne-Regular.ttf').toString('base64'),license:read('shows/OFL.txt').toString()}
  }else if(t)titles.splice(titles.indexOf(t),1)
  if(!titles.length)delete p.titleTypeface
  p.director.spec.title=text
}
function cue(id,bus,sample,start,duration,gain,extra={}){
  return {id,name:sample,bus,start,duration,gain,trim:0,speed:1,fadeIn:0,fadeOut:.04,origin:'show',...source(sample),...extra}
}
async function score(p,spec){
  const harbor=spec.show==='harbor'
  if(spec.music){
    const n=harbor?240:384,end=frames(p)
    // Keep the recorded ending on near-length cuts instead of a brief restart.
    const span=end>=n*.8&&end<=n*1.25?end:n
    for(let start=0;start<end;start+=span){
      const duration=Math.min(span,end-start)
      p.audio.push(cue('music-'+start,'music',harbor?'bed':'morning',start,duration,.49,{speed:Math.floor(n/span*48000)/48000,fadeOut:Math.min(.7,duration/48),name:harbor?'Morning tide':'Sunlit water'}))
    }
  }
  if(harbor && spec.signal){
    const shot=p.shots.find(s=>s.background==='tower')
    if(!shot)throw Error('Include the lighthouse for a fog signal.')
    p.audio.push(cue('fog','sfx','signal',0,Math.min(48,shot.duration),.5,{shotId:shot.id,name:'Fog signal'}))
  }
  if(spec.dialogue){
    if(!harbor)throw Error('Select Tavi for the prepared line, or add dialogue to an actor in Record.')
    const s=p.shots[0], data=source('line')
    const measured=await analyze(data.src,p.fps)
    if(s.duration<measured.duration)throw Error('Extend the pier shot to fit dialogue.')
    p.audio.push(cue('tavi-line','dialogue','line',s.duration-measured.duration,measured.duration,1,
      {...measured,shotId:s.id,actorId:s.actors[0].id,text:'There it is!',name:'There it is!',overrides:[],acting:[]}))
  }
  if(!spec.effects||harbor)return
  const last=new Map()
  for(const [i,m] of p.director.steps.entries()){
    const limit=p.shots.find(s=>s.id===m.shotId).duration
    if(m.frame+6>=limit || m.frame-(last.get(m.shotId)??-10)<5)continue
    last.set(m.shotId,m.frame)
    p.audio.push(cue('foot-'+i,'sfx','step',m.frame,Math.min(13,limit-m.frame),.16,{shotId:m.shotId,name:'Footfall',link:{kind:'step',index:i,role:m.role,mode:'follow',offset:0}}))
  }
  for(const m of p.director.contacts){
    const limit=p.shots.find(s=>s.id===m.shotId).duration
    p.audio.push(cue('water-'+m.role,'sfx','splash',m.frame,Math.min(24,limit-m.frame),.64,
      {shotId:m.shotId,name:'Water · '+m.role,link:{role:m.role,kind:'splash',offset:0,mode:'follow'}}))
  }
}
function revise(project,change){
  let p=structuredClone(project)
  if(!p.director)throw Error('Choose an episode made from a brief.')
  if(change.role!=null||change.delay!=null||change.size!=null){
    p=reviseStage(p,change)
    for(const c of p.audio){
      if(!c.link||c.link.mode==='detached')continue
      if(c.link.kind==='step'){
        const marker=p.director.steps[c.link.index]
        if(marker && c.start===project.director.steps[c.link.index]?.frame)c.start=marker.frame
      }else if(c.link.kind==='splash'){
        const m=p.director.contacts.find(e=>e.role===c.link.role)
        if(!m||project.director.contacts.find(e=>e.role===m.role)?.size===m.size)continue
        if(c.locked||c.manual||c.takes?.length||c.origin!=='show')throw Error('Keep or detach the changed splash first.')
        const big=m.size==='large'
        Object.assign(c,source(big?'plunge':'splash'),{duration:Math.min(big?46:24,p.shots.find(s=>s.id===m.shotId).duration-m.frame-(c.link.offset||0))})
      }
    }
    reconcileLinks(project,p)
  }
  if('title' in change||change.titleStyle)title(p,change)
  guardLocks(project,p)
  return p
}
export async function compile({spec,brief,change,project,projectId}){
  if(change){
    if(!['title','titleStyle','role','delay','size'].some(key=>Object.hasOwn(change,key)))throw Error('Choose a performance or title to change.')
    const p=revise(project,change)
    validateDirector(p)
    return p
  }
  const s={show:'spring',duration:16,music:false,effects:false,dialogue:false,...spec}
  if(s.show==='spring'&&s.signal)throw Error('A fog signal requires the harbor show.')
  if(s.revision!=null&&s.revision!==1)throw Error('Select show revision 1.')
  if(s.voices===false&&s.dialogue)throw Error('The brief excludes voices.')
  const p=compileStage(s,projectId)
  Object.assign(p.director,{version:1,brief,showRevision:1})
  title(p,s)
  await score(p,s)
  validateDirector(p)
  return p
}
export function review(p){
  const issues=[]
  const error=(message,extra={})=>issues.push({severity:'error',message,...extra})
  if(!p.director)return issues
  const {spec,contacts}=p.director
  if(spec.title&&!p.titles?.some(t=>!t.hidden&&t.text===spec.title&&t.end===frames(p)))error('Check exact final title and hold.')
  for(const t of p.titles||[])if(titleLayout(t).scale<.045)error('Move the title toward the center or shorten it.')
  const active=bus=>p.audio.some(a=>a.bus===bus&&!a.muted&&a.gain>0&&!p.mix[bus]?.muted)
  if(spec.music!==active('music'))error('Check the music requirement.')
  if(spec.show==='spring' && spec.effects!==active('sfx'))error('Check the effects requirement.')
  if(spec.dialogue&&!active('dialogue')||spec.voices===false&&active('dialogue'))error('Check the voice requirement.')
  if(spec.signal&&(!active('sfx')||p.audio.filter(c=>c.id==='fog'&&c.bus==='sfx'&&!c.muted&&c.gain>0&&c.shotId===p.shots.find(s=>s.background==='tower')?.id&&c.start===0).length!==1))error('Check the fog signal.')
  if(spec.show==='spring'){
    const guests=p.shots.flatMap(s=>s.actors.filter(a=>a.kind==='capybara'&&!a.seated&&a.seat))
    const allocated=guests.map(a=>a.seat)
    if(new Set(allocated).size!==allocated.length)error('Assign a separate seat to each guest.')
    if(spec.destination!=='lookout'&&spec.steam!==false&&!p.shots.some(s=>s.steam))error('Show the requested steam.')
    const expected=spec.guests??spec.roles?.length??4
    if(spec.destination!=='lookout'&&contacts.length!==expected)error('Check the arrival count.')
    for(const m of contacts){
      const a=p.shots.find(s=>s.id===m.shotId)?.actors.find(a=>a.id===m.actorId)
      if(!a||a.hidden||m.frame!==a.water?.frame)error('Check the visible water contact.',m)
      const c=p.audio.find(c=>c.link?.kind==='splash'&&c.link.role===m.role)
      if(spec.effects&&(!c||c.muted||c.link.mode!=='detached'&&c.start!==m.frame+c.link.offset))error('Check the splash onset.',m)
    }
  }
  return issues
}

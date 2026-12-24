import {supported} from './titles.mjs'
// Shot-local contact markers share one clock with their dependent cues.
export function reconcileLinks(before, after) {
  if (!after.director) return
  for (const cue of after.audio || []) {
    const link=cue.link
    if (link?.kind!=='splash'||link.mode==='detached') continue
    const contact=after.director.contacts?.find(c=>c.role===link.role)
    if (!contact) throw Error('Restore the water contact or detach '+cue.name)
    const old=before?.audio?.find(c=>c.id===cue.id)
    const previous=before?.director?.contacts?.find(c=>c.role===link.role)
    if (old && previous?.frame===contact.frame && old.start!==cue.start && old.link?.offset===link.offset) {
      link.offset=cue.start-contact.frame
    }
    const start=contact.frame+(link.offset||0)
    if (cue.locked && (start!==cue.start || contact.shotId!==cue.shotId)) throw Error('Unlock '+cue.name+' or detach the cue first.')
    cue.start=start
    cue.shotId=contact.shotId
    if (start<0||start+cue.duration>after.shots.find(s=>s.id===cue.shotId)?.duration) throw Error('Move '+cue.name+' inside its shot.')
  }
}
export function validateDirector(p) {
  const length=p.shots.reduce((n,s)=>n+s.duration,0)
  const ids=new Set()
  for (const t of p.titles||[]) {
    if (!t.id||ids.has(t.id)||typeof t.text!=='string'||!supported(t.text)||!t.text.trim()||t.text.length>48||
      !Number.isInteger(t.start)||!Number.isInteger(t.end)||t.start<0||t.start>=t.end||t.end>length||
      ![t.x,t.y,t.size].every(Number.isFinite)||t.x<110||t.x>1810||t.y<100||t.y>980||t.size<30||t.size>240||
      !/^#[0-9a-f]{6}$/i.test(t.color)) throw Error('Check title text, size, color, position and timing.')
    ids.add(t.id)
  }
  if (!p.director) return p
  if(p.director.version!==1||!p.director.spec||!Array.isArray(p.director.contacts)||!Array.isArray(p.director.steps))
    throw Error('Unsupported or incomplete Director record.')
  for (const c of p.director.contacts||[]) {
    const s=p.shots.find(s=>s.id===c.shotId)
    if(!s||!s.actors.some(a=>a.id===c.actorId)||!Number.isInteger(c.frame)||c.frame<0||c.frame>=s.duration)
      throw Error('Repair the contact for '+c.role+' before saving.')
  }
  return p
}

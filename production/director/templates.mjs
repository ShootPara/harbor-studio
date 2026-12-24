// Shared by desktop export, catalogue capture and MCP.
export function templateFor(p,mode='setup') {
  const {shots,width,height,fps,actions=[],mix={},director,titleTypeface,titles=[]}=structuredClone(p)
  const sequence=mode==='sequence'
  for(const s of shots) {
    s.approved=false
    if(!sequence) for(const actor of s.actors) Object.assign(actor,{keys:[],clips:[],cels:[],attach:[]})
  }
  const audio=sequence?structuredClone(p.audio||[]).filter(c=>['sfx','music'].includes(c.bus)).map(c=>{
    delete c.takes;delete c.approvedForFinal;return c
  }):[]
  return {shots,width,height,fps,audio,mix,actions,notes:[],...(sequence?{titles,titleTypeface,...(director?{director}:{})}:{})}
}
export function instantiateTemplate(template) {
  const p=structuredClone(template),ids=new Map()
  const fresh=id=>{const next=crypto.randomUUID();ids.set(id,next);return next}
  for(const s of p.shots){
    s.id=fresh(s.id)
    for(const a of s.actors){
      a.id=fresh(a.id)
      for(const item of [...a.clips||[],...a.cels||[]])item.id=fresh(item.id)
    }
  }
  for(const t of [...p.titles||[],...p.audio||[]]) t.id=fresh(t.id)
  const visit=obj=>{
    if(!obj||typeof obj!=='object')return
    for(const [k,v] of Object.entries(obj)){
      if(['parentId','actorId','shotId','cueId','clipId','celId','titleId'].includes(k)&&ids.has(v))obj[k]=ids.get(v)
      else if(typeof v==='object')visit(v)
    }
  }
  visit(p)
  for(const [k,v] of Object.entries(p.mix||{}))if(ids.has(k)){p.mix[ids.get(k)]=v;delete p.mix[k]}
  return p
}

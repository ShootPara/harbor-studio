import glyphs from './glyphs.mjs'
export const supported=text=>typeof text==='string'&&[...text].every(x=>Object.hasOwn(glyphs,x))
export function titleLayout(t){
  if(!supported(t.text))throw Error('Use supported Latin characters for the title.')
  const chars=[...t.text].map(c=>glyphs[c])
  const width=chars.reduce((x,[n])=>x+n+24,0)
  return {chars,width,scale:Math.min(t.size/1000,2*(Math.min(t.x,1920-t.x)-76)/width)}
}
// The same OFL glyph contours on Node and WebView avoid platform font substitution.
export function paintTitle(ctx,p,frame){
  for(const t of p.titles||[]){
    if(t.hidden||frame<t.start||frame>=t.end) continue
    const {chars,width,scale}=titleLayout(t)
    const progress=Math.min(1,(frame-t.start+1)/9)
    ctx.save()
    ctx.scale(p.width/1920,p.height/1080)
    ctx.translate(t.x,t.y+16*(1-progress))
    ctx.scale(scale*(.92+.08*progress),-scale*(.92+.08*progress))
    ctx.translate(-width/2,-340)
    ctx.lineJoin='round'
    ctx.beginPath()
    let x=0
    for(const [advance,path] of chars){
      for(const [op,a,b,c,d] of path){
        if(op===0)ctx.moveTo(a+x,b)
        if(op===1)ctx.lineTo(a+x,b)
        if(op===2)ctx.quadraticCurveTo(a+x,b,c+x,d)
        if(op===3)ctx.closePath()
      }
      x+=advance+24
    }
    ctx.strokeStyle='#113e3a'
    ctx.lineWidth=103
    ctx.stroke()
    ctx.fillStyle=t.color
    ctx.fill()
    ctx.restore()
  }
}

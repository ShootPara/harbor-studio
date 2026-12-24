import { drawModel, performancePose, registerActions } from '../../../production/visual.mjs'
import './drawings.css'

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const id=()=>crypto.randomUUID()
const S=640
const views={front:'Front',right:'Three-quarter',profile:'Profile',back:'Back',left:'Left three-quarter',leftProfile:'Left profile'}
const targets={eyes:'Eyes & brows',mouth:'Mouth',face:'Whole face',actor:'Whole actor'}
const channels={body:'Body',mouthShapes:'Mouth',eyeShapes:'Eyes',browShapes:'Brows'}
const shapes={mouthShapes:['X','A','B','C','D','E','F','G','H'],eyeShapes:['neutral','blink','happy','angry','sad','surprised'],browShapes:['neutral','raised','lowered','happy','angry','sad','surprised']}
const palette=['#142e48','#315079','#57b9c9','#f1f8fe','#fff4d2','#ffc24a','#ec7940','#ce493b','#823f48','#ffbca1','#83c69c','#a39ee8']
const options=data=>Object.entries(data).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')
function page() {
  const c=document.createElement('canvas')
  c.width=c.height=S
  return c
}
const ctx=c=>c.getContext('2d',{willReadFrequently:true})
function copy(c) {
  const out=page()
  ctx(out).drawImage(c,0,0)
  return out
}
function layer(name,img=page()){return {name,img,hidden:false,opacity:1}}
function flatten(layers) {
  const c=page(), g=ctx(c)
  for(const l of layers) if(!l.hidden) {g.globalAlpha=l.opacity;g.drawImage(l.img,0,0)}
  return c
}
function hex(r,g,b){return '#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('')}
function bucket(canvas,at,color,opacity){
  const x=Math.floor(at.x),y=Math.floor(at.y)
  if(x<0||x>=S||y<0||y>=S)return
  const g=ctx(canvas),pixels=g.getImageData(0,0,S,S),data=pixels.data,px=new Uint32Array(data.buffer)
  const origin=y*S+x,before=px[origin],seen=new Uint8Array(S*S),queue=[origin]
  const rgba=[...color.match(/\w\w/g).map(c=>parseInt(c,16)),Math.round(opacity*255)]
  function push(i){if(!seen[i]&&px[i]===before){queue.push(i);seen[i]=1}}
  while(queue.length){
    const i=queue.pop()
    data.set(rgba,i*4)
    if(i%S!==0)push(i-1)
    if(i%S!==S-1)push(i+1)
    if(i>=S)push(i-S)
    if(i<S*S-S)push(i+S)
  }
  g.putImageData(pixels,0,0)
}

// Insert a bounded replacement without mutating the linked source or
// overwriting later keys. A hold split and its first stroke share one commit.
export function expose(cels,target,start,end,replacements){
  return cels.flatMap(c=>{
    if(c.target!==target||c.start>=end||c.end<=start)return [c]
    if(c.locked)throw Error('The range contains a locked drawing.')
    const pieces=[]
    if(c.start<start) pieces.push({...c,end:start})
    if(c.end>end) pieces.push({...c,id:pieces.length?id():c.id,start:end})
    return pieces
  }).concat(replacements).sort((a,b)=>a.start-b.start)
}

async function readPng(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose PNG, JPEG or WebP artwork.')
  return await new Promise((resolve,reject)=>{
    const r=new FileReader()
    r.onload=()=>resolve(r.result)
    r.onerror=()=>reject(Error('Could not read the image.'))
    r.readAsDataURL(file)
  })
}
function number(el,fallback){return Number.isFinite(el.valueAsNumber)?el.valueAsNumber:fallback}
function setOption(el,value,name){el.add(new Option(name,value))}
function layout() {
  return `<div class="dc">
    <header><div class="dc-tabs"><button data-dc-action="cel">Draw cel</button><button data-dc-action="views">Register views</button></div>
      <strong data-el="name"></strong><span data-el="frame"></span><span class="dc-spacer"></span>
      <button data-dc-action="undo" data-paint title="Undo drawing edit (Ctrl+Z)">Undo</button>
      <button data-dc-action="redo" data-paint title="Redo (Ctrl+Y)">Redo</button>
    </header>
    <div class="dc-grid">
      <section data-paint>
        <label>Replace<select data-el="target">${options(targets)}</select></label>
        <div class="dc-tools">${Object.entries({brush:'Brush',erase:'Eraser',fill:'Fill',pick:'Picker',move:'Select',pan:'Pan'}).map(([key,text])=>`<button data-tool="${key}">${text}</button>`).join('')}</div>
        <div data-el="hint" class="dc-hint"></div>
        <div><label>Size <span data-el="sizeText"></span></label><input aria-label="Brush size" type="range" data-el="size" min="1" max="90" value="7"></div>
        <div><label>Opacity <span data-el="alphaText"></span></label><input aria-label="Brush opacity" type="range" data-el="alpha" min="1" max="100" value="100"></div>
        <label>Ink <input type="color" data-el="ink" value="#142e48"></label>
        <div class="dc-palette">${palette.map(c=>`<button title="${c}" aria-label="Use ${c}" data-color="${c}" style="background:${c}"></button>`).join('')}</div>
        <label><input type="checkbox" data-el="pin"> Trace model</label>
        <label><input type="checkbox" data-el="onion"> Onion skins</label>
      </section>
      <section data-register hidden>
        <label>View<select data-el="view">${options(views)}</select></label>
        <label>Artwork<select data-el="channel">${options(channels)}</select></label>
        <label data-el="shapeRow" hidden>Shape<select data-el="shape"></select></label>
        <button data-dc-action="importView">Import image…</button>
        <button data-dc-action="batchView" title="Name images front, right, profile, back, left or leftProfile">Import set…</button>
        <button data-dc-action="unmap" hidden>Remove mapping</button>
        <div class="dc-hint" data-el="instructions"></div>
        <div data-el="readiness" class="dc-list"></div>
        <label><input type="checkbox" data-el="ghost" checked> Compare base</label>
        <label><input type="checkbox" data-el="keyView" checked> Key at playhead</label>
      </section>
      <div class="dc-center">
        <canvas width="640" height="640" data-el="canvas" tabindex="0" aria-label="Drawing surface"></canvas>
        <footer><button data-dc-action="out" aria-label="Zoom out">−</button><button data-dc-action="fit" title="Reset zoom and pan" data-el="zoom">100%</button><button data-dc-action="in" aria-label="Zoom in">+</button><span class="dc-spacer"></span><span data-el="coords">640 × 640</span></footer>
      </div>
      <section data-paint>
        <div class="dc-row"><b>Layers</b><span class="dc-spacer"></span><button data-dc-action="add" title="Add layer">+</button><button data-dc-action="remove" title="Delete layer">−</button></div>
        <div data-el="layers" class="dc-list"></div>
        <div class="dc-row"><input type="text" aria-label="Layer name" data-el="layerName" maxlength="42"><button data-dc-action="up" title="Layer up">↑</button><button data-dc-action="down" title="Layer down">↓</button></div>
        <label>Layer % <input type="number" data-el="opacity" min="0" max="100"></label>
        <div class="dc-row"><button data-dc-action="blank">Blank</button><button data-dc-action="duplicate" title="Save a separate copy from this frame">Duplicate</button></div>
        <select data-el="reuse" aria-label="Reuse cel from shot"></select>
        <div class="dc-row"><button data-dc-action="import">Import…</button><button data-dc-action="sequence" title="Import numbered PNGs in natural filename order">Sequence…</button></div>
        <div data-el="sequence" class="dc-hint" hidden></div>
        <label data-el="stepRow" hidden>Frames per image <input type="number" min="1" value="1" data-el="step"></label>
        <div class="dc-row"><label>Start<input type="number" data-el="from" min="0"></label><label>Release frame<input type="number" data-el="to" min="1"></label></div><small data-el="exposure"></small>
        <button data-dc-action="release">Release at playhead</button>
      </section>
      <section data-register hidden>
        <b data-el="source"></b>
        <div class="dc-hint">Place the feet at the cross. The preview uses the same ground and scale across views.</div>
        <label>Offset X<input data-el="x" type="number" step="1"></label>
        <label>Offset Y<input data-el="y" type="number" step="1"></label>
        <label>Scale<input data-el="scale" type="number" min="0.01" step=".01"></label>
        <label>Angle °<input data-el="rotation" type="number" step="1"></label>
        <label><input data-el="mirror" type="checkbox"> Mirror symmetric art</label>
        <button data-dc-action="reset">Reset placement</button>
        <div data-el="details" class="dc-hint"></div>
      </section>
    </div>
    <footer><span class="dc-status" data-el="status" aria-live="polite"></span><span class="dc-spacer"></span>
      <input type="text" data-paint data-el="title" placeholder="Expression name" aria-label="Expression name" maxlength="72">
      <button data-dc-action="publish" data-paint>Save to library</button><button data-dc-action="save" data-el="save" class="primary">Apply to shot</button>
      <input type="file" data-el="file" accept="image/png,image/jpeg,image/webp" hidden>
    </footer>
  </div>`
}
export function drawings({p,shot,actor,frame,commit,api,toast,modal,close,cache,live}) {
  if(!actor||actor.locked){toast('Select an unlocked actor.');return}
  const globalFrame=p.shots.slice(0,p.shots.indexOf(shot)).reduce((n,s)=>n+s.duration,frame)
  const pose=performancePose(p,shot,actor,frame,globalFrame)
  const host=modal('Drawing studio',layout())
  const root=host.querySelector('.dc')
  const el=Object.fromEntries([...root.querySelectorAll('[data-el]')].map(node=>[node.dataset.el,node]))
  const btn=cmd=>root.querySelector('[data-dc-action="'+cmd+'"]')
  const c=el.canvas,g=ctx(c),media=new Map(cache)
  const original=actor.cels||[],byTime=original.slice().sort((a,b)=>a.start-b.start)
  const held=t=>original.findLast(cel=>cel.target===t&&cel.start<=frame&&cel.end>frame)
  const allCels=p.shots.flatMap(s=>s.actors.flatMap(a=>(a.cels||[]).map(cel=>({label:s.name+' · '+a.name+' · '+(cel.name||targets[cel.target])+' @ '+cel.start,cel}))))
  const status=t=>{el.status.textContent=t}
  const err=e=>{status(e.message||'Could not read that image.');toast(el.status.textContent)}
  const run=fn=>Promise.resolve().then(fn).catch(err)
  const resolve=async src=>{
    if(media.has(src))return media.get(src)
    if(!src?.startsWith('data:image/'))throw Error('This drawing has no embedded image.')
    const img=new Image()
    img.src=src
    await img.decode()
    media.set(src,img)
    return img
  }
  let model,underlay,source,layers=[],selected=0,history=[],redo=[],ghosts=[],sequence=[],drafts={}
  let target=byTime.find(c=>held(c.target))?.target||'eyes',register=false,tool='brush',drag,box,zoom=1,dx=0,dy=0,load=0,busy=false
  const variants=Object.fromEntries(Object.entries(actor.views||{}).map(([k,v])=>[k,typeof v==='string'?{src:v}:structuredClone(v)]))
  const isPart=()=>el.channel.value!=='body'
  const currentArt=()=>isPart()?variants[view]?.[el.channel.value]?.[el.shape.value]:variants[view]
  let view=pose.view in views?pose.view:'front'
  const modelRef=page()
  const neutral={...pose,head:0,arm:0,leg:0,bob:0,view:actor.view||'front'}
  drawModel(ctx(modelRef),actor,neutral,frame,media)
  el.name.textContent=actor.name
  el.frame.textContent='Frame '+frame+' · '+(views[pose.view]||pose.view)
  el.view.value=view
  el.target.value=target
  const imageFor=async (src,reg={})=>{
    const img=await resolve(src)
    const imgLayer=page(),h=ctx(imgLayer)
    h.translate(S/2+(reg.x||0),S+(reg.y||0))
    h.rotate((reg.rotation||0)*Math.PI/180)
    const scale=reg.scale??1
    h.scale(reg.mirror?-scale:scale,scale)
    h.drawImage(img,-S/2,-S,S,S)
    return imgLayer
  }
  function paint(){
    g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,S,S)
    g.save()
    g.translate(S/2+dx,S/2+dy);g.scale(zoom,zoom);g.translate(-S/2,-S/2)
    if(register){
      if(!isPart()&&el.ghost.checked){g.globalAlpha=.25;g.drawImage(modelRef,0,0);g.globalAlpha=1}
      const display={...actor,views:variants}
      const test={...neutral,view,expression:'neutral',blink:false,brow:0,mouth:'X'}
      const shape=el.shape.value
      if(el.channel.value==='mouthShapes')test.mouth=shape
      if(el.channel.value==='eyeShapes')test.expression=shape
      if(el.channel.value==='browShapes'){
        if(shape==='raised'||shape==='lowered')test.brow=shape==='raised'?1:-1
        else test.expression=shape
      }
      drawModel(g,display,test,frame,media)
      g.strokeStyle='#15cda8';g.lineWidth=2/zoom;g.setLineDash([6/zoom,6/zoom])
      g.beginPath();g.moveTo(320,0);g.lineTo(320,640);g.moveTo(0,639);g.lineTo(640,639);g.stroke()
    } else {
      if(underlay)g.drawImage(underlay,0,0)
      if(el.pin.checked&&model){g.globalAlpha=.28;g.drawImage(model,0,0)}
      if(el.onion.checked)for(const ghost of ghosts){g.globalAlpha=.22;g.drawImage(ghost,0,0)}
      for(const layer of layers)if(!layer.hidden){g.globalAlpha=layer.opacity;g.drawImage(layer.img,0,0)}
      g.globalAlpha=1
      if(box){
        g.lineWidth=2/zoom;g.strokeStyle='#183844';g.strokeRect(box.x,box.y,box.w,box.h)
        g.strokeStyle='#95fff2';g.setLineDash([5/zoom,5/zoom]);g.strokeRect(box.x,box.y,box.w,box.h)
      }
    }
    g.restore()
    el.zoom.textContent=Math.round(zoom*100)+'%'
  }
  function snapshot(){
    return {selected,layers:layers.map(l=>({...l,img:copy(l.img)})),sequence}
  }
  function remember(){
    history.push(snapshot())
    while(history.length>Math.max(2,Math.floor(36/layers.length)))history.shift()
    redo=[]
    sequence=[]
  }
  function rollback(from,to){
    if(!from.length)return
    to.push(snapshot())
    ;({selected,layers,sequence}=from.pop())
    box=null
    renderLayers()
  }
  function renderLayers(){
    el.layers.replaceChildren()
    for(let i=layers.length-1;i>=0;i--){
      const l=layers[i],row=document.createElement('div')
      const visible=document.createElement('input'),name=document.createElement('button')
      visible.type='checkbox';visible.checked=!l.hidden;visible.setAttribute('aria-label','Show '+l.name)
      visible.onchange=()=>{remember();l.hidden=!visible.checked;renderLayers()}
      name.textContent=l.name
      name.classList.toggle('is-active',selected===i)
      name.onclick=()=>{selected=i;box=null;renderLayers()}
      row.append(visible,name);el.layers.append(row)
    }
    el.opacity.value=Math.round(layers[selected].opacity*100)
    el.layerName.value=layers[selected].name
    btn('add').disabled=layers.length>=12
    btn('remove').disabled=layers.length===1
    btn('up').disabled=selected===layers.length-1
    btn('down').disabled=!selected
    btn('undo').disabled=!history.length
    btn('redo').disabled=!redo.length
    btn('release').disabled=!held(target)
    el.sequence.hidden=el.stepRow.hidden=!sequence.length
    el.to.disabled=!!sequence.length
    if(sequence.length){
      el.sequence.textContent=sequence.length+' images in filename order. Painting returns to one cel.'
      el.to.value=+el.from.value+sequence.length*Math.max(1,Math.round(number(el.step,1)))
    }
    const count=Number(el.to.value)-Number(el.from.value)
    el.exposure.textContent=count>0?'Hold for '+count+'f · release at '+el.to.value:'Release after the first frame.'
    paint()
  }
  async function loadDrawing(cel=held(target),existing=true){
    const version=++load
    source=cel
    const next=byTime.find(v=>v.target===target&&v.start>frame)
    const prev=byTime.findLast(v=>v.target===target&&v.end<=frame)
    const end=existing&&source?source.end:Math.min(frame+8,held(target)?.end??Infinity,next?.start??Infinity,shot.duration)
    el.from.value=frame;el.from.max=shot.duration-1;el.to.max=shot.duration;el.to.value=end
    el.title.value=cel?.name||''
    const reference=page(),clean=page()
    drawModel(ctx(reference),actor,pose,frame,media,target)
    drawModel(ctx(clean),actor,pose,frame,media,target,true)
    const guides=await Promise.all([prev,next].filter(v=>v?.src).map(v=>imageFor(v.src,v)))
    let stack
    if(cel?.layers?.length){
      stack=await Promise.all(cel.layers.map(async l=>({...layer(l.name,await imageFor(l.src,cel)),hidden:!!l.hidden,opacity:l.opacity??1})))
    }else{
      const ink=cel?.src?await imageFor(cel.src,cel):copy(reference)
      if(!cel?.src&&target!=='actor'){
        // Keep only the selected feature. The rest continues to animate under it.
        const c=ctx(ink),a=c.getImageData(0,0,S,S),b=ctx(clean).getImageData(0,0,S,S)
        const src=new Uint32Array(a.data.buffer),bg=new Uint32Array(b.data.buffer)
        for(let i=0;i<src.length;i++)if(src[i]===bg[i])src[i]=0
        c.putImageData(a,0,0)
      }
      stack=[layer('Color'),layer('Line',ink)]
    }
    if(version!==load)return
    model=reference;underlay=clean;layers=stack;ghosts=guides;selected=layers.length-1
    el.reuse.replaceChildren();setOption(el.reuse,'','Reuse a drawing…')
    allCels.forEach(({label,cel},i)=>{if(cel.target===target)setOption(el.reuse,String(i),label)})
    history=[];redo=[];box=null;sequence=[]
    status(existing&&cel&&cel.start<frame?'Editing here splits the hold at '+frame+'. Earlier frames stay unchanged.':'This is a local copy. Apply to save to the shot.')
    if(pose.view==='back'&&target!=='actor')status('Facial cels are hidden in back view.')
    renderLayers()
  }
  function showView(){
    el.view.value=view
    const channel=el.channel.value
    const part=isPart()
    const selected=el.shape.value
    const mapped=variants[view]?.[channel]||{}
    el.shapeRow.hidden=!part
    el.readiness.hidden=part
    el.ghost.parentElement.hidden=part
    el.shape.replaceChildren()
    for(const key of shapes[channel]||[]){
      setOption(el.shape,key,key+(mapped[key]?' ✓':''))
      if(typeof mapped[key]==='string')mapped[key]={src:mapped[key]}
    }
    if(shapes[channel]?.includes(selected))el.shape.value=selected
    const reg=currentArt()
    btn('unmap').hidden=!part
    btn('unmap').disabled=!reg
    el.instructions.textContent=part?'Import one overlay or a set named by shape. Use transparent 640 × 640 PNGs over a clean base.':'Use PNGs named front, right, profile and back. Use left or leftProfile for asymmetric art.'
    for(const k of ['x','y','scale','rotation'])el[k].value=reg?.[k]??(k==='scale'?1:0)
    el.mirror.checked=!!reg?.mirror
    el.source.textContent=reg?.name||(reg?'Current art':'No separate art')
    el.readiness.replaceChildren()
    for(const [key,title] of Object.entries(views)){
      const b=document.createElement('button')
      b.textContent=title+(variants[key]?.src?' ✓':key===actor.view?' · base':'')
      b.classList.toggle('is-active',key===view)
      b.onclick=()=>{view=key;showView()}
      el.readiness.append(b)
    }
    const image=media.get(reg?.src)
    const missing=shapes.mouthShapes.slice(0,7).filter(k=>!variants[view]?.mouthShapes?.[k])
    const speech=actor.kind==='tavi'&&!variants[view]?.src?'Built-in speech':missing.length?'Missing mouths · '+missing.join(' '):'Speech ready'
    const eyes=variants[view]?.eyeShapes||{}
    const brows=variants[view]?.browShapes||{}
    el.details.textContent=view==='back'?'Back views omit facial artwork.':speech+' · '+(eyes.blink?'Blink mapped':'No blink')+' · '+(brows.raised?'Brow raise mapped':'No brow raise')
    status(part?(image?'Drag to position this shape. Dedicated cels override mapped artwork.':'Import this shape. The preview uses available fallback artwork.'):'Drag to align the feet. Select Mouth, Eyes or Brows to map speech and expressions.')
    paint()
  }
  function updateView(){
    if(isPart()&&!currentArt()){status('Import an overlay to register this shape.');return}
    if(!variants[view]){
      if(!actor.src){status('Import an image to register this view.');return}
      variants[view]={src:actor.src,name:actor.name}
    }
    const reg=currentArt()
    for(const k of ['x','y','scale','rotation'])reg[k]=number(el[k],k==='scale'?1:0)
    reg.scale=clamp(reg.scale,.01,100);reg.mirror=el.mirror.checked
    paint()
  }
  function switchMode(views){
    register=views
    for(const n of root.querySelectorAll('[data-paint]'))n.hidden=register
    for(const n of root.querySelectorAll('[data-register]'))n.hidden=!register
    btn('views').classList.toggle('is-active',register);btn('cel').classList.toggle('is-active',!register)
    el.save.textContent=register?'Apply views':'Apply to shot'
    zoom=register?.84:1;dx=dy=0
    c.style.cursor=register?'move':'crosshair'
    if(register)showView()
    else{status('Paint on a local copy. Apply to save to the shot.');paint()}
  }
  function pickFiles(kind){
    el.file.value=''
    el.file.multiple=kind==='sequence'||kind==='batchView'
    el.file.onchange=()=>run(async()=>{
      const files=[...el.file.files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))
      if(!files.length)return
      if(files.length>120||files.reduce((sum,f)=>sum+f.size,0)>48*1024*1024)throw Error('Import up to 120 files and 48 MiB at a time.')
      if(register){
        const pending={}
        if(isPart()){
          const channel=el.channel.value
          const allowed=shapes[channel]
          const destination=view
          const selected=el.shape.value
          for(const f of files){
            const stem=f.name.replace(/\.[^.]*$/,'').toLowerCase().split(/[ ._-]+/).at(-1)
            const key=kind==='importView'?selected:allowed.find(k=>stem===k.toLowerCase())
            if(!key||pending[key])throw Error('Unknown or duplicate shape '+f.name+'. Use '+allowed.join(', ')+'.')
            let src=await readPng(f)
            const image=await resolve(src)
            if(image.width!==image.height){
              // Preserve the aspect ratio of cropped drawings. Stage them
              // near the face so the registration handles are visible.
              const art=page(),scale=Math.min(1,S/image.width,S/image.height)
              const width=image.width*scale,height=image.height*scale
              const y=channel==='mouthShapes'?255:channel==='eyeShapes'?195:152
              ctx(art).drawImage(image,(S-width)/2,clamp(y-height/2,0,S-height),width,height)
              src=art.toDataURL()
              await resolve(src)
            }
            pending[key]={...variants[destination]?.[channel]?.[key],name:f.name,src}
          }
          const entry=variants[destination]??={}
          entry[channel]={...entry[channel],...pending}
          el.shape.value=Object.keys(pending)[0]
          showView()
          return
        }
        for(const f of files){
          const stem=f.name.replace(/\.[^.]*$/,'').toLowerCase().replace(/[ _-]/g,'')
          const key=kind==='importView'?view:Object.keys(views).sort((a,b)=>b.length-a.length).find(k=>stem.endsWith(k.toLowerCase()))
          if(!key||pending[key])throw Error('Missing or duplicate view in '+f.name+'. Import this image separately.')
          const src=await readPng(f)
          await resolve(src)
          pending[key]={...variants[key],name:f.name,src}
        }
        Object.assign(variants,pending)
        view=Object.keys(pending)[0]
        showView()
        status(Object.keys(pending).length+' view(s) staged. Check each before applying.')
        return
      }
      const images=[]
      for(const f of files){
        const src=await readPng(f)
        const im=await resolve(src)
        const ink=page(),scale=Math.min(S/im.width,S/im.height)
        ctx(ink).drawImage(im,(S-im.width*scale)/2,(S-im.height*scale)/2,im.width*scale,im.height*scale)
        images.push({name:f.name,src:ink.toDataURL()})
        if(images.length===1)images[0].img=ink
        media.delete(src)
      }
      remember()
      if(kind==='sequence'){
        sequence=images
        layers=[layer('Color'),layer('Line',images[0].img)]
        selected=1
      }else{
        layers.splice(++selected,0,layer(images[0].name,images[0].img))
      }
      renderLayers()
    })
    el.file.click()
  }
  function makeCel(){
    const start=Math.floor(number(el.from,frame)),end=Math.floor(number(el.to,frame+1))
    if(start<0||start>=end||end>shot.duration)throw Error('Set a nonempty range within frames 0–'+shot.duration+' (end exclusive).')
    return {id:id(),start,end,target,name:el.title.value.trim()||targets[target],src:flatten(layers).toDataURL(),
      layers:layers.map(({name,hidden,opacity,img})=>({name,hidden,opacity,src:img.toDataURL()})),
      ...(source?.id?{sourceId:source.id}:{})}
  }
  async function save(command){
    if(busy)return
    if(command==='publish'){
      const cel=makeCel()
      if(!el.title.value.trim())throw Error('Give this drawing a name before publishing.')
      const asset={type:'expression',id:id(),name:cel.name,actorName:actor.name,view:pose.view,tags:[actor.name,pose.view,target],cel}
      await api('publish',{asset,requestId:id()})
      status('Published “'+asset.name+'”. Apply to use it here.')
      return
    }
    if(live&&live()!==p)throw Error('The episode changed. Publish this drawing to keep a copy, then reopen the editor.')
    if(actor.locked)throw Error('Unlock the actor first.')
    const before={cels:actor.cels,keys:actor.keys,views:actor.views,starterActions:actor.starterActions,actionReadiness:actor.actionReadiness}
    let label
    if(register){
      if(el.keyView.checked&&actor.keys?.some(k=>k.frame===frame&&k.locked))throw Error('The key at the playhead is locked.')
      actor.views=variants
      if(el.keyView.checked){
        const keys=[...(actor.keys||[])]
        const i=keys.findIndex(k=>k.frame===frame)
        if(i===-1)keys.push({frame,view})
        else keys[i]={...keys[i],view}
        actor.keys=keys.sort((a,b)=>a.frame-b.frame)
      }
      registerActions(actor,p.fps)
      label='Register character views'
    }else if(command==='release'){
      const hold=held(target)
      if(!hold)return
      actor.cels=expose(original,target,frame,hold.end,[])
      label='Release drawing'
    }else{
      const cel=makeCel()
      const step=Math.max(1,Math.round(number(el.step,1)))
      const cels=sequence.length?sequence.map(({name,src},i)=>({id:id(),name,src,target,start:cel.start+i*step,end:cel.start+(i+1)*step})):[cel]
      const overlap=original.some(c=>c.target===target&&c.start>=cel.start&&c.start<cel.end&&c!==held(target))
      if(overlap&&!window.confirm('This range includes another drawing. Replace drawings in the selected range?'))return
      actor.cels=expose(original,target,cel.start,cel.end,cels)
      label=command==='duplicate'?'Duplicate cel':sequence.length?'Import numbered cels':'Paint '+targets[target]
    }
    busy=true
    try {
      if(await commit(label)){close();return}
      Object.assign(actor,before)
    }catch(e){Object.assign(actor,before);throw e}
    finally{busy=false}
  }
  function point(e){
    const r=c.getBoundingClientRect()
    const sx=(e.clientX-r.left)*S/r.width,sy=(e.clientY-r.top)*S/r.height
    return {x:Math.round((sx-S/2-dx)/zoom+S/2),y:Math.round((sy-S/2-dy)/zoom+S/2),sx,sy}
  }
  function stroke(pt){
    const l=layers[selected],h=ctx(l.img)
    // Preview the complete stroke over a clean copy so a semitransparent
    // stroke keeps a uniform opacity where pointer samples overlap.
    drag.points.push(pt)
    h.clearRect(0,0,S,S);h.drawImage(drag.before,0,0)
    h.save()
    h.globalAlpha=+el.alpha.value/100;h.strokeStyle=el.ink.value
    h.lineWidth=+el.size.value;h.lineCap=h.lineJoin='round'
    if(tool==='erase')h.globalCompositeOperation='destination-out'
    h.beginPath();h.moveTo(drag.x,drag.y);h.lineTo(drag.x+.01,drag.y)
    for(const p of drag.points)h.lineTo(p.x,p.y)
    h.stroke()
    h.restore()
    paint()
  }
  function choose(name){
    tool=name
    box=null
    for(const b of root.querySelectorAll('[data-tool]'))b.classList.toggle('is-active',name===b.dataset.tool)
    el.hint.textContent=({brush:'Drag to paint.',erase:'Erase from the active layer.',fill:'Fill matching connected pixels.',pick:'Sample any visible color.',move:'Drag a rectangle. Drag inside to move it.',pan:'Drag the canvas to reposition.'})[name]
    c.style.cursor=name==='pan'?'grab':'crosshair'
    paint()
  }
  c.onpointerdown=e=>{
    if(drag||busy||!layers.length)return
    const at=point(e)
    const pan=(!register&&tool==='pan')||e.button===1
    const l=layers[selected]
    if(!pan&&!register&&tool==='pick'){
      el.ink.value=hex(...g.getImageData(at.sx,at.sy,1,1).data);choose('brush');return
    }
    if(!pan&&!register&&l.hidden){status('Show the selected layer to edit it.');return}
    c.focus({preventScroll:true})
    c.setPointerCapture(e.pointerId)
    drag={...at,dx,dy,action:pan?'pan':register?'align':tool}
    if(pan)return
    if(register){drag.ox=+el.x.value;drag.oy=+el.y.value;return}
    if(tool==='move'&&(!box||at.x<box.x||at.y<box.y||at.x>box.x+box.w||at.y>box.y+box.h)){
      drag.action='select';box=null;return
    }
    remember()
    drag.before=history.at(-1).layers[selected].img
    if(tool==='move'){drag.box={...box}}
    else if(tool==='fill')bucket(l.img,at,el.ink.value,+el.alpha.value/100)
    else{drag.points=[];stroke(at)}
    renderLayers()
  }
  c.onpointermove=e=>{
    const p=point(e)
    el.coords.textContent=p.x+', '+p.y
    if(!drag)return
    const x=p.x-drag.x,y=p.y-drag.y
    if(drag.action==='pan'){dx=drag.dx+p.sx-drag.sx;dy=drag.dy+p.sy-drag.sy}
    else if(drag.action==='align'){
      el.x.value=drag.ox+x;el.y.value=drag.oy+y;updateView()
    }else if(drag.action==='select'){
      box={x:Math.min(p.x,drag.x),y:Math.min(p.y,drag.y),w:Math.abs(x),h:Math.abs(y)}
    }else if(drag.action==='move'){
      const b=drag.box,h=ctx(layers[selected].img)
      h.clearRect(0,0,S,S);h.drawImage(drag.before,0,0);h.clearRect(b.x,b.y,b.w,b.h)
      box={...b,x:b.x+x,y:b.y+y}
      if(b.w&&b.h)h.drawImage(drag.before,b.x,b.y,b.w,b.h,box.x,box.y,b.w,b.h)
    }else if(drag.points){stroke(p);return}
    paint()
  }
  c.onpointerup=c.onlostpointercapture=c.onpointercancel=()=>{drag=null}
  function adjust(factor,x=S/2,y=S/2){
    const old=zoom
    zoom=clamp(zoom*factor,.25,8)
    dx=(dx+S/2-x)*zoom/old+x-S/2
    dy=(dy+S/2-y)*zoom/old+y-S/2
    paint()
  }
  c.onwheel=e=>{e.preventDefault();const p=point(e);adjust(e.deltaY>0?.85:1.18,p.sx,p.sy)}
  function changeLayer(delta){
    remember()
    const temp=layers.splice(selected,1)[0]
    selected+=delta
    layers.splice(selected,0,temp)
    renderLayers()
  }
  const commands={
    unmap(){
      if(isPart()&&currentArt())delete variants[view][el.channel.value][el.shape.value]
      showView()
    },
    cel:()=>switchMode(false),views:()=>switchMode(true),
    add(){remember();layers.splice(++selected,0,layer('Layer '+(layers.length+1)));renderLayers()},
    remove(){remember();layers.splice(selected,1);selected=Math.min(selected,layers.length-1);renderLayers()},
    up:()=>changeLayer(1),down:()=>changeLayer(-1),
    undo:()=>rollback(history,redo),redo:()=>rollback(redo,history),
    blank(){remember();layers=[layer('Color'),layer('Line')];selected=1;box=null;renderLayers()},
    reset(){el.x.value=el.y.value=el.rotation.value=0;el.scale.value=1;el.mirror.checked=false;updateView()},
    fit(){zoom=register?.84:1;dx=dy=0;paint()},
    in:()=>adjust(1.35),out:()=>adjust(1/1.35),
  }
  root.addEventListener('click',e=>{
    const {tool,color,dcAction:cmd}=e.target.dataset
    if(tool)choose(tool)
    if(color)el.ink.value=color
    if(cmd)run(()=>{
      if(commands[cmd])commands[cmd]()
      else if(['sequence','import','importView','batchView'].includes(cmd))pickFiles(cmd)
      else return save(cmd)
    })
  })
  root.addEventListener('keydown',e=>{
    if(register||drag||e.target.matches('input,select,textarea'))return
    const k=e.key.toLowerCase()
    if((e.ctrlKey||e.metaKey)&&['z','y'].includes(k)){
      e.stopPropagation();e.preventDefault()
      if(k==='z'&&!e.shiftKey)commands.undo()
      else commands.redo()
    }
  })
  el.opacity.onchange=()=>{remember();layers[selected].opacity=clamp(number(el.opacity,100),0,100)/100;renderLayers()}
  el.layerName.onchange=()=>{remember();layers[selected].name=el.layerName.value.trim()||'Layer';renderLayers()}
  el.target.onchange=()=>{
    drafts[target]={history,redo,layers,selected,sequence,title:el.title.value,from:el.from.value,to:el.to.value}
    target=el.target.value
    const draft=drafts[target]
    run(async()=>{
      await loadDrawing()
      if(!draft)return
      ;({history,redo,layers,selected,sequence}=draft)
      el.title.value=draft.title;el.from.value=draft.from;el.to.value=draft.to
      renderLayers()
    })
  }
  el.reuse.onchange=()=>{if(el.reuse.value!=='')run(()=>loadDrawing(allCels[el.reuse.value].cel,false))}
  el.pin.onchange=el.onion.onchange=el.ghost.onchange=paint
  el.size.oninput=()=>{el.sizeText.textContent=el.size.value+' px'}
  el.alpha.oninput=()=>{el.alphaText.textContent=el.alpha.value+'%'}
  el.size.oninput();el.alpha.oninput()
  el.from.onchange=el.step.onchange=el.to.onchange=renderLayers
  el.view.onchange=()=>{view=el.view.value;showView()}
  el.channel.onchange=el.shape.onchange=showView
  for(const k of ['x','y','scale','rotation','mirror'])el[k].oninput=updateView
  switchMode(false);choose('brush')
  run(()=>loadDrawing())
}

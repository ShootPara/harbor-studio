/**
 * Shared episode evaluator and 2D renderer. No clocks, random input or DOM dependencies.
 * Scene units are 1920 × 1080 (Y down); actors pivot at the feet. All angles are degrees.
 * UI and export pass the same project snapshot, integer episode frame and prepared media.
 */
import {paintTitle} from './director/titles.mjs'
import {drawGarden,drawFront,drawCapy} from './director/art.mjs'
const rad = Math.PI / 180;
const tau = 2 * Math.PI;
const clamp = (x, low, high) => Math.max(low, Math.min(x, high));
const mix = (a, b, t) => a + (b - a) * t;
function ease(t, curve) {
  if (curve === 'step' || curve === 'hold' || curve === 'stepped') return 0;
  if (curve === 'ease-in') return t * t;
  if (curve === 'ease-out') return t * (2 - t);
  if (curve === 'ease' || curve === 'smooth' || curve === 'ease-in-out') return t * t * (3 - 2 * t);
  return t;
}
const channels = ['x','y','zoom','scale','rotation','opacity','view','flip','hidden','z','arm','head','leg','expression','mouth','brow','blink','squat','bob','point','wave','footL','footR','liftL','liftR','swing','rearArm','offsetX','offsetY','rigFrame'];
channels.push('tilt');

// Preserve v1.0's primary cutout. Extra registrations are keyed by view.
// A baked actor keeps articulated controls for its other registered views.
export function cutoutAt(actor,view){
  if(actor.kind!=='image' && !(actor.kind==='rig' && actor.rigView && actor.rigView!==view))return null;
  return actor.cutout?.view===view?actor.cutout:actor.cutouts?.[view]??null;
}
export function setCutouts(actor,groups){
  const [primary,...others]=groups;
  if(primary) actor.cutout=primary;
  else delete actor.cutout;
  if(others.length) actor.cutouts=Object.fromEntries(others.map(group=>[group.view,group]));
  else delete actor.cutouts;
}
export function actorControls(actor,view=actor.view||'right'){
  if(actor.kind==='capybara')return {label:'Capybara',views:['right','left'],expressions:['neutral','happy','sad','angry','surprised','blink'],
    arm:false,rearArm:false,leg:false,head:true,mouth:false,point:false,mapped:true};
  const native=actor.kind==='tavi'&&!actor.src;
  const part=cutoutAt(actor,view);
  const art=view==='back'?null:actor.views?.[view];
  const views=native?['front','right','profile','back','left','leftProfile']:Object.keys(actor.views||{}).filter(k=>sourceOf(actor.views[k]));
  const base=actor.rigView||actor.view||'front';
  if(!views.includes(base))views.unshift(base);
  const expressions=view==='back'?['neutral']:native?['neutral','happy','sad','angry','surprised','blink']:
    [...new Set(['neutral',...Object.keys(art?.eyeShapes||{}),...Object.keys(art?.browShapes||{}).filter(k=>!['raised','lowered'].includes(k))])];
  const arm=native||!!part?.arm,leg=native||!!(part?.leg||part?.rearLeg),head=native||!!part?.head;
  return {label:native?'Articulated':part?'Layered cutout':actor.frames?.length?'Baked rig':actor.kind==='prop'?'Prop':'Flat artwork',
    views,expressions,arm,rearArm:native||!!part?.rearArm,leg,head,mouth:canSpeak(actor,view),point:arm,mapped:!!part||native||expressions.length>1};
}

/** Keep the character's generated library portable across shots and editions.
 * Only a baked performance or an articulated actor can supply limb motion.
 * Imported poses move rigidly about their original ground registration. */
export function registerActions(actor,fps=24){
  const bake=actor.frames?.length||0;
  const base=actor.rigView||actor.view||'front';
  const views=Object.keys(actor.views||{}).filter(k=>sourceOf(actor.views[k]));
  if((bake||actor.src)&&!views.includes(base))views.unshift(base);
  const bird=actor.kind==='tavi'&&!actor.src;
  const capy=actor.kind==='capybara';
  if(capy)views.push('right','left');
  if(bird)for(const v of ['front','right','profile','back'])if(!views.includes(v))views.push(v);
  const duration=Math.max(4,Math.round(fps));
  const generated=[],gaps=[];
  const fixed=bake?[{frame:0,rigFrame:0}]:[];
  const first=k=>({frame:0,...fixed[0],...k});
  const add=(recipe,name,type='custom',keys=[],options={})=>{
    const spec={recipe,name,type,kind:actor.kind,keys,duration,sourceDuration:duration,recipeVersion:1,
      rigRevision:actor.rigRevision??actor.revision??0,origin:'starter',...options};
    generated.push({...spec,id:'starter:'+actor.id+':'+recipe,generatedSpec:JSON.stringify(spec)});
  };
  if(bird||views.length){
    add('hold','Hold pose','custom',fixed);
    if(capy){
      for(const type of ['idle','walk','sit','rest','nod'])add(type,type[0].toUpperCase()+type.slice(1),type,[],type==='walk'?{stride:106,travel:212*(actor.scale||1)}:{});
    }else if(bird){
      for(const type of ['idle','wave','walk','sit','stand','point','nod'])add(type,type[0].toUpperCase()+type.slice(1),type);
    }else{
      const mid=Math.floor(duration/2);
      add('sway','Gentle sway','custom',[first({tilt:0,curve:'smooth'}),{frame:mid,tilt:2,curve:'smooth'},{frame:duration-1,tilt:0}]);
      add('react','Lean back','custom',[first({tilt:0,curve:'smooth'}),{frame:Math.floor(duration/4),tilt:-7,curve:'smooth'},{frame:duration-1,tilt:0}]);
      const parts=views.map(view=>cutoutAt(actor,view)).filter(Boolean);
      if(parts.length){
        add('idle','Breathe','idle');
        if(parts.some(part=>part.arm)){
          add('wave','Wave','wave');
          add('point','Point','point');
        }else gaps.push('Add the front arm for a wave.');
        if(parts.some(part=>part.head))add('nod','Nod','nod');
        const part=parts.find(set=>set.leg&&set.rearLeg);
        if(part){
          const reach=Math.min(...[part.leg,part.rearLeg].map(s=>Math.hypot(s.tipX-s.x,s.tipY-s.y)));
          add('walk','Walk','walk',[],{stride:Math.max(8,Math.round(reach*.65)),repeat:true});
        }else gaps.push('Map both legs for walking.');
      }else gaps.push('Use Build cutout or bake limb gestures in Rig.');
    }
  }else gaps.push('Import visible art.');
  if(views.length>=2){
    add('turn','Turn through views','turn',fixed,{views});
    for(const v of views)add('face-'+v,'Face '+v,'custom',[first({view:v})]);
  }else gaps.push('Add a second view for turns.');
  const animation=actor.rigDoc?.animations?.find(x=>x.id===actor.rigAnimation);
  const moving=bake>1&&actor.frames.some(src=>src!==actor.frames[0]);
  if(moving)add('bake',animation?.name||'Baked performance','rig',[],{duration:bake,sourceDuration:bake,repeat:true,rigAnimation:actor.rigAnimation});
  else if(bake)gaps.push('Bake moving frames for a loop.');
  const art=actor.views?.[actor.view||base];
  if(!bird&&art?.eyeShapes?.blink)add('blink','Blink','custom',[first({expression:'neutral'}),
    {frame:Math.floor(duration*.4),expression:'blink'},{frame:Math.ceil(duration*.6),expression:'neutral'}]);
  // Generated copies carry their original specification so user changes
  // survive a fresh import. Placed clips and project actions never change.
  const custom=(actor.starterActions||[]).filter(({generatedSpec,id,...item})=>
    !generatedSpec||generatedSpec!==JSON.stringify(item));
  actor.starterActions=[...custom,...generated.filter(a=>!custom.some(c=>c.id===a.id||c.recipe===a.recipe))];
  actor.actionReadiness={views,bakedFrames:bake,articulated:bird||capy,confidence:bird||moving||capy?'verified motion':views.length?'registered art':'missing art',gaps};
  return actor;
}
function sample(source, keys, frame, useBase = true) {
  const result = {};
  for (const key of channels) {
    let from = useBase ? source[key] : undefined;
    let start = 0, curve = 'linear', end = Infinity, to;
    for (const k of keys || []) {
      if (k[key] == null) continue;
      if (k.frame <= frame && k.frame >= start) {
        start = k.frame;
        from = k[key];
        curve = k.curve || k.ease;
      } else if (k.frame > frame && k.frame < end) {
        to = k[key];
        end = k.frame;
      }
    }
    if (from != null) result[key] = typeof from === 'number' && typeof to === 'number'
      ? mix(from, to, ease((frame - start) / (end - start), curve)) : from;
  }
  return result;
}
export function camera(shot, frame) {
  const cam = shot.camera || {};
  const result = {x:0, y:0, zoom:1, ...sample(cam, cam.keys, frame)};
  result.zoom = Math.max(.01, result.zoom);
  return result;
}

export function actionTiming(clip, frame, fps=24) {
  const span = Math.max(1, clip.end - clip.start);
  const time = clamp(frame - clip.start, 0, span);
  const duration = Math.max(1, clip.sourceDuration || clip.duration || (clip.repeat ? fps : span));
  const head = Math.max(0, clip.trimStart || 0);
  const playable = Math.max(1, duration - head - (clip.trimEnd || 0));
  const copies=typeof clip.repeat==='number' && clip.repeat>0 ? clip.repeat : 0;
  const speed = clip.timing==='fit' ? playable/span : clip.speed ?? (copies ? copies*playable/span : clip.repeat ? 1 : playable/span);
  const raw = Math.max(0,clip.sourceOffset||0) + time * speed;
  const cursor = Math.abs(raw-Math.round(raw))<1e-9 ? Math.round(raw) : raw;
  const local = head + (clip.repeat ? cursor % playable : Math.min(cursor, playable - .00001));
  return {span,duration,head,playable,local,phase:local/duration,speed};
}

function actionPose(clip, frame, base, fps) {
  const {phase,local} = actionTiming(clip,frame,fps);
  const angle = phase * tau;
  const name = (clip.type || clip.name || '').toLowerCase();
  const p = {};
  if (name === 'rig') {
    p.rigFrame = Math.floor(local);
  } else if (name === 'walk') {
    // Opposite stance phases. The soles move backwards at constant speed during
    // contact; during swing the airborne leg comes forward in a smooth arc.
    const stride = clip.stride ?? 130;
    for (const [side, t] of [['L',phase],['R',(phase+.5)%1]]) {
      const ground = t < .5;
      const swing = Math.max(0, (t - .5) * 2);
      p['foot'+side] = stride * (ground ? .5 - 2*t : ease(swing,'smooth') - .5);
      p['lift'+side] = ground ? 0 : Math.sin(Math.PI * swing) * 39;
    }
    p.bob = -7 + 7 * Math.cos(2 * angle);
    p.arm = 16 - 30 * Math.cos(angle);
    p.rearArm = 12 + 30 * Math.cos(angle);
    p.head = 2 * Math.sin(2 * angle);
    p.swing = 5 * Math.cos(angle);
  } else if (name === 'wave') {
    const envelope = ease(clamp(Math.min(phase, 1 - phase) * 5, 0, 1),'smooth');
    p.arm = envelope * (127 + 19 * Math.sin(angle * 2.5));
    p.wave = envelope > .35;
    p.head = -6 * envelope;
  } else if (name === 'point' || name === 'point-right') {
    p.arm = 102;
    p.point = true;
    p.head = -4;
  } else if (name === 'idle' || name === 'rest') {
    p.bob = -3 - 3*Math.sin(angle);
    p.arm = 6 + 3*Math.cos(angle);
  } else if (name === 'nod') {
    p.head = 7 * (1-Math.cos(angle));
  } else if (name === 'sit' || name === 'stand') {
    p.squat = ease(name === 'sit' ? phase : 1 - phase,'smooth');
    p.bob = 62 * p.squat;
  } else if (name === 'turn') {
    const sequence = clip.views || ['front','right','profile','back'];
    const start = Math.max(0, sequence.indexOf(base.view));
    p.view = clip.toView ? (phase < .5 ? base.view : clip.toView)
      : sequence[(start + Math.floor(Math.min(.999,phase) * sequence.length)) % sequence.length];
  }
  return {...p, ...sample({}, clip.keys, local)};
}
export function joinInterval(clips, right) {
  const left=clips.find(c=>c!==right && !c.muted && c.end===right.start);
  const len=Math.max(0,Math.floor(right.bridge ?? 0));
  if(!left || !len || right.muted)return null;
  const start=Math.max(left.start,right.start-Math.floor(len/2));
  const end=Math.min(right.end,right.start+Math.ceil(len/2));
  const change=clamp(right.switchFrame??right.start,start,end);
  return {left,start,end,change};
}
function travel(actor, frame) {
  let delta=0;
  for(const clip of actor.clips || []) if(!clip.muted && frame>=clip.start)
    delta+=(clip.travelOffset||0)+(clip.travel||0)*clamp((frame-clip.start)/Math.max(1,clip.end-clip.start),0,1);
  return delta;
}
function rootX(actor, base, frame) {
  return sampleN(actor.keys||[],frame,'x',base.x)+travel(actor,frame);
}
function atClip(actor, base, frame, fps) {
  const clips = actor.clips || [];
  const out = {...base};
  for (const c of clips) {
    if (frame >= c.start && frame < c.end && !c.muted)
      Object.assign(out, actionPose(c, frame, base, fps));
  }
  for (const right of clips) {
    const interval=joinInterval(clips,right);
    if(!interval)continue;
    const {left,start,end,change}=interval;
    if (frame < start || frame >= end) continue;
    const a = actionPose(left,start,base,fps);
    const b = actionPose(right,end,base,fps);
    const t = ease((frame-start)/(end-start), right.bridgeEase || 'smooth');
    const moving = new Set([...Object.keys(a),...Object.keys(b)]);
    for (const key of moving) {
      const from = a[key] ?? base[key], to = b[key] ?? base[key];
      out[key] = typeof from === 'number' && typeof to === 'number'
        ? mix(from,to,t) : frame < change ? from : to;
    }
    // Hold the selected grounded foot at its world position while the torso
    // finishes its travel. Release into the destination pose after the switch.
    const contact=right.contact;
    if(contact && contact!=='free'){
      const side=contact==='auto' ? (a.liftL>a.liftR?'R':'L') : contact;
      if(['L','R'].includes(side)){
        const release=ease(clamp((frame-change)/Math.max(1,end-change),0,1),'smooth');
        const facing=(base.flip?-1:1)*(['left','leftProfile','profile-left'].includes(base.view)?-1:1);
        const plant=(a['foot'+side]||0)+(rootX(actor,base,start)-rootX(actor,base,frame))*facing/(base.scale||1);
        out['foot'+side]=mix(plant,b['foot'+side]||0,release);
        out['lift'+side]=mix(a['lift'+side]||0,b['lift'+side]||0,release);
      }
    }
    if(right.bridgeKeys?.length){
      // Interpolate edited numeric channels between their generated endpoints.
      // Do not snap to or from the manual pose at either side of the join.
      const finish={...base,...b,frame:end-start};
      const controls=[...right.bridgeKeys,finish];
      for(const channel of new Set(right.bridgeKeys.flatMap(k=>Object.keys(k)))){
        if(!channels.includes(channel))continue;
        const initial=a[channel]??base[channel];
        out[channel]=sampleN(controls,frame-start,channel,initial);
      }
    }
  }
  return out;
}
const neutral = {x:960, y:940, rotation:0, scale:1, view:'right', flip:false, hidden:false, opacity:1,
  arm:0, head:0, leg:0, brow:0, bob:0, squat:0, footL:0,footR:0,liftL:0,liftR:0,swing:0,rearArm:0,
  expression:'neutral', mouth:'X', blink:false, point:false, wave:false,offsetX:0,offsetY:0};
export function pose(actor, frame, fps = 24) {
  const base = {...neutral, ...sample(actor,[],0)};
  const out = atClip(actor, base, frame, fps);
  // Manual acting keys take ownership at their first key. A future raised
  // wing should not erase the arm swing from a preceding walk. Travel and
  // camera channels can interpolate from the initial placement at frame 0.
  const placement = {x:base.x,y:base.y,scale:base.scale,rotation:base.rotation,opacity:base.opacity};
  for (const [key,value] of Object.entries(sample(placement,actor.keys,frame)))
    if (actor.keys?.some(k=>k[key]!=null)) out[key]=value;
  out.x += out.offsetX + travel(actor,frame);
  out.y += out.offsetY;
  out.rotation += out.tilt||0;
  return out;
}
export function basePosition(actor,frame,x,y,fps=24,shot) {
  const link=attachment(actor,frame);
  if(link){
    if(!link.parentId)return {x,y};
    const parent=shot?.actors.find(a=>a.id===link.parentId);
    if(!parent)throw Error('Select a shot containing this attachment’s parent.');
    const p=actorPose(shot,parent,frame,fps);
    const anchor=link.part==='root'?p:hand(p,parent);
    return {x:x-anchor.x,y:y-anchor.y};
  }
  const p=pose(actor,frame,fps);
  return {x:x-travel(actor,frame)-p.offsetX,y:y-p.offsetY};
}
function sampleN(keys,frame,key,initial) {
  let prev, next;
  for (const k of keys) if (k[key] != null) {
    if (k.frame <= frame && (!prev || prev.frame <= k.frame)) prev = k;
    else if (k.frame > frame && (!next || k.frame < next.frame)) next = k;
  }
  const from = prev?.[key] ?? initial;
  const start = prev?.frame ?? 0;
  return next && typeof from === 'number' && typeof next[key] === 'number'
    ? mix(from,next[key],ease((frame-start)/(next.frame-start), prev?.curve || prev?.ease)) : from;
}
function rotate(x,y,d) {
  const c = Math.cos(d * rad), s = Math.sin(d * rad);
  return [x*c-y*s,x*s+y*c];
}
function attachment(actor,frame){
  let active;
  for(const item of actor.attach||[])if(item.frame<=frame&&(!active||item.frame>=active.frame))active=item;
  return active;
}
export function hand(p,actor) {
  const arm=actor&&cutoutAt(actor,p.view)?.arm;
  if(arm){
    const [x,y]=rotate(arm.tipX-arm.x,arm.tipY-arm.y,-p.arm);
    const factor=(actor.height||600)/640;
    const view=actor.views?.[p.view]||{};
    const scale=view.scale??1;
    const [ox,oy]=rotate((arm.x+x-320)*factor*scale*(view.mirror?-1:1),(arm.y+y-640)*factor*scale,view.rotation||0);
    const [dx,dy]=rotate((ox+(view.x||0))*p.scale*(p.flip?-1:1),(oy+(view.y||0)+p.bob)*p.scale,p.rotation);
    return {x:p.x+dx,y:p.y+dy};
  }
  if(actor&&actor.kind!=='tavi')return {x:p.x,y:p.y};
  const direction=(['left','leftProfile','profile-left'].includes(p.view)?-1:1)*(p.flip?-1:1);
  const shoulder=['profile','leftProfile','profile-left'].includes(p.view)?63:96;
  const [x,y] = rotate(0,177,-p.arm);
  const [dx,dy] = rotate((shoulder+x)*direction*p.scale,(-273+p.bob+y)*p.scale,p.rotation);
  return {x:p.x+dx,y:p.y+dy};
}
export function actorPose(shot, actor, frame, fps = 24, visited = new Set()) {
  const out = pose(actor, frame, fps);
  if (visited.has(actor.id)) throw new Error('Attachment cycle: ' + actor.id);
  const link=attachment(actor,frame);
  if (link) {
    const parent = shot.actors.find(a => a.id === link.parentId);
    if (link.parentId && !parent) throw new Error('Missing attachment parent: ' + link.parentId);
    let anchor = {x:0,y:0};
    if (parent) {
      visited.add(actor.id);
      const parentPose = actorPose(shot,parent,frame,fps,visited);
      anchor = link.part === 'root' ? parentPose : hand(parentPose,parent);
    }
    for (const key of ['x','y']) {
      const later = actor.keys?.filter(k => k.frame >= link.frame && k[key] != null && attachment(actor,k.frame)===link) || [];
      out[key] = anchor[key] + sampleN([{frame:link.frame,[key]:link[key] ?? 0}, ...later],frame,key,0);
    }
  }
  return out;
}

export async function prepare(project, loadImage) {
  const cache = new Map();
  const load = async src => {
    if (typeof src !== 'string' || !src.startsWith('data:image/') || cache.has(src)) return;
    cache.set(src,null);
    const image = await loadImage(src);
    if (!image?.width || !image?.height) throw new Error('Cannot decode embedded artwork');
    cache.set(src,image);
  };
  for (const shot of project.shots) {
    await load(shot.background);
    for (const actor of shot.actors || []) {
      await load(actor.src);
      for(const group of [actor.cutout,...Object.values(actor.cutouts||{})])
        for(const part of Object.values(group||{}))await load(part?.src);
      for (const src of actor.frames || []) await load(src);
      for (const view of Object.values(actor.views || {})) {
        await load(view?.src ?? view);
        for(const channel of ['mouthShapes','eyeShapes','browShapes'])
          for(const art of Object.values(view?.[channel]||{}))await load(art?.src??art);
      }
      for (const cel of actor.cels || []) await load(cel.src);
      for (const clip of actor.clips || []) for (const cel of clip.cels || []) await load(cel.src);
    }
  }
  for(const action of project.actions||[])for(const cel of action.cels||[])await load(cel.src);
  return cache;
}


// The practice kit consists entirely of original vector artwork. This tiny path
// reader uses the same canvas primitives on WebView2 and the offline renderer.
const paths = new Map();
function trace(ctx, d) {
  let steps = paths.get(d);
  if (!steps) {
    steps = d.match(/[MLQCZ][^MLQCZ]*/g).map(op => [op[0], ...op.slice(1).trim().split(/[,\s]+/).map(Number)]);
    if (paths.size < 1536) paths.set(d, steps);
  }
  ctx.beginPath();
  for (const [kind,x,y,u,v,m,n] of steps) {
    if (kind === 'M') ctx.moveTo(x,y);
    if (kind === 'L') ctx.lineTo(x,y);
    if (kind === 'Q') ctx.quadraticCurveTo(x,y,u,v);
    if (kind === 'C') ctx.bezierCurveTo(x,y,u,v,m,n);
    if (kind === 'Z') ctx.closePath();
  }
}
function pens(ctx) {
  const paint = (fill,stroke,width) => {
    if (fill) {ctx.fillStyle = fill; ctx.fill();}
    if (stroke) {ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke();}
  };
  const path = (d,fill,stroke,width = 5) => { trace(ctx,d); paint(fill,stroke,width); };
  const line = (d,color,width=4) => path(d,null,color,width);
  const oval = (x,y,a,b,fill,stroke,width=4) => {
    ctx.beginPath(); ctx.ellipse(x,y,a,b,0,0,tau); paint(fill,stroke,width);
  };
  const rect = (x,y,w,h,c) => {ctx.fillStyle=c; ctx.fillRect(x,y,w,h);};
  const grad = (top,bottom,...colors) => {
    const g = ctx.createLinearGradient(0,top,0,bottom);
    colors.forEach((c,i) => g.addColorStop(i/(colors.length-1),c));
    return g;
  };
  return {path,line,oval,rect,grad};
}
function place(ctx,x,y,s,fn) {
  ctx.save(); ctx.translate(x,y); ctx.scale(s,s); fn(); ctx.restore();
}

function scenery(ctx, tower, seconds, offset, finitePier=false) {
  const {path,line,oval,rect,grad} = pens(ctx);
  const pink = '#ffb991';
  const cream = '#fff2ce';
  const dark = '#244058';
  const sea = '#1d8193';
  rect(-4000,-4000,10000,9000,grad(-80,565,'#42abcc','#89d5de','#ffdfa9'));
  ctx.save();
  if (tower) {
    ctx.translate(960,817);
    ctx.scale(1.53,1.53);
    ctx.translate(-1432,-568);
  }
  ctx.translate(offset,0);
  // Broken sunlight behind the clouds
  const sunX = tower ? 1710 : 1300, sunY = tower ? 202 : 205;
  for (const r of [187,140,94]) oval(sunX,sunY,r,r,'#fff1bc24');
  oval(sunX,sunY,82,82,'#fff7cf');
  function cloud(x,y,s) {
    place(ctx,x,y,s,() => {
      path('M-11 16 Q-12 -2 21 -3 Q23 -40 78 -35 C76 -124 213 -146 241 -53 Q281 -57 292 -22 Q350 -34 362 5 Q418 2 429 17 Z', '#fff8dc');
      path('M-11 16 Q9 5 32 7 Q37 -16 73 -12 C91 -57 128 -60 155 -41 Q202 -77 241 -19 Q265 -31 285 -1 Q313 -7 332 13 L405 17 Z','#ffe3bb');
      line('M-68 34 L65 34 M99 34 L224 34 M316 32 L380 32',cream,6);
    });
  }
  cloud(38+seconds*2.7,214,1.2); cloud(549+seconds*1.3,268,.52);
  cloud(1012+seconds*2.2,354,.76); cloud(1544+seconds*2.8,226,1.4);
  cloud(-440+seconds*1.4,344,1.6); cloud(467+seconds*2,95,.34);
  cloud(1926+seconds*1.2,389,.85);
  for (const [x,y,s] of [[723,113,1],[797,95,.62],[849,132,.56],[1206,275,.6],[1242,259,.38],[1645,337,.7]]) {
    place(ctx,x+seconds*6,y,s,()=>line('M-32 -10 Q-9 -10 0 6 Q11 -13 31 -18','#34677a',5));
  }
  path('M-2000 507 L100 424 Q170 410 272 449 Q340 426 391 450 Q470 415 578 460 Q669 401 760 448 Q850 410 910 450 Q1020 401 1165 467 Q1334 408 1510 462 Q1654 361 1770 420 Q1900 318 2030 421 L3900 464 L3900 568 L-2000 568Z','#a4c8c1');
  path('M-2000 465 Q45 331 132 372 Q279 325 438 459 Q538 449 696 529 L-2000 528Z','#77adae');
  path('M636 526 Q735 452 849 485 Q915 458 1021 501 L1152 530 Z M1288 545 Q1470 433 1603 483 Q1702 405 1790 437 Q1931 360 2077 430 L4000 523 L4000 557 Z','#7cb5b1');
  path('M-2000 453 L131 419 L350 463 L495 452 L584 519 L-2000 550Z','#4b8f94');
  function cottage(x,y,s,c) {
    place(ctx,x,y,s,() => {
      rect(-21,-42,81,46,c);
      rect(-24,-42,37,46,'#ffe9bc');
      path('M-24 -41 L-6 -62 L14 -41Z','#ffe9bc');
      rect(29,-67,8,16,'#b66f5d');
      path('M-6 -63 L45 -63 L67 -39 L13 -39Z','#bf6250');
      line('M-28 -39 L-6 -64 L14 -39','#9f5550',4);
      rect(-10,-26,11,26,'#466572');
      rect(24,-28,11,15,'#438398');
      rect(42,-28,11,15,'#438398');
    });
  }
  for (const [x,y,s] of [[55,413,1.2],[153,448,.94],[238,478,.85],[289,454,.7],[333,480,.9],[418,497,.64],[505,504,.6],[1722,450,.97],[1833,430,.9],[1906,430,.74]])
    cottage(x,y,s,'#efb688');
  for (let k=0;k<20;k++) {
    oval(k*28,467+(k%4)*7+(k/20)*40,30,20,k%2?'#428386':'#387887');
  }
  ctx.restore();
  const horizon=tower?744:519;
  rect(-3500,horizon,9000,4500,grad(horizon,tower?1100:920,'#80d5cb','#30abc1','#106d90'));
  function hash(n) { const x=Math.sin(n*13.735)*3442; return x-Math.floor(x); }
  for(let i=0;i<240;i++){
    const x=hash(i+45)*3000-500, y=horizon+hash(i+399)*500;
    const w=hash(i)*98+15;
    oval(x+Math.sin(i+seconds*.79)*8,y,w,i%3+1,i%4===0?'#fffbd780':'#1285a447');
  }
  for(let i=0;i<42;i++) {
    const y=horizon+i*6;
    const x=(tower?1370:1290)+(hash(i+260)-.5)*(120+i*9)+Math.cos(seconds+i)*6;
    oval(x,y,10+hash(i+1)*49,2+hash(i+7)*2,'#fff7c8aa');
  }
  function boat(x,y,s) {
    place(ctx,x,y+2*Math.sin(seconds*2+x),s,()=>{
      line('M4 0 L4 -108',dark,3);
      path('M-56 -12 L-1 -105 L-1 -12 Z','#fff4d4');
      path('M11 -94 Q53 -42 50 -12 L10 -12 Z','#fff9e4');
      path('M9 -95 L38 -106 L9 -110Z','#e25841');
      path('M-59 -4 L63 -7 L46 10 L-42 10 Z','#33526b');
      line('M-82 10 L66 10','#dff5df',5);
      line('M-40 17 L44 17 M-30 26 L27 26','#14788680',4);
    });
  }
  if(tower) {
    boat(131+seconds*6,883,1.45);
    boat(335+seconds*3,790,.66);
    boat(1790-seconds*9,929,1.78);
  } else {
    boat(534+seconds*6,612,.97); boat(703+seconds*3,572,.55); boat(1870-seconds*9,714,1.38);
  }
  ctx.save();
  if (tower) {
    ctx.translate(960,817);
    ctx.scale(1.53,1.53);
    ctx.translate(-1432,-568);
  }
  if(finitePier&&!tower)ctx.translate(258,0);
  // Basalt promontory, keeper's cottage, and an alternating coral / ivory daymark
  path('M1084 590 L1150 565 L1212 539 L1240 503 L1326 500 L1359 474 L1541 481 L1581 500 L1669 516 L1704 557 L1766 586 Z','#467980');
  path('M1084 590 L1150 565 L1192 557 L1216 582 L1275 561 L1314 575 L1364 538 L1448 521 L1476 554 L1518 530 L1590 535 L1611 573 L1660 543 L1766 586 Z','#2c5767');
  path('M1164 563 L1235 507 L1288 493 L1310 472 L1371 473 L1422 459 L1597 482 L1670 515 L1703 552 Q1664 522 1604 533 Q1529 495 1459 520 Q1291 511 1164 563 Z','#7aa06d');
  path('M1225 522 Q1289 459 1374 470 L1427 447 L1582 475 L1670 516 Q1619 505 1544 501 Q1353 468 1225 522Z','#b0bd68');
  for(let i=0;i<17;i++) oval(1249+i*22,499+Math.sin(i*.48)*17,14,7,i%2?'#588e69':'#436e62');
  cottage(1541,481,1.32,pink);
  place(ctx,1426,485,.93,()=>{
    path('M-71 0 L-41 -273 L41 -273 L71 0 Q0 20 -71 0 Z','#fff1ce','#704e43',3);
    path('M-61 -92 L-53 -161 Q0 -151 53 -161 L61 -92 Q0 -77 -61 -92 Z M-47 -216 L-41 -273 L41 -273 L47 -216 Q0 -204 -47 -216Z','#ee6041');
    path('M13 -270 L41 -270 L71 0 Q46 7 22 8 Z','#8e43583e');
    for (const y of [-241,-179,-115]) {
      oval(-17,y,9,15,dark);
      line('M-17 -247 L-17 -238','#69bbc8',3);
      line('M-31 -219 L-3 -219','#fff4ce',3);
    }
    oval(-22,-44,19,20,dark); rect(-41,-45,38,50,dark);
    rect(-34,-43,25,49,'#b34a35');
    oval(-14,-17,2,2,cream);
    path('M-78 -288 L79 -288 L63 -266 L-63 -266 Z',dark);
    rect(-41,-348,82,59,dark);
    rect(-34,-344,66,48,'#ffe59d');
    oval(0,-321,16,18,'#ffffe7');
    for(let x=-24;x<29;x+=24) rect(x-2,-347,4,55,dark);
    path('M-59 -348 Q-55 -362 -8 -385 L8 -385 Q52 -366 59 -348Z','#d94a30',dark,4);
    line('M-61 -346 L61 -346 M0 -385 L0 -420',dark,5);
    oval(0,-390,7,7,'#ffbc43',dark,2);
    path('M0 -416 L-74 -430 L-57 -415 L-78 -407 L0 -399 Z','#e44930');
    line('M-73 -286 L-73 -315 L73 -315 L73 -286',dark,4);
    for(let i=-2;i<=2;i++) line('M'+i*26+' -315 L'+i*26+' -288',dark,3);
    if (tower) {
      const glow=ctx.createRadialGradient(0,-320,2,0,-320,64);
      glow.addColorStop(0,'#ffffed'); glow.addColorStop(1,'#ffda6400');
      oval(0,-320,64,64,glow);
    }
  });
  path('M1019 594 L1160 581 L1138 590 L1459 582 L1521 591 L1801 583 L1759 596 L1593 596 L1512 601Z','#e8f9d9');
  for(let i=0;i<10;i++) oval(1450+(hash(i+164)-.5)*216,610+i*4,20+hash(i+47)*89,2,'#1469854a');
  ctx.restore();
  if (tower) return;
  if(finitePier){
    path('M1480 778 L1510 778 L1760 1320 L1720 1320 Z','#874738','#633e36',6);
    ctx.save();
    ctx.beginPath();ctx.moveTo(-2500,400);ctx.lineTo(1330,400);
    ctx.lineTo(2296,2680);ctx.lineTo(-2500,2680);ctx.closePath();ctx.clip();
  }
  // Weathered teak pier boards with perspective seams.
  rect(-2500,776,7500,2700,grad(776,1110,'#f6bb78','#d48759'));
  line('M-2500 778 L4500 778','#804933',8);
  for(let i=-8;i<=15;i++){
    const x = i*165;
    const slope=(x-960)*.001;
    line('M'+x+' 780 L'+(x+slope*1900)+' 2680','#975445',6);
    line('M'+(x+7)+' 780 L'+(x+slope*1900+7)+' 2680','#ffd28b',5);
    for(let r=0;r<4;r++) {
      const y=821+70*r+hash(i+r+674)*18;
      oval(x+72+(y-780)*slope,y,18+hash(i+28+r)*27,3,'#b768455c');
    }
    for(const y of [795,1030]) {
      oval(x+20+(y-780)*slope,y,5,3,'#825047');
      oval(x+147+(y-780)*slope,y,5,3,'#825047');
    }
  }
  if(finitePier){
    ctx.restore()
    line('M1490 778 L1720 1320','#fff0b0',7)
    ctx.save()
    ctx.scale(.844,1)
    ctx.beginPath();ctx.rect(-2500,0,4288,1200);ctx.clip()
  }
  line('M-15 622 Q245 827 614 651 Q932 832 1157 652 Q1440 821 1739 614 Q1870 726 2097 615','#794737',14);
  line('M-15 619 Q245 824 614 648 Q932 829 1157 649 Q1440 818 1739 611 Q1870 723 2097 612','#f8cd8b',8);
  for(const [x,y,s] of [[50,558,1.06],[614,604,.84],[1157,604,.84],[1739,555,1.06]]) {
    place(ctx,x,y,s,()=>{
      rect(-38,0,76,214,grad(0,215,'#af6646','#6e4240'));
      rect(-39,0,21,214,'#d48c57');
      rect(25,0,14,214,'#6c4540');
      line('M-24 81 Q-19 154 -27 198 M5 89 L6 169','#814734',4);
      for(let k=0;k<3;k++){
        place(ctx,0,34+13*k,1,()=>line('M-41 0 Q-5 8 41 -3',k===0?'#ffe4a9':'#deab60',12));
      }
      oval(0,2,39,9,'#f0b775','#794436',4);
      oval(3,2,19,4,'#c4864a');
    });
  }
  if(finitePier)ctx.restore();
}


function bird(ctx,p,hide) {
  const {path,line,oval,rect,grad} = pens(ctx);
  const ink='#172e43', black='#11263b', light='#fff8dc', white='#fffff6';
  const ocean='#266387', shadow='#234363', navy='#193753', gold='#ffb52f', orange='#f37b23', red='#ea5040';
  const left = p.view === 'left' || p.view === 'profile-left' || p.view === 'leftProfile';
  ctx.save();
  if (left) ctx.scale(-1,1);
  const back = p.view === 'back';
  const profile = p.view === 'profile' || p.view === 'profile-left' || p.view === 'leftProfile';
  const front = p.view === 'front';
  const h = p.bob;
  function foot(side) {
    const a=side==='L' ? -1 : 1;
    const x=a*(profile ? 15 : 51)+p['foot'+side]+a*(Math.sin(p.leg*rad)*55+p.squat*35);
    const y=-27-p['lift'+side]-Math.abs(Math.sin(p.leg*rad))*8;
    const start=a*50;
    const leg='M'+start+' '+(h-147)+' Q'+(x-12)+' '+(y-47)+' '+x+' '+y;
    line(leg,ink,36); line(leg,orange,24);
    ctx.save(); ctx.translate(x,y); if(front||back) ctx.scale(a,1);
    path('M-18 -18 Q-2 -18 14 -13 C35 -24 74 -10 69 13 Q69 24 52 25 L-17 25 Q-38 22 -18 -18Z',a<0?'#e86f23':gold,ink,6);
    path('M-21 4 Q22 23 62 7 Q69 20 52 21 L-17 21 Q-26 17 -21 4Z','#d95424');
    line('M31 -9 Q47 -9 54 -2', '#ffe269',5);
    line('M42 21 Q43 12 50 9','#bc4b25',4);
    ctx.restore();
  }
  foot('L');foot('R');
  function wing(near) {
    ctx.save();
    const side=near?1:-1;
    ctx.translate(side*(profile ? 63:96),-273);
    ctx.scale(side,1);
    ctx.rotate(-(near?p.arm:p.rearArm)*rad);
    const shape=near && p.point ?
      'M-45 32 C-70 -39 14 -71 42 -4 Q65 35 40 95 C52 220 25 254 5 223 L-5 173 Q-34 193 -42 147 Q-65 153 -55 118 Z'
      : 'M-45 32 C-70 -39 14 -71 42 -4 Q75 51 47 127 C39 163 23 202 3 181 Q-26 218 -38 161 Q-65 173 -59 126 Z';
    path(shape,grad(-34,182,near?ocean:shadow,navy,ink),ink,7);
    line('M-21 32 Q-2 49 43 27 M-20 47 Q13 66 48 43',near?'#67b1c8':ocean,8);
    if(near) line('M-26 108 Q-22 143 -37 159 M10 122 Q16 158 3 181',shadow,7);
    ctx.restore();
  }
  ctx.save(); ctx.translate(0,h);
  wing(false);
  path('M-103 -380 C-151 -276 -171 -224 -216 -204 Q-218 -162 -172 -174 Q-180 -138 -106 -144 C-81 -55 103 -48 131 -160 Q164 -252 99 -381Z',grad(-390,-65,ocean,navy),ink,7);
  if(!back) {
    path('M-34 -351 C-84 -287 -111 -118 -15 -93 C96 -53 159 -155 114 -259 Q98 -325 65 -356Z',grad(-340,-80,light,white,'#eed2aa'));
    for(const yy of [-230,-211]) line('M50 '+yy+' Q60 '+(yy+9)+' 71 '+yy,'#e8caa9',5);
  }
  // Cross-body post bag
  ctx.save(); ctx.rotate(p.swing*rad);
  line('M-116 -157 L91 -336',ink,32);
  line('M-116 -157 L91 -336','#aa4631',22);
  line('M-116 -163 L88 -337','#ff995a',4);
  place(ctx,-102,-166,1,()=>{
    ctx.rotate(-.16);
    path('M-70 -26 Q-72 -45 -48 -44 L52 -44 Q76 -40 72 -18 L71 51 Q68 71 45 71 L-49 71 Q-76 70 -70 40 Z','#b84732',ink,7);
    path('M-71 -28 Q-74 -48 -51 -48 L48 -48 Q72 -49 72 -25 L72 5 Q-2 36 -73 6 Z','#f17a42',ink,6);
    line('M-60 -32 L56 -32','#ffb56b',5);
    rect(-15,3,31,33,ink);rect(-10,7,21,22,gold);
    line('M-4 17 L4 17',ink,4);
  });
  ctx.restore();
  if(!profile) wing(true);
  // Scarf tails drift with gait.
  path('M-94 -341 Q-165 -396 -257 -358 L-229 -337 L-265 -304 Q-163 -341 -106 -302Z',red,ink,6);
  path('M-98 -339 Q-177 -337 -221 -257 L-186 -258 L-177 -234 Q-113 -313 -85 -297Z','#be3340',ink,6);
  path('M-124 -347 Q-23 -307 117 -351 Q141 -338 125 -307 Q14 -254 -127 -301 Q-150 -322 -124 -347 Z',red,ink,7);
  line('M-115 -311 Q-56 -289 25 -296','#ff9062',6);
  if(profile) wing(true);
  ctx.save(); ctx.translate(0,-360); ctx.rotate(p.head*rad); ctx.translate(0,-75);
  path('M-150 -66 C-113 -160 54 -174 133 -79 Q166 -37 161 11 L181 37 Q172 48 156 51 Q158 148 7 143 C-94 149 -157 103 -153 62 Q-183 67 -190 53 L-166 30 Q-202 29 -203 11 L-163 -11Z',grad(-123,143,ocean,navy,ink),ink,7);
  if(!back) {
    const shift = front?0:profile?52:24;
    ctx.save();ctx.translate(shift,0);
    if(profile) {
      path('M-114 75 C-99 44 -77 -85 4 -90 Q75 -111 103 -32 Q123 40 82 89 Q-45 176 -114 75 Z',light);
    } else {
      path('M-144 30 C-148 -57 -61 -140 0 -66 Q90 -130 126 -33 Q162 47 91 102 Q14 150 -80 111 Q-143 96 -144 30 Z',light);
    }
    if(!hide('face')){
      oval(profile?-81:-109,37,24,12,'#f9ae7d');
      if(!profile) oval(103,37,20,11,'#f9ae7d');
      if(!hide('eyes')){
        for(const side of profile?[0]:[-1,1]){
          const x = side===0 ? 6 : side*60;
          const e=p.expression;
          ctx.save();ctx.translate(x,-7);
          if(p.blink || e==='blink' || e==='happy') {
            line(p.blink || e==='blink'?'M-31 3 Q-4 22 31 2':'M-29 9 Q-1 -30 29 9',black,10);
          } else {
            oval(0,0,38,49,white,ink,5);
            oval(front?0:8,3,e==='surprised'?14:23,e==='surprised'?22:35,black);
            oval(front?5:15,17,10,10,ocean);
            oval(front?-6:2,-14,8,10,white);
          }
          ctx.translate(0,-61-p.brow*10);
          if(side<0)ctx.scale(-1,1);
          if(e==='sad')ctx.rotate(.5);
          if(e==='angry')ctx.rotate(-.6);
          if(!hide('brows'))line('M-19 -2 Q-6 -12 18 -5',ink,8);
          ctx.restore();
        }
      }
      if(!hide('mouth')) {
        ctx.save();ctx.translate(profile?81:front?0:43,44);
        if(front) ctx.scale(.8,1);
        const m=p.mouth;
        const open=({B:11,C:23,D:39,E:25,F:14,G:13,H:20})[m] || (m==='X'&&p.expression==='surprised'?28:0);
        if(m==='F' || m==='E') ctx.scale(.7,1);
        ctx.save();ctx.translate(0,open);
        path('M-53 4 Q-18 77 60 19 L74 4 Z',orange,ink,6);
        ctx.restore();
        if(open) {
          path('M-57 4 Q-25 '+(31+open*1.45)+' 45 '+(24+open*.55)+' L74 6Z','#682f39',ink,5);
          oval(-1,15+open*.65,18,Math.min(10,open*.25),'#ff8675');
        }
        path('M-61 3 C-55 -43 44 -40 80 2 Q74 18 38 16 Q-23 18 -61 3Z',gold,ink,6);
        line('M-36 -12 Q-14 -25 13 -21','#ffed92',6);
        oval(0,-10,4,3,'#b05d38');
        ctx.restore();
      }
    }
    ctx.restore();
  } else {
    line('M-84 20 Q-67 37 -52 22 M-32 53 Q-13 73 3 57',ocean,8);
  }
  // Peak and gold piping of the courier cap
  ctx.save();ctx.translate(front||back?0:-21,-111);ctx.rotate(front||back?0:-.14);
  path('M-122 20 Q-192 -41 -80 -65 Q69 -94 122 -37 Q143 -14 107 22 Z',grad(-74,35,'#3a87a7',navy),ink,7);
  line('M-96 -38 Q-72 -54 -37 -54','#70b2ca',6);
  path('M-115 0 Q-2 -25 111 0 L114 32 Q10 16 -117 38 Z',red,ink,6);
  line('M-107 26 Q-10 7 103 23',gold,6);
  if(!back) {
    path('M-44 30 C20 11 187 16 184 41 Q182 66 77 49 Q26 48 -44 30Z',shadow,ink,6);
    if(front)path('M-44 30 Q-130 19 -117 39 Q-109 52 -14 39Z',shadow,ink,4);
    ctx.translate(profile?81:front?0:45,-10);
    oval(0,0,33,33,gold,ink,6);rect(-19,-11,38,23,light);
    line('M-18 -8 L0 3 L18 -8','#c36829',4);
  }
  ctx.restore();ctx.restore();ctx.restore();ctx.restore();
}


export function performancePose(p,shot,actor,frame,episodeFrame) {
  const out = actorPose(shot,actor,frame,p.fps);
  for(const cue of (p.audio || [])){
    if(cue.actorId!==actor.id || (cue.shotId && cue.shotId!==shot.id)) continue;
    const at=(cue.shotId ? frame:episodeFrame)-cue.start;
    if(at<0 || at>=cue.duration)continue;
    let last=-Infinity;
    for(const key of cue.mouth || []) if(key.frame<=at && key.frame>=last) {
      out.mouth=key.shape; last=key.frame;
    }
    const selected=new Map();
    for(const ev of [...(cue.acting||[]),...(cue.overrides||[])]) {
      if(at < ev.start || at >= ev.end || ev.disabled) continue;
      const manual = !!(ev.manual || ev.locked || cue.overrides?.includes(ev));
      const channel=ev.shape?'mouth':ev.type;
      const prev=selected.get(channel);
      const rank=(manual?2:0)+(ev.locked?1:0);
      if(prev&&(prev.rank>rank||prev.rank===rank&&prev.ev.start>ev.start))continue;
      selected.set(channel,{ev,manual,rank});
    }
    for(const {ev,manual} of selected.values()){
      const keyed=k=>actor.keys?.some(key=>key.frame<=frame&&key[k]!=null);
      if(!manual&&keyed(ev.type==='nod'?'head':ev.type))continue;
      const weight=Math.sin(Math.PI*(at-ev.start)/(ev.end-ev.start));
      if(ev.shape)out.mouth=ev.shape;
      if(ev.type==='blink' && (manual || out.expression==='neutral'))out.blink=ev.amount!==0;
      if(ev.type==='brow' && (manual || out.expression==='neutral'))out.brow=ev.amount??1;
      if(ev.type==='nod')out.head+=weight*(ev.amount??8);
    }
  }
  return out;
}

function register(ctx,offset) {
  if(!offset || typeof offset!=='object')return;
  ctx.translate(offset.x||0,offset.y||0);
  ctx.rotate((offset.rotation||0)*rad);
  const scale = offset.scale ?? 1;
  ctx.scale(offset.mirror?-scale:scale,scale);
}

const sourceOf=art=>typeof art==='string'?art:art?.src;
export function canSpeak(actor,view=actor.view||'right') {
  const art=actor.views?.[view];
  if(view==='back')return false;
  if(actor.kind==='tavi'&&!sourceOf(art))return true;
  return ['X','A','B','C','D','E','F'].every(shape=>sourceOf(art?.mouthShapes?.[shape])?.startsWith('data:image/'));
}

// Registered facial drawings are independent of the imported base image and
// of the changing pixels in a baked rig. A manual exposure owns its full part.
function faceArt(view,p,layers){
  if(!view||p.view==='back'||layers.has('actor')||layers.has('face'))return;
  function add(target,art){
    if(sourceOf(art))layers.set(target,typeof art==='string'?{src:art}:art);
  }
  if(!layers.has('mouth')){
    const mouths=view.mouthShapes;
    add('mouth',mouths?.[p.mouth]??mouths?.X);
  }
  if(!layers.has('eyes')){
    const eyes=view.eyeShapes,brows=view.browShapes;
    const expression=p.expression==='neutral'?null:p.expression;
    add('eyes',(expression&&eyes?.[expression])??(p.blink?eyes?.blink:null)??eyes?.neutral);
    const brow=p.brow>0?'raised':p.brow<0?'lowered':'neutral';
    add('brows',(expression&&brows?.[expression])??brows?.[brow]??brows?.neutral);
  }
}

// A part editor paints in the inverse actor and joint coordinate system.
// This returns its registered underlay with the camera and root unapplied.
export function drawModel(ctx,actor,p,frame,cache,target='face',replace=false) {
  const model={...actor,clips:[],cels:replace ? [{start:frame,end:frame+1,target}] : []};
  drawActor(ctx,model,{...p,x:320,y:640,rotation:0,flip:false,scale:1,opacity:1,hidden:false,
    ...(target==='actor'?{}:{head:0,bob:0})},frame,cache);
}

function drawActor(ctx,actor,p,frame,cache,fps=24) {
  if(p.hidden) return;
  ctx.save();
  try {
  ctx.globalAlpha *= clamp(p.opacity,0,1);
  ctx.translate(p.x,p.y); ctx.rotate(rad*p.rotation);
  ctx.scale((p.flip?-1:1)*p.scale,p.scale);
  const layers=activeDrawings(actor,frame,fps);
  paintLayers(ctx,actor,p,frame,cache,layers,fps);
  } finally {ctx.restore();}
}

function activeDrawings(actor,frame,fps){
  const layers = new Map();
  const clips=actor.clips||[];
  const active=clips.filter(c=>!c.muted && c.start<=frame && frame<c.end);
  // A drawing change is discrete, even while numeric controls blend.
  for(const right of clips){
    const join=joinInterval(clips,right);
    if(!join || frame<join.start || frame>=join.end)continue;
    const index=active.findIndex(c=>c===join.left||c===right);
    if(index>=0)active[index]=frame<join.change?join.left:right;
  }
  for(const clip of active)if(clip.cels?.length){
    const t=clamp(frame,clip.start,clip.end-1);
    const {local}=actionTiming(clip,t,fps);
    for(const cel of clip.cels)if(cel.start<=local&&cel.end>local&&!cel.hidden)layers.set(cel.target||'actor',cel);
  }
  for(const cel of actor.cels||[]) if(cel.start<=frame && cel.end>frame && !cel.hidden)
    layers.set(cel.target || 'actor',cel);
  return layers;
}

// Freeze evaluated coordinates once. Held art becomes independently editable at frame zero.
export function continuationActor(project,shot,actor,frame,newId,duration){
  let episodeFrame=frame;
  for(const s of project.shots){if(s.id===shot.id)break;episodeFrame+=s.duration;}
  const evaluated=performancePose(project,shot,actor,frame,episodeFrame);
  if(actor.frames?.length)evaluated.rigFrame=Math.floor(evaluated.rigFrame??frame)%actor.frames.length;
  const cels=[...activeDrawings(actor,frame,project.fps).values()].map((cel,i)=>({...cel,id:newId+'-hold-'+i,start:0,end:duration}));
  return structuredClone({...actor,...evaluated,id:newId,offsetX:0,offsetY:0,tilt:0,keys:[],clips:[],attach:[],cels});
}

function paintLayers(ctx,actor,p,frame,cache,layers,fps){
  const {oval,rect}=pens(ctx);
  if(!layers.has('actor')) {
    const view=actor.views?.[p.view];
    faceArt(view,p,layers);
    if(actor.kind==='capybara'){
      drawCapy(ctx,pens(ctx),actor,p,frame,fps,layers);
    }else if(actor.kind==='tavi' && !sourceOf(view)){
      oval(0,-4,172,21,'#4c364c4f');
      oval(4,-6,123,12,'#622d344c');
      bird(ctx,p,target=>layers.has(target));
    } else {
      const frames=sourceOf(view) && p.view!==(actor.rigView??actor.view)?null:actor.frames;
      const src=frames?.length?frames[Math.max(0,Math.floor(p.rigFrame??frame))%frames.length]:sourceOf(view) ?? actor.src;
      if(src) {
        const image=cache.get(src);
        if(!image)throw new Error('Unavailable image on '+actor.name);
        const height=actor.height || (actor.kind==='prop'?180:600);
        const width=height*image.width/image.height;
        ctx.save();
        ctx.translate(0,p.bob);
        if(!frames?.length)register(ctx,view);
        const parts=cutoutAt(actor,p.view);
        const layer=(name,angle)=>{
          const piece=parts?.[name];
          if(!piece)return;
          const art=cache.get(piece.src);
          if(!art)throw Error('Unavailable '+name+' on '+actor.name);
          const k=height/640;
          ctx.save();
          const x=(piece.x-320)*k,y=(piece.y-640)*k;
          ctx.translate(x,y);
          if(name==='leg'||name==='rearLeg'){
            const side=name==='leg'?'L':'R';
            const dx=(piece.tipX-piece.x)*k,dy=(piece.tipY-piece.y)*k;
            const targetX=dx+p['foot'+side],targetY=dy-p['lift'+side]-p.bob;
            const reach=Math.hypot(dx,dy);
            if(reach>1){
              // One-segment cutout. Align the planted endpoint, limiting stretch for extreme strides.
              ctx.rotate(Math.atan2(targetY,targetX)-Math.atan2(dy,dx));
              const stretch=clamp(Math.hypot(targetX,targetY)/reach,.65,1.18);
              ctx.scale(stretch,stretch);
            }
          }
          ctx.rotate(angle*rad);
          ctx.drawImage(art,-width/2-x,-height-y,width,height);
          ctx.restore();
        };
        layer('rearArm',-p.rearArm);
        layer('rearLeg',p.leg);
        layer('leg',-p.leg);
        const registration=frames?.length&&actor.rigRegistration;
        if(registration?.sourceHeight>0&&registration.scale>0) {
          const q=height/registration.sourceHeight;
          ctx.drawImage(image,registration.x*q,registration.y*q,image.width*q/registration.scale,image.height*q/registration.scale);
        }else ctx.drawImage(image,-width/2,-height,width,height);
        layer('head',p.head);
        layer('arm',-p.arm);
        ctx.restore();
      } else if(actor.kind==='prop') {
        rect(-80,-120,160,120,'#a2663e');rect(-75,-115,150,110,'#fac981');
        rect(-10,-115,20,110,'#d4563c');rect(-75,-68,150,15,'#d4563c');
      }
    }
  }
  for(const [target,cel] of layers) {
    if(!cel.src || (target!=='actor' && (layers.has('actor') || p.view==='back')))continue;
    if(target!=='face' && target!=='actor' && layers.has('face'))continue;
    const image=cache.get(cel.src);
    if(!image)throw new Error('Unavailable drawing '+cel.id);
    ctx.save();
    if(target!=='actor'){
      const joint=cutoutAt(actor,p.view)?.head;
      const pivotX=joint?(joint.x-320)*(actor.height||600)/640:0;
      const pivotY=joint?(joint.y-640)*(actor.height||600)/640:-360;
      ctx.translate(pivotX,pivotY+p.bob);ctx.rotate(p.head*rad);ctx.translate(-pivotX,-pivotY);
    }
    register(ctx,cel);
    ctx.drawImage(image,-320,-640,640,640);
    ctx.restore();
  }
}
export function draw(ctx,p,episodeFrame,cache = new Map()) {
  let frame=Math.floor(Math.max(0,episodeFrame)), shot;
  for(const candidate of p.shots){
    if(frame<candidate.duration){shot=candidate;break;}
    frame-=candidate.duration;
  }
  ctx.save();
  try {
    ctx.clearRect(0,0,p.width,p.height);
    if(!shot)return;
    ctx.lineJoin='round';ctx.lineCap='round';
    ctx.scale(p.width/1920,p.height/1080);
    const cam=camera(shot,frame);
    ctx.translate(960,540);
    ctx.scale(cam.zoom,cam.zoom);
    ctx.translate(-960-cam.x,-540-cam.y);
    const bg=shot.background || 'blank';
    const garden=['jungle','spring','lookout'].includes(bg);
    if(garden){
      drawGarden(ctx,pens(ctx),shot,episodeFrame/p.fps);
    }else if(['pier','harbor','tower','lighthouse'].includes(bg)) {
      scenery(ctx,bg==='tower' || bg==='lighthouse',episodeFrame/p.fps,shot.parallax ? cam.x*.22 :0,shot.finitePier===true);
    } else if(cache.has(bg)) {
      const image=cache.get(bg);
      const scale=Math.max(1920/image.width,1080/image.height);
      ctx.drawImage(image,960-image.width*scale/2,540-image.height*scale/2,image.width*scale,image.height*scale);
    } else if(bg.startsWith('data:')) throw new Error('Missing background');
    else if(bg!=='transparent'){
      ctx.fillStyle=bg==='blank'?'#f8f1dc':bg;
      ctx.fillRect(-5000,-5000,12000,12000);
    }
    const actors=(shot.actors||[]).map((a,i)=>({a,i,transform:performancePose(p,shot,a,frame,episodeFrame)}));
    actors.sort((a,b)=>(a.transform.z??a.i)-(b.transform.z??b.i));
    for(const {a,transform} of actors)drawActor(ctx,a,transform,frame,cache,p.fps);
    if(garden)drawFront(ctx,pens(ctx),shot,episodeFrame/p.fps);
  } finally {ctx.restore();}
  paintTitle(ctx,p,episodeFrame);
}

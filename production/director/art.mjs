// Original vector artwork for Jardim das Águas. Drawn in foot-anchored stage
// coordinates by both renderers. No imported pixels, system fonts or clocks.
import {STRIDE} from './stage.mjs'

const {sin,cos,PI}=Math
const tau=PI*2
const clamp=v=>Math.max(0,Math.min(1,v))
const ease=v=>clamp(v)**2*(3-2*clamp(v))
const frac=x=>x-Math.floor(x)
const seed=i=>frac(sin(7.472*i+3.17)*17312.747)
function at(ctx,x,y,scale,r,fn){
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(r)
  ctx.scale(scale,Math.abs(scale))
  fn()
  ctx.restore()
}
function sprig(ctx,p,x,y,k,r,top,bottom,vein){
  at(ctx,x,y,k,r,()=>{
    p.path('M0 0 Q-98 -85 -22 -199 Q28 -265 4 -298 Q114 -203 73 -125 L55 -112 L71 -113 Q52 -40 0 0Z',top)
    p.path('M0 0 Q-98 -85 -22 -199 Q28 -265 4 -298 C56 -154 -18 -95 0 0Z',bottom)
    if(!vein)return
    p.line('M0 2 C-18 -95 56 -154 4 -298 M0 -64 Q23 -100 55 -112 M9 -112 L-26 -158 M20 -160 Q35 -193 61 -205',vein,3)
  })
}
function bloom(ctx,p,x,y,k,r,col='#fb7051'){
  at(ctx,x,y,k,r,()=>{
    for(let i=0;i<5;i++){
      ctx.rotate(tau/5)
      p.path('M0 2 Q-20 -6 -18 -23 C-13 -47 18 -38 13 -15 Q7 0 0 2Z',col)
      p.path('M0 2 L-6 -22 L5 -5Z','#ffad57')
    }
    p.oval(0,0,8,8,'#ffed89')
  })
}
function bunch(ctx,p,x,y,k,t,deep=false){
  for(let j=0;j<7;j++){
    const alt=(j%2===0)
    const palette=deep?(alt?['#18706a','#115257','#438c72']:['#0f484e','#103d47','#2a6863']):
      (alt?['#76b74c','#449c58','#a0ce5d']:['#308961','#236f57','#83bc55'])
    sprig(ctx,p,x,y,k*(.58+.5*seed(x+j))*(j%3?-1:1),(-.97+j*.334)+sin(t+x+j)*.03,...palette)
  }
  for(let i=0;i<4;i++)if(seed(i+5*x)>.32)bloom(ctx,p,x+(i*48-73)*k,y-(78+sin(i*4+x)*35)*k,k*(.55+seed(i+x)*.3),i/2,i%2?'#ff8d46':'#f85653')
}
function palm(ctx,p,x,y,k,t,ink){
  at(ctx,x,y,k,0,()=>{
    p.path('M-35 8 Q-85 -118 -19 -309 L-6 -310 Q-54 -110 24 8Z',ink)
    for(let j=-4;j<=4;j++){
      at(ctx,-12,-307,j<0?-1:1,Math.abs(j)*.41-1.36+sin(t*1.4+j)*.028,()=>{
        p.path('M0 0 C26 -112 182 -140 267 -43 Q218 -69 165 -63 L130 -84 L141 -62 L116 -58 L89 -79 L101 -54 L58 -40 L51 -61 L44 -34Z',ink)
      })
    }
  })
}
function rock(ctx,p,x,y,k,light=false){
  at(ctx,x,y,k,0,()=>{
    p.path('M-108 0 Q-94 -72 -33 -85 Q57 -103 81 -64 L107 -12 L81 10 L-58 18Z',light?'#bc8067':'#596969')
    p.path('M-106 -3 Q-94 -72 -33 -85 Q57 -103 81 -64 L41 -53 L8 -31 L-72 -32Z',light?'#edb07b':'#9d9b7d')
    p.path('M-71 -68 L-32 -85 Q41 -103 69 -77 L18 -76 L-3 -62Z','#f9d891')
    p.path('M-47 17 L-16 7 L-9 -12 L37 -41 L30 -13 L84 -17 L103 -11 L81 10Z',light?'#905c58':'#3c585b')
  })
}
function vapor(ctx,p,x,y,k,t){
  // Expanding condensation rises from the pool, fading between cycles.
  for(let i=0;i<2;i++){
    const u=frac(t*.245+i/2+x*.003)
    at(ctx,x+sin(t*1.3+x+i)*18,y-u*178*k,k*(.46+.7*u),sin(t+x)*.17,()=>{
      ctx.globalAlpha*=.38*sin(PI*u)
      p.path('M-15 10 Q-48 -48 -20 -78 C17 -121 3 -133 -32 -167 Q-63 -216 0 -240 Q-34 -197 9 -165 Q74 -113 18 -63 Q-16 -34 -15 10Z',
        p.grad(-240,0,'#ffffee00','#fffff2','#fffded70'))
    })
  }
}
export function drawGarden(ctx,p,shot,t){
  const {grad,oval,line,path,rect}=p
  const jungle=shot.background==='jungle', pool=shot.background==='spring'
  rect(-2000,-1600,5920,4100,grad(-20,570,'#58c4be','#ffe7a2','#ffc27d'))
  const sunX=jungle?860:1260
  for(let i=3;i>0;i--)oval(sunX,255,i*112,i*112,'#fff6ba32')
  oval(sunX,255,101,101,'#fff7c6')
  for(let i=0;i<14;i++){
    const x=170*i-185+sin(i+t*.08)*65,y=126+seed(i)*223
    oval(x,y,78,10,'#fff1c197');oval(x+49,y-8,39,12,'#fff7d395')
  }
  path('M-900 600 L-900 47 Q50 -9 289 192 C500 130 593 420 782 331 C940 342 893 273 1025 239 C1100 224 1320 446 1517 228 Q1800 -66 3020 110 L3020 700Z',
    grad(70,530,'#599e9d','#9ec59b','#f5cb8a'))
  path('M-100 236 C160 20 366 354 523 300 C656 220 889 476 1120 410 Q1245 426 1370 360 Q1620 181 2110 184 L2140 754 L-300 752Z',
    grad(250,610,'#419888','#6db492','#dbe38e'))
  if(pool){
    // Twin falls glint above the bath.
    path('M-210 426 Q398 346 717 409 Q1057 490 1334 383 Q1575 279 2100 355 L2110 670 L-400 670Z',
      grad(355,660,'#466b69','#9ba475'))
    for(let i=0;i<2;i++)at(ctx,1375+83*i,364-14*i,.66+i*.19,0,()=>{
      path('M-42 12 Q-3 -12 53 -7 Q51 49 70 128 Q111 241 131 328 L-134 332 Q-48 187 -42 12Z',grad(0,285,'#fff1bc','#87d7cc','#cbf6da'))
      for(let j=0;j<6;j++){
        const x=(j-3)*15,y=frac(t*.76+seed(j))*191
        line('M'+x+' '+y+' L'+(x*1.5)+' '+(y+71),'#ffffcf8d',6)
      }
    })
  }
  for(let i=0;i<26;i++){
    const x=i*95-210, y=526+72*sin(i*.9)+30*seed(i)
    if(pool&&x>1250&&x<1570)continue
    oval(x,y,165,96,grad(y-116,y+68,'#83b960','#32835b'))
    for(let j=0;j<3;j++)oval(x+j*52-34,y-81+22*sin(j+i),39,24,'#a5ca60')
  }
  for(const [x,y,k] of [[465,487,.63],[645,543,.47],[1727,477,.77],[1864,536,1.12],[14,582,1.3]])
    palm(ctx,p,x,y,k,t,'#227b65')
  if(jungle){
    // Cool forest shade before the party reaches the sunny clearing.
    for(let j=0;j<9;j++){
      at(ctx,90+j*240,598,.55+seed(j)*.62,.1*sin(j),()=>{
        path('M-58 0 Q-8 -152 -58 -938 L136 -968 Q3 -466 33 -216 L81 -30 L151 22Z',
          grad(-740,14,'#1e5a54','#287466','#54985d'))
        path('M-6 -680 Q28 -425 16 -151 Q-20 -378 -6 -680Z','#398467')
      })
    }
  }
  if(shot.background==='lookout'){
    path('M-370 540 Q448 283 857 445 Q1129 535 1400 391 Q1920 132 2250 548 L2300 690 L-350 690Z',
      grad(300,640,'#528f89','#529993','#f0e4a3'))
    path('M482 561 Q489 470 707 476 Q881 470 1120 516 Q1311 539 1289 576Z','#ade6ce')
    for(let i=0;i<6;i++)at(ctx,790+i*67+t*13,238+34*sin(i*4),.74+seed(i)*.51,.17,()=>{
      const high=-18-13*sin(t*4+i)
      line('M-26 '+high+' Q-3 -16 0 0 Q4 -15 29 '+high,'#407674',4)
    })
  }
  rect(-1110,567,4300,1370,grad(567,925,'#9bbc54','#fad681','#e7a364'))
  if(!pool){
    path('M-320 634 Q28 756 571 656 Q1272 541 2210 676 L2265 904 Q1463 744 1019 874 Q222 1044 -280 843Z',grad(592,939,'#f6bc6c','#ffe299','#ffcd75'))
    for(let i=0;i<60;i++)oval(seed(i)*2140-120,646+seed(i+50)*271,8+seed(i*8)*38,4,'#d4844b4a')
  } else {
    oval(1255,777,759,246,'#9e7853')
    oval(1255,781,723,231,grad(539,1022,'#238c83','#48c8b6','#89e4bc','#46bcaa'))
    for(let i=0;i<110;i++){
      const x=seed(i)*1314-664,y=seed(127+i)*384-192
      if(x*x/462400+y*y/40401>1)continue
      oval(1255+x+sin(t*2+i)*15,781+y,10+seed(i*4)*34,1.5+seed(i*8)*3,i%3?'#ebffd576':'#02889550')
    }
    for(let i=0;i<18;i++)rock(ctx,p,552+91*i,627-78*sin(i/16*PI),.49+seed(i)*.6)
    for(let i=0;i<4;i++)rock(ctx,p,573+37*i,713-i*29,.47)
    if(shot.steam!==false)for(let i=0;i<9;i++)vapor(ctx,p,662+i*148,600+seed(i)*58,.9+seed(i+23)*.55,t)
  }
  // Trunks and overlapping leaves frame the sky without obscuring the cast.
  for(const [x,s] of [[20,1],[1900,-1]]){
    at(ctx,x,0,s,0,()=>{
      path('M-500 -750 L340 -700 Q59 -40 147 375 Q191 555 330 605 L-255 673Z',grad(0,620,'#124b4b','#8b6645','#573a3e'))
      path('M95 535 Q1 236 68 10 Q34 381 165 555 L118 531 L162 591Z','#ac7e46')
      for(let i=0;i<5;i++)bunch(ctx,p,40+80*i,633-16*sin(i),1.05-i*.12,t+i,i<2)
      for(let j=0;j<4;j++){
        const a=188+j*100,b=-100+seed(j)*115,h=130+seed(j+6)*177
        line('M'+a+' '+b+' Q'+(a+71)+' '+(b+h*.52)+' '+(a+12)+' '+h,'#236253',6)
        for(let i=0;i<4;i++)sprig(ctx,p,a+18+28*sin(i*.8),h-i*65,.21,-2.37*(i%2?1:-1)+sin(t+j)*.08,'#39915b','#237658')
      }
      for(let i=0;i<9;i++){
        const y=(jungle?89:49)-i*28+seed(i+x)*53
        oval(i*85,y,174+seed(i)*45,166,grad(y-32,y+189,'#144b44','#226f50','#5faf5b'))
        sprig(ctx,p,i*85,y+30,.47+.35*seed(i+s),2.42+sin(i+t*.8)*.06,'#277552','#18624d','#479c62')
      }
    })
  }
  if(jungle){
    for(let j=0;j<8;j++)bunch(ctx,p,j*241+96,595+27*sin(j*4.1),.44+seed(j)*.61,t*.8,j%3===1)
    path('M500 -40 L824 -40 L1450 804 L987 968Z',grad(0,947,'#fff1a641','#fffade04'))
    path('M840 -20 L976 -30 L1586 696 L1491 716Z','#fff6b424')
  }
  for(let i=0;i<39;i++){
    const x=seed(i)*1900+18*cos(t+i),y=150+seed(i+29)*501+13*sin(t+i)
    oval(x,y,2+seed(i)*4,3,'#ffec9dba')
  }
}
export function drawFront(ctx,p,shot,t){
  const pool=shot.background==='spring'
  if(pool){
    for(let i=0;i<15;i++)rock(ctx,p,621+i*90,1019-51*cos(i*.41),.49+.15*seed(i),i%3===0)
    if(shot.steam!==false)for(let i=0;i<6;i++)vapor(ctx,p,606+i*235,986,.65,t*.91)
  }
  for(let i=0;i<20;i++)sprig(ctx,p,100*i,1130+32*sin(i),.34+seed(i)*.36,-1.12+sin(t*.9+i)*.1,'#3a8b50','#246953','#76ac54')
  for(const [x,y,k] of [[-28,1110,1.85],[222,1127,.73],[1900,1155,1.46],[1710,1158,.66]])
    bunch(ctx,p,x,y,k,t,true)
}

// A 55% stance occupies a fixed world point. The diagonal pair is offset
// from the opposing pair to produce a rolling four-beat gait at a stroll.
export function footPose(distance,phase,index){
  const f=frac(distance/STRIDE+phase+[0,.5,.24,.74][index])
  const ground=f<.55
  const u=(f-.55)/.45
  return {ground,x:STRIDE*(ground?.275-f:.55*ease(u)-.275),lift:ground?0:sin(PI*u)*36}
}
const coats=[
  ['#ffd794','#ef9e51','#bf643b','#883d32'],
  ['#edac69','#ba683d','#934632','#67302c'],
  ['#ffe1a4','#e8b36f','#b4764d','#85503d'],
  ['#ed9964','#cd6537','#a3472c','#75362e'],
  ['#d79974','#9d634e','#7c483b','#542f2c'],
  ['#ffc581','#da8950','#ba563e','#754436']
]
function accent(ctx,p,id){
  switch(id){
    case 0:
      p.oval(0,0,31,26,'#fd8c22','#823f24',5)
      p.oval(-10,-8,10,8,'#ffcc4e')
      sprig(ctx,p,1,-24,.15,1.02,'#8ac342','#297542')
      break
    case 1:
      sprig(ctx,p,4,2,.27,-1.76,'#80cc5c','#438645','#c6ee87')
      sprig(ctx,p,4,2,.21,.82,'#61ab49','#367047')
      break
    case 2:bloom(ctx,p,0,10,1.1,-.4,'#f6586b');break
    case 3:
      p.oval(3,2,34,11,'#933820')
      p.path('M-64 8 Q-52 -6 -39 -9 Q-24 -54 21 -37 Q41 -32 43 -9 Q70 -7 75 12 Q0 26 -64 8Z','#f9cf70','#804329',5)
      p.path('M-44 -5 L-37 -19 Q-10 -11 39 -20 L45 -6 Q0 3 -44 -5Z','#098d8b')
      break
    case 4:bloom(ctx,p,0,10,1.1,.44,'#ffedbb');break
    case 5:
      sprig(ctx,p,1,8,.17,-.94,'#87c544','#408b4b')
      p.oval(11,4,18,18,'#ef4c4c','#723532',4)
      p.oval(-8,11,15,15,'#fa7651','#723532',4)
  }
}

function drawLeg(ctx,p,hip,knee,foot,far,coat){
  const ink='#512e2a'
  const shade=far?coat[3]:coat[2]
  const path='M'+hip+' Q'+knee+' '+foot
  // Round haunch tapering to the ankle, with a separate slightly upturned paw.
  p.line(path,ink,49)
  p.line(path,shade,38)
  at(ctx,foot[0],foot[1],1,0,()=>{
    p.path('M-19 -5 Q-21 9 -13 11 L26 11 Q38 8 31 -4 Q28 -12 10 -12Z',coat[3],ink,5)
    p.line('M22 10 L19 3 M11 10 L8 3',ink,3)
  })
}
function actionState(actor,frame){
  const clip=actor.clips?.find(c=>!c.muted&&frame>=c.start&&frame<c.end)
  const kind=clip?.type??clip?.name
  const sitting=kind==='sit'?ease((frame-clip.start)/Math.max(1,clip.end-clip.start-1)):kind==='rest'||actor.seated?1:0
  return {walk:kind==='walk'||kind==='wade',sitting}
}
function spray(ctx,p,x,y,size,time,large){
  const u=clamp(time/(large?.96:.63))
  if(!u||u>=1)return
  at(ctx,x,y,size*(large?1.7:1),0,()=>{
    ctx.globalAlpha*=Math.min(1,4*(1-u))
    for(let i=0;i<16;i++){
      const speed=52+seed(i)*162
      const h=(1-u)*u*(215+seed(i+4)*407)
      const w=(i%2?-1:1)*speed*u
      at(ctx,w,-h,.54+seed(i*7)*.6,w/360,()=>{
        p.oval(0,0,7,14,'#83eddb','#f9ffde',4)
      })
    }
    for(const sign of [-1,1]){
      at(ctx,sign*57*u,-9,sign*sin(u*PI),0,()=>{
        p.path('M0 6 Q49 -29 36 -78 Q41 -107 80 -59 Q128 -110 112 -67 Q97 -51 93 -25 Q166 -60 134 -14 L115 2Z','#8ce7ca','#fbffdf',6)
      })
    }
  })
}

export function drawCapy(ctx,p,a,v,frame,fps,layers){
  const {oval,path,line,grad}=p
  const ink='#512b27',dark='#392729',id=a.variant??0,coat=coats[id]??coats[0]
  const t=(frame+(a.timeOffset||0))/fps
  const phase=a.phase||0
  const {walk,sitting:sit}=actionState(a,frame)
  const face=['left','leftProfile'].includes(v.view)?-1:1
  const dist=v.x/Math.max(.001,Math.abs(v.scale))*(v.flip?-1:1)*face
  const gait=(dist/STRIDE+phase)*tau
  const sway=sin(t*2.35+phase*tau)
  const bounce=walk?cos(gait*2)*6-5:sway*2.3
  const after=a.water?(frame-a.water.frame)/fps:-1
  const water=a.submerged?1:ease(after/.84)
  const y=-(82+19*sit)*water+2*sway
  const bodyY=46*sit+bounce+(water&& !sit?3*sway:0)
  if(water===0)oval(2,4,211-34*sit,18,'#58302238')
  ctx.save()
  ctx.scale(face,1)
  if(water>0){
    ctx.beginPath();ctx.rect(-450,-585,900,585+y);ctx.clip()
  }
  const foot=i=>{
    const front=i>=2,far=i%2===0,rest=front?111:-130
    const step=walk?footPose(dist,phase,i):{x:0,lift:0}
    const base=rest+(far?-21:17)
    const fx=base+step.x+(front?-9:66)*sit,fy=(far?-23:-11)-step.lift
    drawLeg(ctx,p,[rest+(front?0:20)*sit,-110+bodyY],
      [(fx+rest)/2+(front?-24:39),fy-37+sit*17],[fx,fy],far,coat)
  }
  foot(0);foot(2)
  // The spine pivots behind the shoulders as the hindquarters fold down.
  at(ctx,0,bodyY,1,-sit*.138,()=>{
    path('M-190 -63 Q-225 -91 -213 -156 C-202 -235 -131 -261 -66 -252 L-71 -260 L-33 -251 L-40 -260 Q63 -255 117 -222 C169 -182 169 -94 109 -61 Q19 -33 -85 -45 L-104 -36 L-101 -46 Q-161 -36 -190 -63Z',
      grad(-260,-45,coat[0],coat[1],coat[1],coat[2]),ink,6)
    line('M-193 -171 Q-163 -237 -91 -238 M-74 -237 L-59 -237',coat[0],8)
    path('M-200 -96 Q-160 -68 -128 -78 Q-52 -38 66 -93 L121 -108 Q116 -30 -69 -47 Q-169 -39 -200 -96Z',coat[2])
    for(let i=0;i<17;i++){
      const x=seed(i)*175-154,z=-194+seed(i*9)*80
      at(ctx,x,z,1,-.44,()=>oval(0,0,3,7,i%3?coat[0]+'90':coat[2]+'ac'))
    }
  })
  foot(1);foot(3)
  // The raised front and rounded haunch overlap the bent rear leg.
  at(ctx,-110+24*sit,-106+bodyY,1,-.15,()=>{
    path('M-51 24 Q-77 -14 -42 -43 C27 -75 70 -2 45 42 L37 47 L41 36 Q-12 57 -51 24Z',grad(-40,50,coat[1],coat[2]))
    line('M26 -29 Q58 -3 46 34',coat[2],6)
  })
  const nod=(walk?sin(gait)*.04:sway*.025)+v.head*PI/180-.088*sit
  at(ctx,91-12*sit,-187+bodyY-38*sit,1,nod,()=>{
    oval(63,-84,21,25,coat[2],ink,6)
    path('M-62 -17 Q-51 -109 7 -103 Q49 -115 85 -79 Q90 -63 119 -56 Q170 -52 163 -6 L160 38 Q155 80 99 82 L43 82 Q-31 79 -48 47',
      grad(-101,83,coat[0],coat[1],coat[1],coat[2]),ink,6)
    path('M-48 12 Q-57 55 -7 67 Q75 92 133 64 L143 31 Q56 58 28 25Z',coat[1])
    path('M-15 39 Q31 50 50 18 Q60 2 88 -9 L142 26 Q162 70 109 77 Q1 85 -15 39Z','#ffdaa0')
    at(ctx,-37,-82,1,.23+.13*sin(4*t+phase),()=>{
      path('M-13 19 C-59 -9 -23 -57 6 -33 Q34 -11 12 15',coat[2],ink,6)
      oval(-7,-9,13,16,'#69342f')
      line('M-11 -15 Q-7 -20 -3 -15','#ffa277',4)
    })
    at(ctx,11,-108,1,.06*sin(t+phase),()=>accent(ctx,p,id))
    if(!layers.has('face')){
      const blink=v.blink||v.expression==='blink'||frac(t*.303+phase)<.035
      if(!layers.has('eyes')){
        oval(16,9,24,12,'#f57a61b6')
        if(blink||v.expression==='happy'||sit>.84&&v.expression==='neutral'){
          line('M11 -23 Q23 -6 41 -23',dark,7)
        }else{
          oval(28,-22,11,v.expression==='surprised'?19:14,dark)
          oval(31,-28,4,4,'#fffad8')
        }
        at(ctx,25,-49-v.brow*7,1,v.expression==='angry'?.35:v.expression==='sad'?-.35:0,()=>{
          line('M-11 2 Q-5 -5 8 -2',coat[3],5)
        })
      }
      path('M80 27 Q70 -12 100 -40 Q111 -49 137 -48 Q170 -39 160 20 Q158 60 129 64 Q90 62 80 27Z',
        grad(-40,52,coat[3],'#92523f','#a6644e'))
      oval(138,-25,13,8,dark)
      line('M115 -35 Q124 -41 138 -39','#e69563',4)
      if(!layers.has('mouth')){
        line('M136 -13 L136 31 M102 24 Q111 44 136 31 Q147 40 154 31',ink,5)
        if(v.expression==='surprised')oval(134,42,8,8,dark)
      }
      for(let j=0;j<3;j++)oval(92+j*7,10-8*(j%2),2.9,2.9,coat[3])
      line('M85 4 L58 0 M86 15 L54 20 M92 23 L71 35','#593129ab',3)
    }
  })
  ctx.restore()
  if(water>0){
    oval(0,y+5,176,12,'#acfcdb')
    oval(0,y+4,128,7,'#5fd3bd')
    oval(-99,y+3,43,3,'#ffffde')
    for(let i=0;i<3;i++)oval(41+i*18,y+15+i*7,66-14*i,3,'#147e8055')
  }
  if(a.water){
    const age=fx=>(frame-(fx?.frame??a.water.frame+(fx?.offset||0)))/fps
    const time=age(a.water.ripple)
    if(time>0&&time<1.65){
      ctx.save()
      ctx.globalAlpha*=sin(PI*time/1.65)
      oval(0,y+12,184+time*46,17+time*8,null,'#f7ffe0',5)
      ctx.restore()
    }
    spray(ctx,p,22,y,1,age(a.water.splash),a.water.size==='large')
  }
}

import { apply, DocumentStore, invert, setupWorld, type ImageAsset, type OpenBoneDocument } from "@openbone/core";
import { Skeleton, seekAnimation } from "@openbone/runtime";
import { CanvasRenderer } from "@openbone/render-canvas";
import type { Layer } from "ag-psd";
import "./psd-review.css";

type LayerImage = { name:string; path:string; hidden:boolean; src:string; width:number; height:number; x:number; y:number };
type Choice = { image:ImageAsset; layer:LayerImage; move:boolean };
type Binding = { slot:string; skin:string; attachment:string; bone:string; x:number; y:number };

// Compare in PSD pixel coordinates. The existing bone setup and attachment names
// remain authoritative for animation channels, including deliberately renamed slots.
function bindings(doc:OpenBoneDocument, image:string) {
  const world=setupWorld(doc);
  const links:Binding[]=[];
  let other=false;
  for(const skin of doc.skeleton.skins)for(const [slot,map] of Object.entries(skin.attachments)){
    for(const [attachment,a] of Object.entries(map)){
      if(a.type==="sequence"&&a.frames.some(f=>f.image===image))other=true;
      if(!("image" in a)||a.image!==image)continue;
      if(a.type!=="region"){other=true;continue}
      const bone=doc.skeleton.slots.find(s=>s.id===slot)!.bone;
      const [x,y]=apply(world.get(bone)!,a.x,a.y);
      links.push({slot,skin:skin.id,attachment,bone,x:doc.originX+x,y:doc.originY-y});
    }
  }
  return {links,other,single:!other&&links.length===1?links[0]:null};
}

async function readLayers(file:File) {
  const { readPsd }=await import("ag-psd");
  const psd=readPsd(await file.arrayBuffer(),{skipCompositeImageData:true,skipThumbnail:true});
  if(psd.colorMode!==3||psd.bitsPerChannel!==8)throw Error("Choose a layered RGB PSD with 8 bits per channel.");
  const layers:LayerImage[]=[];
  function visit(items:Layer[],parent:string,hide:boolean){
    for(const item of items){
      const hidden=hide||!!item.hidden;
      const name=item.name?.trim()||"layer",path=parent+name;
      if(item.children){visit(item.children,path+" / ",hidden);continue}
      if(!item.canvas?.width||!item.canvas.height)continue;
      const {width,height}=item.canvas;
      const src=item.canvas.toDataURL("image/png");
      if(!src.startsWith("data:image/png"))throw Error("Could not decode the pixels in "+path);
      layers.push({name,path,hidden,width,height,src,x:(item.left??0)+width/2,y:(item.top??0)+height/2});
    }
  }
  visit(psd.children??[],"",false);
  if(!layers.length)throw Error("This PSD contains no usable pixel layers.");
  return {layers,width:psd.width,height:psd.height};
}

function adopt(store:DocumentStore, choices:Choice[]){
  store.transaction("Update PSD artwork",s=>{
    for(const {image,layer,move} of choices){
      const {single}=bindings(s.doc,image.id);
      // A stable image ID propagates to all linked regions and skin variants.
      // The display name changes only when it is unambiguous.
      const rename=!s.doc.images.some(x=>x.id!==image.id&&x.name===layer.name);
      s.apply("updateImage",{image:image.id,src:layer.src,width:layer.width,height:layer.height,...(rename?{name:layer.name}:{})});
      if(!move)continue;
      if(!single)throw Error("Shared or deformed artwork must keep its rig position.");
      const matrix=setupWorld(s.doc).get(single.bone)!;
      const [x,y]=apply(invert(matrix),layer.x-s.doc.originX,s.doc.originY-layer.y);
      if(!Number.isFinite(x+y))throw Error("This bone has a collapsed transform. Keep its rig position.");
      s.apply("updateAttachment",{skin:single.skin,slot:single.slot,attachment:single.attachment,props:{x,y}});
    }
  });
}

function node<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string){
  const e=document.createElement(tag);
  if(text!==undefined)e.textContent=text;
  return e;
}

export async function reviewPsd(file:File,store:DocumentStore,skin:string|null,url:(image:ImageAsset)=>string){
  const doc=store.doc;
  if(!doc.images.length)throw Error("Import the first layered PSD before updating it.");
  if(doc.atlas)throw Error("Unpack the texture atlas before updating individual PSD layers.");
  let stale=false;
  const unsubscribe=store.subscribe(()=>{stale=true});
  const dialog=node("dialog");
  try{
    const {layers,width,height}=await readLayers(file);
    if(stale)throw Error("The rig changed. Choose the PSD again.");
    const sameSize=doc.width===width&&doc.height===height;
    dialog.className="psd-review";
    dialog.setAttribute("aria-label","Review PSD artwork");
    dialog.innerHTML=`<header><strong>Review PSD artwork</strong><span></span></header>
      <p>Match a PSD layer to each rig image. Check only what should change. Bones, keys, stacking order and active slots stay in place.</p>
      <div class="psd-work"><section><figure><figcaption>Current setup</figcaption><canvas width="480" height="285"></canvas></figure>
      <figure><figcaption>Selected changes</figcaption><canvas width="480" height="285"></canvas></figure></section>
      <div class="psd-rows"></div></div>
      <details><summary></summary><p></p></details>
      <footer><span role="status"></span><button type="button">Cancel</button><button type="button" class="apply" disabled>Apply selected</button></footer>`;
    dialog.querySelector("header span")!.textContent=file.name+" · "+width+" × "+height;
    const rows=dialog.querySelector(".psd-rows")!;
    const [before,after]=dialog.querySelectorAll("canvas");
    const [cancel,confirm]=dialog.querySelectorAll("button");
    const status=dialog.querySelector('[role="status"]')!;
    const textures=new Map<string,HTMLImageElement>();
    const cleanup=()=>{unsubscribe();dialog.remove()};
    dialog.onclose=cleanup;
    dialog.onkeydown=e=>e.stopPropagation();
    cancel.onclick=()=>dialog.close();
    let ticket=0;
    const snapshot=async(d:OpenBoneDocument,canvas:HTMLCanvasElement,pass:number)=>{
      const rig=new Skeleton(d);
      if(skin)rig.setSkin(skin);
      seekAnimation(rig,null,0);
      const images=new Map<string,HTMLImageElement>();
      for(const image of d.images){
        const src=url(image);
        let texture=textures.get(src);
        if(!texture){
          texture=new Image();texture.src=src;
          try{await texture.decode()}catch{throw Error("Relink "+image.name+" before comparing the rig.")}
          textures.set(src,texture);
        }
        images.set(image.id,texture);
        if(pass!==ticket)return;
      }
      const ctx=canvas.getContext("2d")!;
      const zoom=Math.min(canvas.width/d.width,canvas.height/d.height)*.94;
      new CanvasRenderer(ctx,id=>images.get(id)??null).render(rig,{view:{zoom,x:(canvas.width-d.width*zoom)/2,y:(canvas.height-d.height*zoom)/2},clear:true});
    };
    const controls=doc.images.map(image=>{
      const row=node("div");row.className="psd-row";
      const use=node("input");use.type="checkbox";use.setAttribute("aria-label","Replace "+image.name);
      const source=node("img"),proposed=node("img");
      source.alt="Current "+image.name;source.src=url(image);
      const title=node("b",image.name);
      const select=node("select");select.setAttribute("aria-label","Map "+image.name);
      select.add(new Option("Keep current artwork",""));
      const matches=layers.filter(layer=>layer.name===image.name);
      const sameNames=doc.images.filter(x=>x.name===image.name);
      for(const [i,layer] of layers.entries()){
        const label=(i+1)+" · "+layer.path+(layer.hidden?" (hidden)":"");
        const suggestion=matches.length===1&&sameNames.length===1&&layer===matches[0];
        select.add(new Option(label,String(i),false,suggestion));
      }
      const move=node("input");move.type="checkbox";
      const position=node("label","Use PSD position");position.prepend(move);
      const state=node("small");
      const info=node("div");
      info.append(title,select,state,position);
      row.append(use,source,proposed,info);rows.append(row);
      const {links,other,single}=bindings(doc,image.id);
      const binding=other?"Shared or deformed texture":links.map(x=>x.attachment).join(", ")||"Unbound";
      const choice=()=>select.value===""?null:layers[Number(select.value)];
      function describe(){
        const layer=choice();
        use.disabled=!layer;
        if(!layer)use.checked=false;
        proposed.hidden=!layer;
        const dx=layer&&single?layer.x-single.x:0,dy=layer&&single?layer.y-single.y:0;
        const moved=Math.abs(dx)>.01||Math.abs(dy)>.01;
        position.hidden=!sameSize||!single||!moved;
        if(position.hidden)move.checked=false;
        if(layer){
          proposed.alt=layer.path;proposed.src=layer.src;
          const labels=[layer.src===image.src?"Same pixels":"Changed",layer.name!==image.name?"Renamed":"",
            moved?"Moved "+dx.toFixed(1)+", "+dy.toFixed(1)+" px":"",layer.hidden?"Hidden source":"",binding];
          state.textContent=labels.filter(Boolean).join(" · ");
        }else state.textContent=(matches.length?"Ambiguous · choose a match":"Missing · map a renamed layer")+" · "+binding;
      }
      describe();
      select.onchange=()=>{move.checked=false;use.checked=!!choice();describe();void refresh()};
      use.onchange=()=>{if(!use.checked)move.checked=false;void refresh()};
      move.onchange=()=>{if(move.checked)use.checked=true;void refresh()};
      return {image,choice,move,use};
    });
    let selected:Choice[]=[];
    async function refresh(){
      const pass=++ticket;
      confirm.disabled=true;
      const mapped=new Set(controls.map(c=>c.choice()));
      const extra=layers.filter(l=>!mapped.has(l));
      dialog.querySelector("summary")!.textContent=extra.length+" new or unmatched layers"+(!sameSize?" · Different canvas sizes, keeping all rig positions":"");
      dialog.querySelector("details p")!.textContent=extra.length?extra.map(l=>l.path+(l.hidden?" (hidden)":"")).join(" · ")+". Map a layer above or import new parts separately.":"All layers have a proposed match.";
      const choices=controls.flatMap(c=>c.use.checked&&c.choice()?[{image:c.image,layer:c.choice()!,move:c.move.checked}]:[]);
      status.textContent="Rendering setup…";
      after.getContext("2d")!.clearRect(0,0,after.width,after.height);
      try{
        if(stale)throw Error("The rig changed. Reopen this review.");
        if(new Set(choices.map(c=>c.layer)).size!==choices.length)throw Error("Each selected layer needs a different target.");
        const temp=new DocumentStore(structuredClone(doc));
        adopt(temp,choices);
        await snapshot(doc,before,pass);
        if(pass!==ticket)return;
        await snapshot(temp.doc,after,pass);
        if(pass!==ticket)return;
        selected=choices;
        status.textContent=choices.length?choices.length+" selected · one undo step":"Select layers to update.";
        confirm.disabled=!choices.length;
      }catch(e){if(pass===ticket)status.textContent=(e as Error).message}
    }
    confirm.onclick=()=>{
      try{
        if(stale)throw Error("The rig changed. Reopen this review.");
        if(!selected.length||confirm.disabled)return;
        adopt(store,selected);
        dialog.close();
      }catch(e){status.textContent=(e as Error).message;confirm.disabled=true}
    };
    document.body.append(dialog);
    dialog.showModal();
    await refresh();
  }catch(e){unsubscribe();dialog.remove();throw e}
}


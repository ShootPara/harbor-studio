import {fillSheet,formatTime,hasDirection,parseSheetTable,parseTime,sheetTable} from '../../../production/plan.mjs'
import './sheet.css'

const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const button=(name,action,css='')=>'<button type="button" data-sheet="'+action+'" class="'+css+'">'+name+'</button>'
const uid=()=>crypto.randomUUID()
const names=['direction','dialogue','sound']
const blank=(start,end)=>({id:uid(),start,end,direction:'',dialogue:'',sound:''})

export function sheet({p,api,modal,close,params,command,navigate,toast}) {
  const fps=p.fps, time=n=>formatTime(n,fps),parse=s=>parseTime(s,fps)
  const duration=p.shots.reduce((v,s)=>v+s.duration,0)
  const initial=params()
  let length=p.sheetDuration||Math.max(duration,...(p.sheet||[]).map(r=>r.end)),interval=p.sheetInterval||fps*5
  let rows=p.sheet?.length?structuredClone(p.sheet):fillSheet([],length,interval)
  const history=[],future=[]
  let changed=false,preview=null,loading=false
  const panel=modal('Timesheet',`
    <div class="hs-sheet stack">
      <div class="row hs-top">
        <button data-sheet="rows" class="active">Directions</button>
        <button data-sheet="exchange">Episode plan &amp; import</button>
        <span class="grow"></span>
        <small>${fps} fps &nbsp; / &nbsp; ${p.shots.length} shots &nbsp; / &nbsp; ${time(duration)} timeline</small>
      </div>
      <section class="hs-rows stack">
        <div class="row hs-tools">
          <label>Episode length<input data-length aria-label="Episode length" value="${time(length)}"></label>
          <label>Interval<input data-interval aria-label="Interval" value="${time(interval)}" list="hs-steps"></label>
          <datalist id="hs-steps"><option value="5">5 seconds</option><option value="10">10 seconds</option></datalist>
          ${button('Fill timecodes','fill')}${button('Add row','add')}
          <div class="grow"></div>${button('Undo','undo')}${button('Redo','redo')}
        </div>
        <small>Enter seconds, frames (24f), or MM:SS:FF. Ends are exclusive. Save directions updates the sheet only. Use Episode plan to build shots.</small>
        <div class="hs-table">
          <div class="hs-line hs-head"><span>Start / end</span><span>Direction</span><span>Dialogue</span><span>Sound</span><span>Range</span></div>
          <div data-lines></div>
        </div>
        <div class="row"><small class="grow" data-count></small>${button('Next blank','gap')}${button('Save directions','apply','primary')}</div>
      </section>
      <section class="hs-exchange stack" hidden>
        <div class="row">
          ${button('Sheet TSV','tsv')}${button('Sheet JSON','sheetjson')}${button('Episode plan','fulljson')}
          <span class="grow"></span>${button('Open file','file')}${button('Copy','copy')}${button('Download','download')}
          <input type="file" accept=".json,.txt,.tsv,.csv" hidden>
        </div>
        <p>Paste a v1 plan or a table with start, end and direction columns. Plans merge by ID. A sheet table replaces the sheet only.</p>
        <textarea data-plan aria-label="Plan or table" placeholder="Paste here, open a file or export a draft above." spellcheck="false"></textarea>
        <div data-preview></div>
        <div class="row"><span class="grow"></span>${button('Preview import','preview')}${button('Apply import','import','primary')}</div>
      </section>
      <p role="status" aria-live="polite" class="hs-message"></p>
    </div>`)
  const root=panel.querySelector('.hs-sheet'),$=sel=>root.querySelector(sel)
  const editor=$('[data-plan]'),lines=$('[data-lines]'),file=$('input[type=file]')
  const action=id=>$('[data-sheet="'+id+'"]')
  const message=text=>$('.hs-message').textContent=text
  const snapshot=()=>JSON.stringify({rows,length,interval})
  function remember() {
    const value=snapshot()
    if(history.at(-1)!==value)history.push(value)
    if(history.length>60)history.shift()
    future.length=0
    changed=true
  }
  function restore(from,to) {
    if(!from.length)return
    to.push(snapshot())
    ;({rows,length,interval}=JSON.parse(from.pop()))
    draw()
  }
  function update() {
    const blanks=rows.filter(r=>!hasDirection(r)).length
    const coverage=rows.reduce((sum,r)=>sum+r.end-r.start,0)
    $('[data-count]').textContent=rows.length+' rows   ·   '+blanks+' blank   ·   '+Math.max(0,length-coverage)+' unassigned frames'
    action('undo').disabled=!history.length
    action('redo').disabled=!future.length
    action('import').disabled=!preview
  }
  function draw() {
    $('[data-length]').value=time(length)
    $('[data-interval]').value=time(interval)
    lines.innerHTML=rows.map((row,i)=>`
      <div class="hs-line" data-index="${i}">
        <div class="hs-range">
          ${['start','end'].map(key=>'<input aria-label="Row '+(i+1)+' '+key+'" data-field="'+key+'" value="'+time(row[key])+'">').join('')}
        </div>
        ${names.map(k=>'<textarea data-field="'+k+'" aria-label="Row '+(i+1)+' '+k+'" placeholder="'+(k==='direction'?'Action or hold…':k==='sound'?'SFX or silence…':'Line…')+'">'+escape(row[k])+'</textarea>').join('')}
        <div class="hs-buttons">${button('Go','go')}${button('Split','split')}${button('Merge','merge')}${button('Delete','delete')}</div>
      </div>`).join('')
    update()
  }
  function read() {
    const next=rows.map((r,i)=>{
      const start=parse(lines.children[i].querySelector('[data-field=start]').value)
      const end=parse(lines.children[i].querySelector('[data-field=end]').value)
      if(!(start>=0&&end>start))throw Error('Row '+(i+1)+' needs an end after its start.')
      return {...r,start,end}
    })
    const size=parse($('[data-length]').value),step=parse($('[data-interval]').value)
    if(!size||!step)throw Error('Choose a positive length and interval.')
    rows=next;length=size;interval=step
  }
  function sheetPlan() {return {version:1,fps,replace:true,sheet:rows,sheetDuration:length,sheetInterval:interval}}
  function invalidate() {preview=null;$('[data-preview]').textContent='';update()}
  function setText(value) {
    editor.value=typeof value==='string'?value:JSON.stringify(value,null,2)
    invalidate()
  }
  function parsePlan() {
    if(editor.value.trimStart().startsWith('{')) return JSON.parse(editor.value)
    const sheet=parseSheetTable(editor.value,fps)
    return {...sheetPlan(),sheet,sheetDuration:sheet.at(-1).end}
  }
  function target() {
    const next=params()
    if(next.projectId!==initial.projectId||next.expectedRevision!==initial.expectedRevision)
      throw Error('Project changed. Export this draft before reopening the timesheet.')
    return next
  }
  async function apply(plan) {
    target()
    if(await command('applyPlan',{plan})) {close();toast(plan.shots?'Plan applied in one edit. Undo to restore the previous version.':'Directions saved. Shot timing is unchanged.')}
  }
  editor.oninput=invalidate
  file.onchange=async()=>{
    try {if(file.files[0])setText(await file.files[0].text())}catch(e){message(e.message)}
    file.value=''
  }
  let pending
  $('.hs-rows').onfocusin=e=>{if(e.target.matches('input,textarea'))pending=e.target}
  $('.hs-rows').oninput=e=>{
    if(pending===e.target){remember();pending=null}
    const key=e.target.dataset.field
    if(names.includes(key))rows[Number(e.target.closest('[data-index]').dataset.index)][key]=e.target.value
    update()
  }
  let gap=-1
  async function run(op,index) {
    message('')
    if(op==='rows'||op==='exchange') {
      if(op==='exchange')read()
      $('.hs-rows').hidden=op!=='rows';$('.hs-exchange').hidden=op!=='exchange'
      for(const id of ['rows','exchange'])action(id).classList.toggle('active',id===op)
      return
    }
    if(op==='undo'||op==='redo') return op==='undo'?restore(history,future):restore(future,history)
    if(op==='file')return file.click()
    if(op==='copy') {await navigator.clipboard.writeText(editor.value);message('Copied.');return}
    if(op==='download') {
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([editor.value],{type:'text/plain;charset=utf-8'}))
      link.download='harbor-'+(editor.value.trimStart().startsWith('{')?'plan.json':'sheet.tsv')
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),10000)
      return
    }
    if(op==='tsv')return setText(sheetTable(rows,fps))
    if(op==='sheetjson')return setText(sheetPlan())
    if(op==='fulljson')return setText({...sheetPlan(),shots:p.shots,audio:p.audio,notes:p.notes,actions:p.actions,mix:p.mix})
    if(op==='preview') {
      invalidate()
      const plan=parsePlan()
      const {project,issues}=await api('applyPlan',{...target(),dryRun:true,plan})
      const summary=[project.shots.length+' shots',project.audio.length+' audio cues',(project.sheet||[]).length+' sheet rows']
      $('[data-preview]').textContent=(plan.replace?'Replace supplied collections':'Merge by ID')+'   ·   '+summary.join('   ·   ')+
        (issues.length?'\n'+issues.map(i=>[i.shotId,i.cueId,i.message].filter(Boolean).join(' / ')).join('\n'):'\nNo delivery issues found.')
      preview=plan;update();return
    }
    if(op==='import'&&preview)return apply(preview)
    read()
    const row=rows[index]
    if(op==='apply')return apply(sheetPlan())
    if(op==='gap') {
      for(let n=0;n<rows.length;n++) {
        gap=(gap+1)%rows.length
        if(!hasDirection(rows[gap]))return lines.children[gap].querySelector('textarea').focus()
      }
      message('All listed ranges have directions.');return
    }
    if(op==='go') {
      let pos=row.start
      for(const s of p.shots) {
        if(pos<s.duration) {
          if(!changed||confirm('Leave the sheet and discard its unapplied changes?'))navigate(s.id,pos)
          return
        }
        pos-=s.duration
      }
      throw Error('This direction is beyond the current shot timeline.')
    }
    if(op==='fill') {
      const next=fillSheet(rows,length,interval)
      remember();rows=next
    } else if(op==='add') {
      remember()
      const start=rows.at(-1)?.end||0,end=start+interval
      rows.push(blank(start,end));length=Math.max(length,end)
    } else if(op==='split') {
      if(row.end-row.start<2)throw Error('Select a range longer than one frame.')
      const cut=Math.floor((row.start+row.end)/2)
      remember();rows.splice(index+1,0,blank(cut,row.end));row.end=cut
    } else if(op==='merge') {
      const next=rows[index+1]
      if(!next||row.end!==next.start)throw Error('The next row must begin where this one ends.')
      remember();row.end=next.end
      for(const key of names)row[key]=[row[key],next[key]].filter(Boolean).join('\n')
      row.sourceIds=[...new Set([...(row.sourceIds||[]),next.id,...(next.sourceIds||[])])]
      rows.splice(index+1,1)
    } else if(op==='delete') {
      remember();rows.splice(index,1)
    }
    draw()
    if(op==='add')lines.lastElementChild.querySelector('textarea').focus()
  }
  root.onclick=async e=>{
    const b=e.target.closest('button[data-sheet]')
    if(!b||loading)return
    loading=true
    try {await run(b.dataset.sheet,Number(b.closest('[data-index]')?.dataset.index))}
    catch(e){message(e.message)}
    finally{loading=false}
  }
  draw()
}

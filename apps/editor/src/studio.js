import { api } from './connect.js'
import { placement, audioPatch } from './timeline-trim.mjs'
import { templateFor, instantiateTemplate } from '../../../production/director/templates.mjs'
import {
  draw,
  prepare,
  pose,
  actorPose,
  performancePose,
  actorControls,
  camera,
  basePosition,
  registerActions,
  setCutouts,
} from '../../../production/visual.mjs'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { open } from '@tauri-apps/plugin-dialog'
import './harbor.css'
import './director/brief.css'
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)],
  uid = () => crypto.randomUUID(),
  copy = structuredClone
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const b = (text, action, style = '', title = text) =>
  '<button type="button" class="' +
  style +
  '" title="' +
  esc(title) +
  '" aria-label="' +
  esc(title) +
  '" data-do="' +
  esc(action) +
  '">' +
  esc(text) +
  '</button>'
const row = (...html) => '<div class="row">' + html.join('') + '</div>'
const field = (title, id, val, type = 'text', attrs = '') =>
  '<label>' +
  esc(title) +
  '<input id="' +
  id +
  '" type="' +
  type +
  '" value="' +
  esc(val) +
  '" ' +
  attrs +
  '></label>'
const select = (title, id, val, opts) =>
  '<label>' +
  esc(title) +
  '<select id="' +
  id +
  '">' +
  opts.map((o) => '<option ' + (val === o ? 'selected' : '') + '>' + esc(o) + '</option>').join('') +
  '</select></label>'
const num = (name, key, value, step = 1) =>
  field(name, key, Math.round((value ?? 0) * 1000) / 1000, 'number', 'step="' + step + '"')
const val = (id) => $('#' + id)?.value,
  n = (id) => Number(val(id)),
  fail = (msg) => {
    throw Error(msg)
  }
const image = async (src) => {
  const i = new Image()
  i.src = src
  await i.decode()
  return i
}
const logo =
  '<svg width="29" height="29" viewBox="0 0 40 40"><path fill="#65dfcf" d="M3 28L20 1V28Z"/><path fill="#ffbd63" d="M23 9L37 28H23Z"/><rect x="2" y="31" width="36" height="4" rx="2" fill="white"/></svg>'
const heading = '<strong class="brand">' + logo + ' Harbor <span>Studio</span></strong>'
$('#root').innerHTML =
  '<main>Connecting to Harbor Studio…</main><dialog><header></header><article></article></dialog><output id="toast" role="status"></output>'
const dlg = $('dialog'),
  main = $('main')
let p,
  rev,
  saved,
  shotId,
  actorId,
  frame = 0,
  cache = new Map(),
  status = {},
  assets = [],
  dock = 'Shots',
  inspector = 'Direct',
  busy = false,
  editing = false,
  playing = false,
  audios = [],
  notify,
  selectionTimer,
  learn = 0,
  drag,
  loop = false,
  timeScope = 'episode',
  zoomLevel = 1,
  compactAudio = false,
  sidebar = true,
  lastView = '',
  timelineDrag,
  customHeight = 0,
  pendingCleanup = 0,
  lastLock = null
const shot = () => p.shots.find((s) => s.id === shotId) || p.shots[0],
  actor = () => shot().actors.find((a) => a.id === actorId),
  total = () => p.shots.reduce((v, s) => v + s.duration, 0)
function offset(s = shot()) {
  let f = 0
  for (const t of p.shots) {
    if (t === s) return f
    f += t.duration
  }
  return 0
}
const time = (f) =>
  [Math.floor(f / p.fps / 3600), Math.floor(f / p.fps / 60) % 60, Math.floor(f / p.fps) % 60, f % p.fps]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
function toast(msg) {
  ;(dlg.open ? dlg : $('#root')).append($('#toast'))
  clearTimeout(notify)
  $('#toast').textContent = msg
  $('#toast').hidden = false
  notify = setTimeout(() => ($('#toast').hidden = true), 5300)
}
function close() {
  dlg.close()
}
function modal(title, body) {
  stop()
  dlg.querySelector('header').innerHTML = '<h2>' + esc(title) + '</h2>' + b('×', 'close', 'icon', 'Close')
  $('article').innerHTML = body
  if (!dlg.open) dlg.showModal()
  return $('article')
}
window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || e.reason))
window.addEventListener('error', (e) => toast(e.message))
const params = () => ({ projectId: p.id, expectedRevision: rev, requestId: uid() })
function file(accept, multiple = false) {
  return new Promise((resolve) => {
    let input = document.createElement('input')
    Object.assign(input, { type: 'file', accept, multiple })
    input.onchange = () => resolve(multiple ? [...input.files] : input.files[0])
    input.click()
  })
}
function data(f) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onerror = reject
    r.onload = () => resolve(r.result)
    r.readAsDataURL(f)
  })
}
function choose(s, at = 0, who) {
  shotId = s.id
  actorId = who ?? s.actors[0]?.id
  frame = Math.min(s.duration - 1, Math.max(0, at))
}
function sync() {
  clearTimeout(selectionTimer)
  selectionTimer = setTimeout(
    () => api('select', { projectId: p.id, shotId, actorId, frame }).catch(() => {}),
    140,
  )
}
async function accept(r, reset = false) {
  if (reset) {
    guide = false
    solo.clear()
    timeScope = 'episode'
    zoomLevel = 1
    lastView = ''
    pendingCleanup = 0
    lastLock = null
    range = null
    close()
    stop()
    dock = 'Shots'
    inspector = 'Direct'
    learn = 0
  }
  if ((reset || p?.id !== r.project?.id) && r.project) choose(r.project.shots[0])
  if (r.project) p = r.project
  if (reset && p) {
    const prior = Number(localStorage.getItem('guide.v1.' + p.id))
    if (Number.isInteger(prior) && prior > 0 && prior <= lessons.length) {
      learn = prior - 1
      guide = true
      inspector = 'Learn'
    }
  }
  if (r.pendingCleanup != null) pendingCleanup = r.pendingCleanup
  if (r.lastLock) lastLock = r.lastLock
  rev = r.revision
  saved = r.savedRevision
  choose(shot(), frame, actorId)
  if (range?.end > total()) range = null
  if (!actor() && shot().actors.length) actorId = shot().actors[0].id
  const prev = cache
  cache = await prepare(p, (src) => prev.get(src) || image(src))
  editing = true
  render()
}
async function command(op, args = {}, reset = false) {
  if (busy) {
    toast('Finishing the previous edit')
    return false
  }
  busy = true
  stop()
  try {
    const r = await api(op, { ...(p && !reset ? params() : { requestId: uid() }), ...args })
    await accept(r, reset)
    return true
  } catch (e) {
    if (p && editing) {
      try {
        await accept(await api('get'))
      } catch {}
    }
    toast(e.message)
    return false
  } finally {
    busy = false
  }
}
async function commit(label) {
  return command('edit', { project: p, label })
}
function newShot(name = 'New shot', duration = p?.fps * 4 || 96) {
  return { id: uid(), name, duration, background: 'blank', actors: [], camera: { x: 0, y: 0, zoom: 1, keys: [] } }
}
function newActor(name, kind, src) {
  return {
    id: uid(),
    name,
    kind,
    src,
    x: 960,
    y: 930,
    scale: 1,
    rotation: 0,
    view: 'right',
    keys: [],
    clips: [],
    attach: [],
    cels: [],
  }
}
async function home() {
  stop()
  close()
  editing = false
  const list = (await api('list')).projects
  main.className = 'home'
  main.innerHTML =
    '<div class="start">' +
    heading +
    (list.length ? '<section class="resume">' + row('<strong class="grow">' + esc(list[0].name) + '</strong>', '<span class="muted">Last edited ' + esc(new Date(list[0].updated).toLocaleString()) + '</span>',list[0].revision!==list[0].savedRevision ? b('Review recovery','recover:0','warm'):'', b('Resume','open:0','primary')) + '</section>' : '') +
    '<section class="lead"><canvas width="960" height="540"></canvas><div><small>OFFLINE PRACTICE &nbsp; / &nbsp; 10 SEC</small><h1>Harbor Post</h1><p>Direct Tavi’s first walk, edit a line and export a film.</p>' +
    row(b('Create practice copy', 'pilot', 'primary'), b('Start first lesson', 'lesson')) +
    '</div></section>' +
    row(
      b('＋ New project', 'new', 'primary'),
      b('Director Mode · Brief', 'brief', 'active'),
      b('Import ZIP', 'unzip'),
      b('Library', 'catalog'),
      b('Learn', 'course'),
    ) +
    '<section id="director-home" hidden></section><h2>Recent projects</h2><div class="stack">' +
    (list
      .map((v, i) =>
        row(
          '<b>' +
            esc(v.name) +
            '</b><span class="grow muted">Revision ' +
            v.revision +
            ' · ' +
            esc(new Date(v.updated).toLocaleString()) +
            '</span>',
          v.revision !== v.savedRevision ? b('Review recovery', 'recover:' + i, 'warm') : '',
          b('Open', 'open:' + i),
        ),
      )
      .join('') || '<p>Save your first episode here. Edits are recovered automatically on this PC.</p>') +
    '</div><footer>Harbor Studio ' + esc(status.version) + ' &nbsp; · &nbsp; Powered by OpenBone &nbsp; · &nbsp; Local session</footer></div>'
  recent = list
  directorHome()
  const s = newShot('Pier', 96)
  s.background = 'pier'
  s.actors = [
    { ...newActor('Tavi', 'tavi'), x: 1370, y: 968, scale: 1.26, flip: true, arm: 105, expression: 'happy' },
  ]
  draw($('canvas').getContext('2d'), { width: 960, height: 540, fps: 24, shots: [s], audio: [] }, 0)
}
let recent = [],
  coverage = 0,
  expanded = false
function paint() {
  const c = $('#stage')
  if (!c) return
  draw(c.getContext('2d'), { ...p, width: c.width, height: c.height }, offset() + frame, cache)
  if (guides) {
    const g = c.getContext('2d')
    g.save()
    g.strokeStyle = '#ffffffaa'
    g.setLineDash([8, 8])
    g.strokeRect(64, 36, 1152, 648)
    for (let i = 1; i < 3; i++) {
      g.beginPath()
      g.moveTo((i * 1280) / 3, 0)
      g.lineTo((i * 1280) / 3, 720)
      g.moveTo(0, 240 * i)
      g.lineTo(1280, 240 * i)
      g.stroke()
    }
    g.restore()
  }
  $('#time').textContent = time(offset() + frame)
  $('#local').textContent = 'F ' + frame + ' / ' + (shot().duration - 1)
  const playhead = $('#playhead')
  playhead.style.left = (100 * (timeScope === 'shot' ? frame : offset() + frame)) / timelineFrames() + '%'
  if (!drag && zoomLevel > 1) {
    const scroller = $('.tracks'), width = $('.ruler .rail').clientWidth
    const visible = scroller.clientWidth - $('.ruler > small').offsetWidth
    const x = width * parseFloat(playhead.style.left) / 100
    if(x < scroller.scrollLeft || x >= scroller.scrollLeft + visible - 2)
      scroller.scrollLeft = Math.max(0, x - visible * .25)
  }
  $('#play').textContent = playing ? 'Ⅱ' : '▶'
}
function thumb(el, s, f = 0) {
  draw(el.getContext('2d'), { ...p, width: el.width, height: el.height }, offset(s) + f, cache)
}
function render() {
  const focusControl=main.contains(document.activeElement) && document.activeElement.matches('button:focus-visible')
    ? document.activeElement.dataset.do : null
  const s = shot(),
    a = actor(),
    idx = p.shots.indexOf(s)
  const viewKey = JSON.stringify([p.id, shotId, actorId, inspector])
  const scroll = viewKey === lastView ? $('.ins')?.scrollTop || 0 : 0,
    leftScroll = $('.left')?.scrollTop || 0,
    y = $('.tracks')?.scrollTop || 0,
    x = $('.tracks')?.scrollLeft || 0
  lastView = viewKey
  main.className = expanded ? 'work big' : 'work'
  main.classList.toggle('zen', !sidebar)
  if(customHeight) main.style.setProperty('--timeline', 'clamp(130px,'+customHeight+'px,55vh)')
  else main.style.removeProperty('--timeline')
  main.innerHTML =
    '<header>' +
    heading +
    b('File', 'file') +
    b('↶', 'undo', 'icon', 'Undo · Ctrl Z') +
    b('↷', 'redo', 'icon', 'Redo · Ctrl Y') +
    b('Save', 'save') +
    '<span class="project" role="status">' +
    esc(p.name) +
    ' <small>' +
    (saved === rev ? 'Saved' : 'Auto · r' + rev) +
    '</small></span>' +
    b('Brief', 'brief', p.director ? 'active' : '') +
    b('Sheet', 'sheet') +
    b('Review', 'review') +
    b('Learn', 'learn', guide ? 'active' : '') +
    b('Export ↗', 'export', 'primary') +
    '</header>' +
    '<section class="workspace"><aside><nav>' +
    ['Shots', 'Library'].map((t) => b(t, 'dock:' + t, dock === t ? 'active' : '')).join('') +
    (dock==='Shots' ? b('＋', 'add', 'newshot', 'Add shot after this one') : '') +
    '</nav><div class="left"></div></aside>' +
    '<section class="center"><div class="bar">' + b('☰','sidebar',sidebar?'':'active','Toggle shot list and library')+'<strong>' +
    String(idx + 1).padStart(2, '0') +
    ' &nbsp; ' +
    esc(s.name) +
    '</strong><span class="grow"></span>' +
    b('Draw cel', 'draw') +
    b('⦿ Record', 'record', 'warm') +
    '</div><div class="viewport"><canvas id="stage" width="1280" height="720"></canvas></div>' +
    '<div class="transport">' +
    b('I◀', 'first', 'icon', 'First frame') +
    b('◀', 'prev', 'icon', 'Previous frame') +
    '<button id="play" data-do="play" aria-label="Play or pause" title="Play · Space">▶</button>' +
    b('▶', 'next', 'icon', 'Next frame') +
    b('↻', 'loop', loop ? 'active' : '', 'Loop') +
    '<code id="time"></code><small id="local"></small></div></section>' +
    '<aside class="tools"><nav>' +
    b('Actor','panel:Direct',inspector==='Direct'?'active':'') +
    b('Camera','camera',inspector==='Camera'?'active':'') +
    b('Shot','panel:Shot',inspector==='Shot'?'active':'') +
    '</nav><div class="ins">' +
    inspect(s, a) +
    '</div>' +
    (inspector==='Camera' ? '<div class="pin">' + (s.cameraLocked ? b('Unlock camera','lockcam','warm') : b('◆ Key camera · F '+frame,'setcam','primary')) + '</div>'
    : inspector==='Direct' && a ? '<div class="pin">' + (a.locked ? b('Unlock '+a.name,'lockactor','warm') : b('◆ Key '+a.name+' · F '+frame,'key','primary'))+'</div>' : '') +
    '</aside></section>' +
    '<section class="timeline"><div id="split" tabindex="0" role="separator" aria-label="Adjust timeline height" aria-orientation="horizontal" title="Drag or use up and down arrows to resize"></div><div class="bar">' +
    b('Episode','timefit:episode',timeScope==='episode'?'active':'','Fit episode') +
    b('Shot '+String(idx+1).padStart(2,'0'),'timefit:shot',timeScope==='shot'?'active':'','Fit current shot') +
    b('−','zoom:out','icon','Zoom out at playhead') +
    b(zoomLevel+'×','zoom:reset','','Reset timeline zoom') +
    b('＋','zoom:in','icon','Zoom in at playhead') +
    '<small>' + p.fps + ' fps &nbsp; · &nbsp; ' + time(total()) + '</small><span class="grow"></span>' +
    b('Timing', 'timingtools') +
    b(compactAudio?'▸ Audio':'▾ Audio','foldaudio','', 'Collapse or show sound tracks') +
    b('＋ Sound', 'audio') +
    b(solo.size ? 'Solo · Mixer' : 'Mixer', 'mix', solo.size ? 'warm' : '') +
    b('↕', 'expand', 'icon', 'Expand timeline') +
    '</div>' +
    timeline() +
    '</section>'
  showLeft()
  localStorage.setItem('guide.v1.' + p.id, guide ? String(learn + 1) : '0')
  if (guide && inspector !== 'Learn') {
    const [title, desc, , ok] = lessons[learn]
    $('.ins').insertAdjacentHTML(
      'afterbegin',
      '<div class="card stack"><strong>' +
        esc(title) +
        '</strong><p>' +
        esc(desc) +
        '</p>' +
        row(
          b(ok() ? '✓ Continue' : 'Lesson', ok() ? 'advance' : 'learn', ok() ? 'primary' : ''),
          b('Pause', 'pauseguide'),
        ) +
        '</div>',
    )
  }
  $('.left').scrollTop = leftScroll
  $('.ins').scrollTop = scroll
  $('.tracks').scrollTop = y
  $('.tracks').scrollLeft = x
  describeHeight()
  paint()
  if(focusControl)main.querySelector('[data-do="'+CSS.escape(focusControl)+'"]')?.focus({preventScroll:true})
  sync()
}
function showLeft() {
  if (dock === 'Library') {
    $('.left').innerHTML =
      '<div class="stack">' +
      b('＋ Import artwork', 'import', 'primary') +
      b('Rig editor', 'rig') +
      b('Create character', 'ai', '', 'Load art, draw or generate an optional candidate') +
      '<input id="find" type="search" placeholder="Search names and tags"><div id="assets"></div>' +
      b('Browse assets', 'catalog') +
      '</div>'
    search()
    $('#find').oninput = search
    return
  }
  $('.left').innerHTML =
    p.shots
      .map(
        (s, i) =>
          '<button class="shot ' +
          (s === shot() ? 'current' : '') +
          '" data-do="shot:' +
          i +
          '"><canvas width="320" height="180"></canvas><span><b>' +
          String(i + 1).padStart(2, '0') +
          '</b> ' +
          esc(s.name) +
          '</span><small>' +
          s.duration +
          'f</small></button>',
      )
      .join('')
  $$('.shot canvas').forEach((el, i) => thumb(el, p.shots[i]))
}
function search() {
  const q = val('find').toLowerCase()
  $('#assets').innerHTML = items()
    .map((v, i) =>
      (v.name + ' ' + v.tags + ' ' + v.type + ' ' + (v.collection || '')).toLowerCase().includes(q)
        ? b(
            '+ ' + v.name + '  ·  ' + v.type,
            'asset:' + i,
            'item',
            v.name + ' · ' + (v.projectCount ?? 0) + ' projects',
          )
        : '',
    )
    .join('')
}
function items() {
  return [
    { name: 'Tavi', type: 'character', actor: newActor('Tavi', 'tavi'), tags: 'bird gull' },
    { name: 'Pier', type: 'set', background: 'pier' },
    { name: 'Lighthouse', type: 'set', background: 'tower' },
    ...assets,
  ]
}
function wave(c) {
  const values = c.waveform || [],
    max = Math.max(0.00001, ...values.slice(0, 256)),
    width = Math.max(1,Math.min(values.length,256)*(c.seconds ? Math.min(1,c.duration/(c.seconds*p.fps)):1))
  return (
    '<svg viewBox="0 0 '+width+' 26" preserveAspectRatio="none" aria-hidden="true">' +
    values
      .slice(0, 256)
      .map((v, j) => {
        const h = (Number(v) / max) * 24
        return '<rect x="' + j + '" y="' + (13 - h / 2) + '" width=".74" height="' + h + '"/>'
      })
      .join('') +
    '</svg>'
  )
}
const timelineFrames = () => timeScope==='shot'? shot().duration : total()
const timelineOrigin = () => timeScope==='shot'? offset() : 0
function timeline() {
  const startFrame=timelineOrigin(), span=timelineFrames()
  const pct=f=>100*(f-startFrame)/span
  const keyButton=(f,who,locked=false) => '<button class="dot'+(locked?' protected':'')+'" title="'+(locked?'Locked key':'Key')+' · F '+f+'" aria-label="'+esc(who==='camera'?'Camera':shot().actors[who].name)+(locked?' locked key':' key')+' at frame '+f+'" data-do="seek:'+who+':'+f+'" style="left:'+pct(offset()+f)+'%"></button>'
  let rows = '',
    ruler = '',
    at = 0
  const pos = (x, d) => 'left:' + pct(x) + '%;width:' + (d * 100) / span + '%'
  const lane = (label, content, cmd) => {
    rows += '<div class="lane">' + b(label, cmd, 'label') + '<div class="rail">' + content + '</div></div>'
  }
  const bar = (start, len, label, cmd, cls = '') => {
    if(start+len<=startFrame || start>=startFrame+span)return ''
    const trim=cmd.startsWith('clip:')||cmd.startsWith('cue:')
    const tip=trim?label+' · '+len+' frames · Drag an edge to trim. Shift + arrows for start, Ctrl + arrows for end.':label
    const handle=edge=>'<i aria-hidden="true" data-trim="'+edge+'"></i>'
    return '<button class="clip '+cls+'" title="'+esc(tip)+'" style="'+pos(start,len)+'" data-do="'+cmd+'"'+
      (trim?' aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight Control+ArrowLeft Control+ArrowRight" aria-description="'+esc(tip)+'"':'')+'>'+
      '<span>'+esc(label)+'</span>'+(trim?handle('start')+handle('end'):'')+'</button>'
  }
  for (const [i, s] of p.shots.entries()) {
    ruler += bar(at, s.duration, i + 1 + '  ' + s.name, 'shot:' + i, s === shot() ? 'selected' : '')
    at += s.duration
  }
  if(timeScope==='episode')lane('Shots', ruler, 'sheet')
  if (p.titles?.length)
    lane('Titles', p.titles.map((t,i)=>bar(t.start,t.end-t.start,t.text,'titletrack:'+i,'titletrack')).join(''), 'titletrack')
  if(timeScope==='shot'||inspector==='Camera'||shot().camera?.keys?.length)
    lane('Camera',bar(offset(),shot().duration, shot().cameraLocked?'Locked':'Framing','camera','camtrack')+
      (shot().camera?.keys||[]).map(k=>keyButton(k.frame,'camera',shot().cameraLocked||k.locked)).join(''),'camera')
  for (const [i, a] of shot().actors.entries()) {
    let rail = bar(offset(), shot().duration, a.kind, 'actor:' + i, 'base')
    for (const [j, c] of (a.clips || []).entries())
      rail += bar(offset() + c.start, c.end - c.start, c.name, 'clip:' + i + ':' + j, 'motion')
    for (const k of a.keys || []) rail += keyButton(k.frame,i,k.locked||a.locked)
    lane((actor() === a ? '● ' : '') + a.name, rail, 'actor:' + i)
    if (a.cels?.length)
      lane(
        '   Drawings',
        a.cels
          .map((c) => bar(offset() + c.start, c.end - c.start, c.target, 'cel:' + i + ':' + c.start, 'drawing'))
          .join(''),
        'draw',
      )
  }
  if(compactAudio)lane('Audio · '+p.audio.length,bar(startFrame,span,'Show audio tracks','foldaudio','dialogue'),'foldaudio')
  else for (const bus of ['dialogue', 'sfx', 'music']) {
    let rail = ''
    for (const [i, c] of p.audio.entries())
      if (c.bus === bus) {
        const at = c.start + (c.shotId ? offset(p.shots.find((s) => s.id === c.shotId)) : 0)
        rail += bar(at, c.duration, (c.placeholder ? 'DRAFT · ' : c.approvedForFinal?'AI · ':'') + c.name, 'cue:' + i, bus).replace(
          '</button>',
          wave(c) + '</button>',
        )
      }
    if (rail || bus === 'dialogue') lane(bus[0].toUpperCase() + bus.slice(1), rail, 'audio')
  }
  const count = Math.min(span,Math.max(5, Math.floor((innerWidth-160)/85))*zoomLevel)
  const step=Math.max(1,Math.ceil(span/count))
  const divisions=[1,2,4,6,8,12,p.fps,p.fps*2,p.fps*5,p.fps*10,p.fps*15,p.fps*30,p.fps*60].find(v=>v>=step)||step
  return (
    '<div class="tracks"><div class="lanes" style="width:calc('+zoomLevel*100+'% - '+(zoomLevel-1)+' * var(--label))"><div class="ruler"><small>'+(timeScope==='shot'?'Shot frames':'Episode')+'</small><div class="rail" title="Scrub time · Shift-drag a playback range">' +
    Array.from({ length: Math.ceil(span/divisions) }, (_, i) => {
      const f=i*divisions
      return '<small style="left:'+(f*100/span)+'%">'+(timeScope==='shot'?f+'f':(span/p.fps>=3600?time(f).slice(0,8):time(f).slice(3,divisions%p.fps===0?8:11)))+'</small>'
    }).join('') +
    '</div></div>' +
    rows +
    '<div class="needle">' +
    (range ? '<div class="range" style="' + pos(range.start, range.end - range.start) + '"></div>' : '') +
    (shot().markers || [])
      .map((m) => '<em style="left:' + pct(offset()+m.frame) + '%">⚑</em>')
      .join('') +
    '<div id="playhead"></div></div></div></div>'
  )
}

const lessons = [
  [
    'Start with a set',
    'Select Shot, choose pier under Background, then click Apply.',
    'panel:Shot',
    () => shot().background === 'pier',
  ],
  [
    'Bring in Tavi',
    'Open Library on the left and add Tavi.',
    'dock:Library',
    () => shot().actors.some((a) => a.kind === 'tavi'),
  ],
  [
    'Block a walk',
    'Select Tavi. In Actor, choose ＋ Action, select Walk and click Apply action.',
    'panel:Direct',
    () => actor()?.clips?.some((c) => c.name === 'walk'),
  ],
  [
    'Set a destination',
    'Click the ruler near frame 48. Drag Tavi to the right.',
    'panel:Direct',
    () => actor()?.keys?.some((k) => k.frame > 0 && k.x != null),
  ],
  [
    'Act the line',
    'Try a happy expression at the playhead. Press Space to preview.',
    'panel:Direct',
    () => actor()?.keys?.some((k) => k.expression === 'happy'),
  ],
  ['Draw an expression', 'Choose Draw, paint a held drawing and accept it.', 'draw', () => actor()?.cels?.length],
  ['Add sound', 'Add a sound from disk or hold to record a line for Tavi.', 'audio', () => p.audio.length],
  ['Save your work', 'Press Ctrl S. Use File for checkpoints and restores.', 'save', () => saved === rev],
  [
    'Watch a movie',
    'Export a review movie. Check progress and open the finished path.',
    'export',
    () => status.jobs?.some((j) => j.projectId === p.id && j.state === 'completed'),
  ],
  [
    'Connect an agent',
    'Launch the installed MCP server. Read studio_status and inspect this project before editing.',
    'about',
    () => status.mcpSeen,
  ],
  [
    'Time a scene',
    'Open Sheet, fill a direction and click Save directions. Use Go on a row to jump into the episode.',
    'sheet',
    () => p.sheet?.some((r) => r.direction),
  ],
  [
    'Import artwork',
    'Choose transparent artwork for the front, three-quarter, side or back view. Set the ground at the lower center.',
    'import',
    () => shot().actors.some((a) => a.src),
  ],
  [
    'Edit a rig',
    'Enter the rig editor. Import a PSD, add bones and choose Use in shot to bake a loop.',
    'rig',
    () => shot().actors.some((a) => a.rigDoc),
  ],
  [
    'Frame the camera',
    'Select Camera and choose Close. Move to a later frame and choose Wide.',
    'camera',
    () => shot().camera?.keys?.length > 1,
  ],
  [
    'Cut to a new shot',
    'Select Shot and choose From this frame. Move the new instance independently.',
    'panel:Shot',
    () => p.shots.length > 1,
  ],
  [
    'Correct a line',
    'Choose Record, select an available line and hold a mouth shape on a short range. Save the line.',
    'record',
    () => p.audio.some((c) => c.overrides?.length),
  ],
  [
    'Build a reusable set',
    'Add a prop and choose Publish set under Shot. Place the saved set from the Library.',
    'panel:Shot',
    () => shot().setRef?.assetId,
  ],
  [
    'Review an episode',
    'Add a frame note in Review. Resolve it when your correction is complete.',
    'review',
    () => p.notes?.some((v) => v.done),
  ],
  [
    'Hand off to VEGAS',
    'Export a VEGAS package. Align picture and mix.wav at zero. Mute the mix when using the three stems.',
    'export',
    () => status.jobs?.some((j) => j.projectId === p.id && j.preset === 'vegas' && j.state === 'completed'),
  ],
  [
    'Make a short from a brief',
    'In Brief, choose New film, set the cast and create a storyboard. Render the review, watch and listen, then apply and open it. In the timeline, edit the title or select a bather to revise an entry. Use Undo, save and reopen.',
    'brief',
    () => !!p.director?.spec && !!p.shots.length,
  ],
]
function stageOrder(s) {
  return s.actors.map((a,i)=>({a,i,k:performancePose(p,s,a,frame,offset(s)+frame)}))
    .sort((l,r)=>(r.k.z??r.i)-(l.k.z??l.i)||r.i-l.i)
}
let guide = false
function inspect(s, a) {
  if (inspector === 'Learn') {
    const [title, desc, action, ok] = lessons[learn]
    return (
      '<small>LESSON ' +
      (learn + 1) +
      ' / ' +
      lessons.length +
      '</small><h2>' +
      title +
      '</h2><p>' +
      desc +
      '</p>' +
      b(ok() ? '✓ Done · Continue' : 'Show controls', ok() ? 'advance' : action, 'primary') +
      row(b('Previous', 'back'), b('Skip', 'advance'), b('All lessons', 'course'), b('Pause', 'pauseguide'))
    )
  }
  if (inspector === 'Camera')
    return row('<h2 class="grow">Camera</h2>', b(s.cameraLocked?'Unlock':'Lock','lockcam')) +
      '<p>Shot ' + (p.shots.indexOf(s)+1) + ' · Frame ' + frame + '</p>' +
      '<fieldset class="stack cameraFields" '+(s.cameraLocked?'disabled':'')+'>' +
      '<h3>Key a preset</h3>' + row(b('Wide','preset:1'),b('Medium','preset:1.5'),b('Close','preset:2')) +
      cameraFields() + b('Parallax', 'parallax', s.parallax ? 'active' : '') +
      '</fieldset>' + b('Safe area and thirds', 'guides', guides ? 'active' : '') +
      '<p>Presets add a camera key immediately. Use Key camera to save precise values.</p>'
  if (inspector === 'Shot')
    return (
      field('Shot', 'shotname', s.name) +
      row(
        num('Frames', 'duration', s.duration),
        select('Background', 'bg', s.background?.startsWith('data:') ? 'artwork' : s.background, [
          'blank',
          'pier',
          'tower',
          ...(['jungle','spring','lookout'].includes(s.background)?[s.background]:[]),
          'artwork',
        ]),
      ) +
      select('Timing', 'mode', 'Ripple', ['Ripple', 'Fixed cut']) +
      row(b('Apply', 'setshot', 'primary'), b('Use image', 'background')) +
      row(b('← Earlier', 'earlier'), b('Later →', 'later')) +
      row(b('From this frame', 'continue'), b('Duplicate','duplicate')) +
      b('Publish set', 'publishset') +
      '<h3>Actors · front first</h3>' +
      stageOrder(s)
        .map(({a,i}) => b(a.name, 'actor:' + i))
        .join('') + '<hr>' + b('Delete shot…', 'deleteshot', 'warm')
    )
  if (!a)
    return (
      '<h2>Stage a shot</h2><p>Choose a character or prop from the library. Use Camera to frame the shot.</p>' +
      b('Explore library', 'dock:Library', 'primary') +
      b('Import artwork', 'import') +
      b('Create a rig', 'rig')
    )
  const k = actorPose(s,a,frame,p.fps)
  const caps=actorControls(a,k.view)
  return (
    row('<h2 class="grow">' + esc(a.name) + '</h2>', b(a.locked ? 'Unlock' : 'Lock', 'lockactor')) +
    '<small class="asset-type">'+esc(caps.label)+'</small>'+
    (p.director?.contacts?.some(c=>c.role===a.role) ? b('Adjust entry and splash','adjustentry','active') : '') +
    row(b('＋ Action', 'action', 'primary'), b('Pose', 'poses','','Save a reusable pose'), b('Rig', 'rig')) +
    (a.kind==='image' ? b('Build cutout','cutout') : '') +
    (caps.expressions.length>1 ? select('Expression','expression', k.expression,caps.expressions)
     : a.kind!=='prop'? b('Register face parts', 'faceparts'): '') +
    row(
      caps.views.length>1 ? select('View','view',k.view,caps.views) : '<small class="grow">'+esc(k.view)+' view</small>',
      b(k.flip ? 'Unflip' : 'Mirror', 'flip'),
    ) +
    '<h3>Pose at frame ' +
    frame +
    '</h3>' +
    row(num('X', 'x', k.x), num('Y', 'y', k.y)) +
    row(num('Scale', 'scale', k.scale, 0.05), num('Rotate °', 'rotation', k.rotation)) +
    (caps.arm || caps.head || caps.leg ? row(caps.arm?num('Arm °', 'arm', k.arm):'', caps.head?num('Head °', 'head', k.head):'', caps.leg?num('Leg °', 'leg', k.leg):''):'') +
    (a.keys?.some(key=>key.frame===frame) ? b('Remove current key', 'unkey') : '') +
    '<h3>Staging</h3>' +
    row(b('Forward', 'up'), b('Back', 'down'), b('Attach', 'attach')) +
    row(b('Publish', 'publish'), b('Views', 'views'), b('Remove', 'remove', 'warm')) +
    b('Capture custom action', 'capture')
  )
}
const cameraFields = () => {
  const c = camera(shot(), frame)
  return row(num('Pan X', 'pan', c.x), num('Pan Y', 'tilt', c.y), num('Zoom', 'zoom', c.zoom, 0.1))
}
const mutable = (a) => {
  if (!a) fail('Select a character or prop first.')
  if (a.locked) fail('Unlock ' + a.name + ' to edit it.')
  return a
}
function keyAt(a, at, patch) {
  mutable(a)
  if (a.kind && (patch.x != null || patch.y != null)) {
    const present = actorPose(shot(),a,at,p.fps)
    const base = basePosition(a, at, patch.x ?? present.x, patch.y ?? present.y, p.fps, shot())
    if (patch.x != null) patch.x = base.x
    if (patch.y != null) patch.y = base.y
  }
  a.keys ??= []
  let k = a.keys.find((k) => k.frame === at)
  if (!k) {
    k = { frame: at }
    a.keys.push(k)
  }
  if (k.locked) fail('This key is locked.')
  Object.assign(k, patch, { manual: true })
  a.keys.sort((l, r) => l.frame - r.frame)
}
function setPose(patch) {
  keyAt(actor(), frame, patch)
  return commit('Key pose')
}
function jump(f) {
  f = Math.max(0, Math.min(total() - 1, f))
  for (const s of p.shots) {
    if (f < s.duration) {
      if (s !== shot()) {
        choose(s, f)
        render()
      } else {
        frame = f
        paint()
      }
      return
    }
    f -= s.duration
  }
}
function stop() {
  playing = false
  for (const a of audios) {
    a.audio.pause()
    a.audio._source?.disconnect()
    a.gain?.disconnect()
  }
  audios = []
  if ($('#play')) $('#play').textContent = '▶'
}
let run = 0, previewBus
function eventGain(c,q){
  const bindings = [c,p.mix?.[c.bus||'dialogue'],p.mix?.master]
  if (c.actorId) bindings.push(p.mix?.[c.actorId],p.mix?.actors?.[c.actorId])
  return bindings.reduce((g,v)=>v?.muted?0:g*(v?.gain??1),1) *
    (c.fadeIn?Math.min(1,q/p.fps/c.fadeIn):1)*(c.fadeOut?Math.min(1,(c.duration-q)/p.fps/c.fadeOut):1)
}
function play() {
  if (playing) {
    stop()
    render()
    return
  }
  if (offset() + frame >= (range?.end || total()) - 1 || offset() + frame < (range?.start || 0))
    jump(range?.start || 0)
  const start = offset() + frame,
    begin = performance.now(),
    id = ++run
  playing = true
  audios = p.audio.map((c) => {
    const audio = new Audio(c.src)
    let gain
    if(window.AudioContext){
      previewBus ??= new AudioContext()
      if(previewBus.state==='suspended') previewBus.resume().catch(()=>{})
      const source=previewBus.createMediaElementSource(audio)
      gain=previewBus.createGain()
      source.connect(gain).connect(previewBus.destination)
      audio._source=source
    }
    audio.playbackRate = c.speed || 1
    audio.preservesPitch = false
    const at = c.start + (c.shotId ? offset(p.shots.find((s) => s.id === c.shotId)) : 0)
    return { audio, c, at, gain, on: false }
  })
  const tick = () => {
    if (!playing || id !== run) return
    const f = start + Math.floor(((performance.now() - begin) * p.fps) / 1000)
    if (f >= Math.min(total(), range?.end || total())) {
      stop()
      jump(loop ? range?.start || 0 : Math.min(total(), range?.end || total()) - 1)
      render()
      if (loop) play()
      return
    }
    jump(f)
    for (const t of audios) {
      const { audio, c, at } = t,
        bus = p.mix?.[c.bus] || {},
        voice = p.mix?.[c.actorId] || {},
        q = f - at
      if (
        q < 0 ||
        q >= c.duration ||
        c.muted ||
        bus.muted ||
        voice.muted ||
        (solo.size && !solo.has('master') && !solo.has(c.actorId) && !solo.has(c.bus))
      ) {
        if (t.on) audio.pause()
        continue
      }
      const g = eventGain(c,q)
      if(t.gain) t.gain.gain.value=g
      else audio.volume=Math.min(1,g)
      if (!t.on) {
        t.on = true
        audio.currentTime = (c.trim || 0) + (q / p.fps) * (c.speed || 1)
        audio.play().catch(() => toast('Preview unavailable for ' + c.name))
      }
    }
    requestAnimationFrame(tick)
  }
  tick()
}
function context(cue) {
  return {
    p,
    shot: shot(),
    actor: actor(),
    cue,
    frame,
    live: () => p,
    approveReading,
    convertReading(line){
      if(!p.audio.includes(line)||shot().id!==line.shotId)fail('Reopen the current line first.')
      const speaker=mutable(shot().actors.find(a=>a.id===line.actorId))
      choose(shot(),line.start,speaker.id)
      render()
      provider(line)
    },
    revision: () => rev,
    selectActor: (id) => {
      actorId = id
      inspector = 'Direct'
      render()
    },
    commit,
    api,
    toast,
    modal,
    close,
    cache,
  }
}
async function actionDialog(c) {
  mutable(actor())
  return (await import('./actions.js')).actions(context(), c)
}
async function loadAssets() {
  const r = await api('library')
  assets = r.assets
  coverage = r.indexedProjects
}
async function putAsset(v) {
  const s = shot()
  const ref = v.id ? { assetId: v.id, assetRevision: v.revision, libraryId: v.libraryId } : {}
  if (v.cel) {
    const a = mutable(actor())
    a.cels ??= []
    const end = Math.min(frame + v.cel.end - v.cel.start, s.duration)
    if (a.cels.some((c) => c.target === v.cel.target && c.start < end && c.end > frame))
      fail('Another drawing already occupies these frames.')
    a.cels.push({ ...copy(v.cel), ...ref, id: uid(), start: frame, end })
  } else if (v.actor) {
    const a = {
      ...copy(v.actor),
      id: uid(),
      assetId: v.id,
      assetRevision: v.revision,
      revision: v.revision,
      libraryId: v.libraryId,
    }
    s.actors.push(a)
    actorId = a.id
  } else if (v.background) {
    s.background = v.background
    s.setRef = ref
    if (v.camera) s.camera = copy(v.camera)
    if (v.actors) s.actors.push(...copy(v.actors).map((a) => ({ ...a, id: uid() })))
  } else if (v.pose) return setPose({ ...v.pose, ...ref })
  else if (v.action) {
    p.actions ??= []
    p.actions.push({ ...copy(v.action), ...ref })
  } else fail('Unsupported library item.')
  inspector = 'Direct'
  await commit('Place ' + v.name)
}
function rebuildIds(shots) {
  for (const s of shots) {
    const ids = new Map(s.actors.map((a) => [a.id, uid()]))
    s.id = uid()
    s.approved = false
    for (const a of s.actors) {
      a.id = ids.get(a.id)
      for (const link of a.attach || []) link.parentId = ids.get(link.parentId) || null
      for (const obj of [...(a.clips || []), ...(a.cels || [])]) obj.id = uid()
    }
  }
}
function catalog() {
  const fields = ['Rigged', 'Composite', 'Unused']
  modal(
    'Browse assets',
    '<details><summary>Library and temporary storage</summary><p>' +
      esc(status.libraryRoot) +
      ' · ' +
      esc(status.libraryId) +
      ' · ' +
      coverage +
      ' indexed projects</p>' +
      field('Portable library path', 'rootPath', '') +
      row(
        b('Reconnect same library', 'mount'),
        b('Use another', 'switchlibrary'),
        b('Create here', 'initialize'),
      ) +
      '<details><summary>Temporary media · ' +
      (status.scratchAvailable === false ? 'Offline' : esc(status.scratchDir)) +
      '</summary><div class="stack">' +
      field('Scratch parent folder · leave empty for default', 'scratchRoot', status.scratchPath || '') +
      b('Set scratch folder', 'scratch') +
      '</div></details></details>' +
      row(
        field('Search names, tags or collections', 'query', ''),
        ...fields.map(
          (k) => '<span><input type="checkbox" id="' + k + '"> ' + (k === 'Unused' ? '0 projects' : k) + '</span>',
        ),
      ) +
      '<div id="inventory" class="stack"></div>',
  )
  const list = () => {
    const q = val('query').toLowerCase()
    $('#inventory').innerHTML =
      assets
        .map((v, i) => {
          const refs = [...new Set((v.actors || []).map((a) => a.assetId).filter(Boolean))]
          if (
            ![v.name, v.tags, v.type, v.collection, v.id].join(' ').toLowerCase().includes(q) ||
            ($('#Unused').checked && v.projectCount) ||
            ($('#Composite').checked && refs.length < 2) ||
            ($('#Rigged').checked && v.actor?.kind !== 'tavi' && !v.actor?.cutout && !(v.actor?.rigDoc?.skeleton?.bones?.length > 1))
          )
            return ''
          const used =
            v.usedIn?.map((x, j) => (x.local ? b(x.name, 'used:' + i + ':' + j) : esc(x.name) + ' (offline)')) ||
            []
          const findName = (id) => esc(assets.find((a) => a.id === id)?.name || id)
          return (
            '<div class="card stack">' +
            row(
              '<b class="grow">' +
                esc(v.name) +
                '</b><small>' +
                esc(v.type) +
                ' · r' +
                v.revision +
                ' · ' +
                esc(v.collection) +
                '</small>',
              v.template ? b('New episode', 'template:' + i, 'primary') : editing ? b('Place', 'lib:' + i) : '',
              editing && v.actor && actor()?.assetId === v.id ? b('Adopt', 'adopt:' + i) : '',
            ) +
            row('<small>Saved projects · ' + v.projectCount + (editing && saved!==rev && p.shots.some(s=>s.actors.some(a=>a.assetId===v.id)) ? ' · Used in current working copy' : '') + '</small>', ...used) +
            (refs.length ? '<p>Contains ' + refs.map(findName).join(', ') + '</p>' : '') +
            (v.usedBy?.length ? '<p>Used in ' + v.usedBy.map(findName).join(', ') + '</p>' : '') +
            '</div>'
          )
        })
        .join('') || '<p>No matching assets. Publish a character, action or set from your shot.</p>'
  }
  for (const id of ['query', ...fields]) $('#' + id).oninput = list
  list()
}
function publish(type, obj) {
  const a = actor()
  modal(
    'Publish ' + type,
    field('Name', 'assetname', obj.name || a?.name || shot().name) +
      field('Tags', 'tags', '') +
      field('Collection', 'collection', '') +
      select(
        'Version',
        'version',
        'New asset',
        a?.assetId && type === 'character' ? ['New asset', 'New revision'] : ['New asset'],
      ) +
      b('Publish to library', 'post', 'primary'),
  )
  $('[data-do="post"]').onclick = async () => {
    const v = {
      ...obj,
      type,
      name: val('assetname'),
      id: val('version') === 'New asset' ? uid() : a.assetId,
      tags: val('tags'),
      collection: val('collection'),
    }
    if (v.actor) {
      v.actor = { ...v.actor, name: v.name, clips: [], keys: [], attach: [], cels: [] }
      delete v.actor.assetId
      delete v.actor.assetRevision
      delete v.actor.libraryId
    }
    const r = await api('publish', { asset: v, libraryId: status.libraryId, requestId: uid() })
    if (v.actor) {
      a.assetId = v.id
      a.assetRevision = r.asset.revision
      a.revision = r.asset.revision
      a.libraryId = r.asset.libraryId
      a.name = v.name
      await commit('Link published asset')
    }
    close()
    await loadAssets()
    toast('Published ' + v.name)
    dock = 'Library'
    render()
  }
}
async function reviewArtwork(a, item) {
  if (item.libraryId !== a.libraryId && a.libraryId) fail('Reconnect the original library first.')
  const old = a.views || {},
    next = item.actor.views || {}
  const views = [...new Set([...Object.keys(old), ...Object.keys(next)])]
  const layerSet = (owner, view) => owner.cutout?.view===view ? owner.cutout : owner.cutouts?.[view]
  const summary = views.map((k, i) => {
    const before = old[k],
      after = next[k]
    const state = !after
      ? 'Removed'
      : !before
        ? 'Added'
        : JSON.stringify([before,layerSet(a,k)]) === JSON.stringify([after,layerSet(item.actor,k)])
          ? 'Unchanged'
          : 'Changed'
    return row(
      '<b class="grow">' + esc(k) + '</b>',
      esc(state),
      select('Map to', 'mapping' + i, after ? k : 'Keep local', ['Keep local', ...Object.keys(next)]),
    )
  })
  const rig = () => (item.actor.frames?.length ? item.actor.frames.length + ' baked frames' : item.actor.kind)
  modal(
    'Review artwork revision',
    '<p>' +
      esc(a.name) +
      ' · r' +
      esc(a.assetRevision || a.revision) +
      ' → r' +
      item.revision +
      ' · ' +
      esc(rig()) +
      '</p>' +
      '<div class="two"><div>Current<canvas width="288" height="162"></canvas></div><div>Proposed<canvas width="288" height="162"></canvas></div></div>' +
      '<p id="revisionStatus" role="status"></p>'+summary.join('') +
      '<p>Only this actor changes. Placed keys, holds and timing remain local. Choose Keep local for any view you want to retain.</p>' +
      row(b('Cancel', 'close'), b('Adopt in this shot', 'applyrevision', 'primary')),
  )
  const same = shot()
  thumb($('article canvas'), same, frame)
  const mapped = () => {
    const candidate = copy(a)
    for (const k of ['src', 'frames', 'rigDoc', 'rigView', 'rigAnimation', 'rigSkin','rigRegistration', 'kind'])
      candidate[k] = item.actor[k]
    candidate.views = {}
    views.forEach((v, j) => {
      const target = val('mapping' + j)
      const data = target === 'Keep local' ? old[v] : next[target]
      if (data) candidate.views[v] = copy(data)
    })
    const groups = views.flatMap((v,j)=>{
      const choice=val('mapping'+j)
      const group=choice==='Keep local'?layerSet(a,v):layerSet(item.actor,choice)
      return group?[{...copy(group),view:v}]:[]
    })
    if(views.length)setCutouts(candidate,groups)
    candidate.assetRevision = item.revision
    candidate.revision = item.revision
    candidate.viewOverrides = views.filter((v, j) => val('mapping' + j) !== v)
    return registerActions(candidate, p.fps)
  }
  let ticket = 0
  const apply=$('[data-do="applyrevision"]'), notice=$('#revisionStatus')
  const preview = async () => {
    const pass = ++ticket
    apply.disabled = true
    notice.textContent = 'Preparing proposed frame…'
    try {
      const selected = mapped()
      if (selected.cutout && !selected.views?.[selected.cutout.view]?.src && !selected.views?.[selected.cutout.view] && !selected.src) throw Error('Missing cutout base')
      const local = { ...same, actors: same.actors.map((actor) => (actor === a ? selected : actor)) }
      const temp = { ...p, width: 288, height: 162, shots: p.shots.map((s) => (s === same ? local : s)) }
      const art = await prepare(temp, (src) => cache.get(src) || image(src))
      if (pass !== ticket || !dlg.open || !apply.isConnected) return
      draw($$('article canvas')[1].getContext('2d'), temp, offset() + frame, art)
      notice.textContent = 'Comparing frame ' + frame
      apply.disabled = false
    } catch {
      if (pass===ticket) notice.textContent = 'Preview failed. Choose another view or replace the source artwork before adoption.'
    }
  }
  for (const el of $$('article select')) el.onchange = preview
  apply.onclick = async () => {
    const obj = mapped()
    delete a.cutout
    delete a.cutouts
    Object.assign(a, obj)
    close()
    await commit('Adopt artwork revision')
  }
  await preview()
}
async function intake(views = false) {
  const current = views ? mutable(actor()) : null,
    labels = ['front', 'right', 'profile', 'back']
  modal(
    'Registered artwork',
    field('Character name', 'charname', current?.name || 'New character') +
      (views ? '' : select('Type', 'kind', 'image', ['image', 'prop'])) +
      '<p>Use matching transparent PNG canvases with feet at bottom center. For layered PSD or bones, use the rig editor.</p><div class="two">' +
      labels
        .map(
          (l, i) =>
            '<label>' +
            ['Front', 'Three-quarter', 'Profile', 'Back'][i] +
            '<input id="v' +
            i +
            '" type="file" accept="image/png,image/webp,image/jpeg"><img style="height:76px;max-width:140px;object-fit:contain" alt="No art" id="art' +
            i +
            '"></label>',
        )
        .join('') +
      '</div>' +
      row(b('Accept artwork', 'addart', 'primary'), b('Open rig editor', 'rig')),
  )
  const parts = { ...current?.views }
  labels.forEach((l, i) => {
    const preview = $('#art' + i),
      input = $('#v' + i)
    if (parts[l]?.src || typeof parts[l] === 'string') preview.src = parts[l].src || parts[l]
    input.onchange = async () => {
      const src = await data(input.files[0])
      await image(src)
      preview.src = src
      parts[l] = { ...(typeof parts[l] === 'object' ? parts[l] : {}), src }
    }
  })
  $('[data-do="addart"]').onclick = async () => {
    const v = labels.find((k) => typeof parts[k] === 'string' || parts[k]?.src)
    if (!v) fail('Choose artwork first.')
    const a = current || newActor(val('charname'), val('kind'), parts[v].src)
    a.name = val('charname')
    a.views = parts
    a.view = v
    a.src = parts[v].src || parts[v]
    registerActions(a, p.fps)
    if (!current) {
      shot().actors.push(a)
      actorId = a.id
    }
    close()
    inspector = 'Direct'
    await commit('Register views')
  }
}

async function audioAdd(src, name, bus = 'sfx', draft = false, replace, details = {}) {
  const meta = await api('analyze', { src, fps: p.fps })
  let a = actor()
  const cue = {
    ...meta,
    id: uid(),
    name,
    src,
    bus,
    shotId: bus === 'music' ? null : shotId,
    actorId: bus === 'dialogue' ? a?.id : null,
    start: bus === 'music' ? offset() + frame : frame,
    gain: 1,
    speed: 1,
    trim: 0,
    placeholder: draft,
    ...details,
  }
  if (replace) {
    if (!p.audio.includes(replace)) fail('Refresh the active sound first.')
    ;(await import('./dialogue.js')).adoptTake(replace, src, meta, p.fps, details)
    replace.sourceName = details.sourceName || name
    if (replace.bus !== 'dialogue') replace.name = name
  } else p.audio.push(cue)
  close()
  await commit(replace ? 'Replace take' : 'Add ' + name)
  if (cue.duration + cue.start > (cue.shotId ? shot().duration : total()))
    toast('Audio extends beyond the cut. Trim the event or extend the shot.')
}
async function audioDialog(target) {
  const m = modal(
    target ? 'Replace ' + target.name : 'Add sound',
    (target
      ? '<p>Replace the ' +
        esc(target.bus) +
        ' at frame ' +
        target.start +
        '. The previous take stays in the project until final lock.</p>'
      : select('Track', 'bus', 'sfx', ['dialogue', 'sfx', 'music'])) +
      row(
        b('Choose file', 'audiofile', 'primary'),
        target ? '' : b('Hold to record…', 'record'),
        target ? '' : b('Voice tools', 'voices'),
      ) +
      field('Paste a file path', 'soundPath', '') +
      b('Use pasted file', 'frompath') +
      '<div id="latest" class="stack"></div>',
  )
  const root = $('#latest'),
    doc = p,
    position = frame
  const use = (src, name) => {
    if (!root.isConnected || !dlg.open || p !== doc || frame !== position)
      fail('This target changed. Choose the event again.')
    return audioAdd(src, name, target?.bus || val('bus'), false, target, { origin: 'import', sourceName: name })
  }
  m.querySelector('[data-do="audiofile"]').onclick = async () => {
    const f = await file('audio/*')
    return use(await data(f), f.name)
  }
  m.querySelector('[data-do="frompath"]').onclick = async () => {
    const r = await api('audioFile', { path: val('soundPath').trim().replace(/^"|"$/g, '') })
    return use(r.src, r.name)
  }
  try {
    const f = await api('latest')
    if (!root.isConnected) return
    const r = await api('audioFile', { path: f.path }),
      meta = await api('analyze', { src: r.src, fps: p.fps })
    if (!root.isConnected) return
    $('#latest').innerHTML =
      '<h3>Latest in Downloads</h3><p>' +
      esc(f.path) +
      ' · ' +
      (meta.duration / p.fps).toFixed(2) +
      's</p>' +
      b('Use latest', 'useLatest')
    m.querySelector('[data-do="useLatest"]').onclick = () => use(r.src, r.name)
  } catch {
    if (root.isConnected) root.textContent = 'No recent usable audio in Downloads.'
  }
}
function mix() {
  const ids = [...new Set(['dialogue', 'music', 'sfx', ...p.audio.map((c) => c.actorId).filter(Boolean),'master'])]
  const label = (id) => p.shots.flatMap((s) => s.actors).find((a) => a.id === id)?.name || id
  function level(id) {
    return p.audio
      .filter((c) => id==='master'||c.bus === id || c.actorId === id)
      .reduce((peak, c) => {
        const q = offset() + frame - c.start - (c.shotId ? offset(p.shots.find((s) => s.id === c.shotId)) : 0)
        const index = Math.floor((q / c.duration) * (c.waveform?.length || 0))
        return Math.max(peak, (c.waveform?.[index] || 0) * eventGain(c,q))
      }, 0)
  }
  modal(
    'Mix & takes',
    '<p>Levels at ' +
      time(offset() + frame) +
      ' · 1.0 is unity gain</p>' +
      ids
        .map((id, i) => {
          const m = p.mix[id] || {}
          return row(
            num(label(id) + ' gain', 'gain' + i, m.gain ?? 1, 0.05),
            '<span><input type="checkbox" id="mute' + i + '" ' + (m.muted ? 'checked' : '') + '> Mute</span>',
            '<span><input type="checkbox" id="solo' +
              i +
              '" ' +
              (solo.has(id) ? 'checked' : '') +
              '> Solo preview</span>',
            '<meter title="Peak at playhead" min="0" max="1" high=".92" optimum=".4" value="' +
              level(id) +
              '"></meter>',
          )
        })
        .join('') +
      b('Apply mix', 'applymix', 'primary') +
      '<h3>Events</h3>' +
      p.audio
        .map((c, i) =>
          row(
            b(c.name, 'cue:' + i),
            '<small>' + esc(c.bus) + ' · ' + c.duration + 'f</small>',
            b('Edit', 'event:' + i),

            b('Remove', 'removecue:' + i),
          ),
        )
        .join(''),
  )
  $('[data-do="applymix"]').onclick = () => {
    solo = new Set(ids.filter((k, i) => $('#solo' + i).checked))
    ids.forEach((k, i) => (p.mix[k] = { ...p.mix[k], gain: Math.max(0, n('gain' + i)), muted: $('#mute' + i).checked }))
    close()
    commit('Mix')
  }
}
function editEvent(c) {
  modal(
    c.name,
    field('Name', 'eventname', c.name) +
      (c.link ? row(select('Contact · '+c.link.role,'cuefollow',c.link.mode==='detached'?'Detached':'Follow',['Follow','Detached']),
        b(c.locked?'Unlock sound':'Lock sound','protectsound',c.locked?'warm':'')) : '') +
      row(num('Start frame', 'begin', c.start), num('Duration', 'span', c.duration)) +
      row(
        num('Trim seconds', 'trim', c.trim, 0.01),
        num('Speed', 'speed', c.speed || 1, 0.05),
        num('Gain', 'gain', c.gain ?? 1, 0.05),
      ) +
      row(num('Fade in (s)', 'fi', c.fadeIn, 0.05), num('Fade out (s)', 'fo', c.fadeOut, 0.05)) +
      row(
        b('Apply timing', 'timing', 'primary'),
        b('Replace from file or path', 'replaceaudio:' + p.audio.indexOf(c)),
      ),
  )
  if (c.link) $('[data-do="protectsound"]').onclick=async ()=>{
    c.locked=!c.locked
    close()
    await commit('Change sound protection')
  }
  $('[data-do="timing"]').onclick = async () => {
    if (c.locked) fail('Unlock this audio event first.')
    if (
      n('speed') <= 0 ||
      !Number.isInteger(n('span')) ||
      !Number.isInteger(n('begin')) ||
      n('span') <= 0 ||
      n('trim') < 0 ||
      n('begin') < 0 ||
      Math.min(n('fi'), n('fo'), n('gain')) < 0
    )
      fail('Check duration, start and playback speed.')
    const meta = await api('analyze', { src: c.src, fps: p.fps, trim: n('trim'), speed: n('speed') })
    const { mergeMouth } = await import('./dialogue.js')
    meta.mouth = mergeMouth(c, meta.mouth || [], Math.min(n('span'), meta.duration))
    if(c.link) {
      const mode = val('cuefollow')==='Detached'?'detached':'follow'
      const contact = p.director?.contacts?.find(v=>v.role===c.link.role&&v.shotId===c.shotId)
      const offset = contact && c.link.kind==='splash' ? n('begin')-contact.frame : (c.link.offset||0)+n('begin')-c.start
      c.link={...c.link,mode,offset}
    }
    Object.assign(c, meta, {
      reviewTiming:
        c.bus === 'dialogue' &&
        (n('speed') !== (c.speed || 1) || n('span') !== c.duration || n('trim') !== (c.trim || 0)),
      name: val('eventname'),
      start: n('begin'),
      duration: Math.min(n('span'), meta.duration),
      trim: n('trim'),
      gain: n('gain'),
      speed: n('speed'),
      fadeIn: n('fi'),
      fadeOut: n('fo'),
      manual: true,
    })
    close()
    await commit('Edit sound')
  }
}
function canApprove(c) {
  return c.bus==='dialogue' && c.origin==='synthetic' && c.provider==='openai' && c.placeholder===true && c.src && !c.locked
}
async function approveReading(c) {
  if(!p.audio.includes(c)||!canApprove(c))fail('Reopen the current OpenAI draft before approval.')
  const ok=await command('change',{command:'take',cueId:c.id,approveForFinal:true,label:'Use OpenAI reading in final'})
  if(ok){close();toast('Ready for final export. Earlier takes are still available.')}
  return ok
}
function provider(performed) {
  const a=mutable(actor()), original=p.id, revision=rev
  const cues=p.audio.filter(c=>c.actorId===a.id && c.shotId===shotId && c.bus==='dialogue' && c.src && !c.locked && !c.placeholder && !['synthetic','conversion'].includes(c.origin))
  const saved=a.voiceProvider||'elevenlabs'
  const profiles=structuredClone(a.casting||{})
  profiles[saved]??={id:a.voiceId||'',name:a.voiceName||'',tts:a.ttsModel||(!a.convertModel?a.model:'')||'',convert:a.convertModel||''}
  profiles.elevenlabs??={}
  const stock=['marin','cedar','alloy','ash','ballad','coral','echo','sage','shimmer','verse']
  const oaModel='gpt-realtime-2.1'
  profiles.openai??={}
  profiles.openai.tts=oaModel
  profiles.openai.id||='marin'
  if(!stock.includes(profiles.openai.id))stock.push(profiles.openai.id)
  profiles.elevenlabs.convert||='eleven_multilingual_sts_v2'
  let generation=a.generationProvider==='elevenlabs'?'elevenlabs':'openai'
  let service=performed?'elevenlabs':generation,op=performed?'convert':'tts',catalog,loading=false
  const panel=modal('Voice casting · '+a.name,
    row('<label>Task<select id="operation"><option value="tts">Generate speech</option><option value="convert">Change my voice</option></select></label>',
      '<label>Provider<select id="speechProvider"><option value="openai">OpenAI</option><option value="elevenlabs">ElevenLabs</option></select></label>')+
    '<div id="studioVoice">'+row(select('Voice','stockVoice',profiles.openai.id,stock),
      '<label>Model<input readonly value="GPT-Realtime-2.1"></label>')+'</div>'+
    '<div id="performed">'+select('Unlocked recording','sourceCue','Choose a recording',['Choose a recording',...cues.map((c,i)=>(i+1)+' · F '+c.start+' · '+c.name)])+
    '<audio controls id="sourcePreview" hidden></audio><small id="sourceHint"></small></div>'+
    '<div id="directory">'+row(b('Fetch voices and models','fetchvoices'),'<small id="availability">Or enter the IDs below.</small>')+
    '<div id="options"></div></div>'+
    '<div id="elevenVoice" class="stack">'+row(field('Voice ID','voice',''),field('Display name','voiceLabel',''))+
    field('Model ID','model','')+'</div>'+
    '<details id="tuning"><summary>Voice settings</summary><small>Leave blank for the provider defaults.</small>'+
    row(field('Stability · 0–1','stability','','number','min="0" max="1" step=".05"'),
    field('Similarity · 0–1','similarity_boost','','number','min="0" max="1" step=".05"'))+'</details>'+
    '<label id="lineText">Script<textarea id="prompt"></textarea></label>'+
    '<p id="scope"></p><div role="status" id="voiceResult"></div>'+
    row(b('Save casting','cast'),b('Send and generate','generate','primary'))+
    '<div id="candidate" class="stack"></div>')
  const get=id=>panel.querySelector('#'+id)
  const button=name=>panel.querySelector('[data-do="'+name+'"]')
  const keys=['stability','similarity_boost']
  const status=msg=>{if(btn.isConnected)get('voiceResult').textContent=msg}
  const btn=button('generate')
  const remember=()=>{
    const profile=profiles[service]
    if(service==='openai'){
      profile.id=val('stockVoice')
      profile.name=profile.id
      profile.tts=oaModel
      profile.ttsSettings={}
      return
    }
    profile.id=val('voice').trim()
    profile.name=val('voiceLabel').trim()
    profile[op]=val('model').trim()
    profile[op+'Settings']=Object.fromEntries(keys.filter(k=>val(k)!=='').map(k=>[k,n(k)]))
  }
  function showList(){
    if(!catalog)return
    const models=catalog.models.filter(m=>m[op])
    const voices=catalog.voices
    get('availability').textContent=[catalog.restrictedVoices?'Voices Read disabled.':'',catalog.restrictedModels?'Models Read disabled.':'',
      catalog.restrictedVoices||catalog.restrictedModels?'Manual IDs still work with generation permission.':''].join(' ')
    get('options').innerHTML=row(voices.length?select('Voice','vlist','',['',...voices.map(v=>v.name+' · '+v.id)]):'',
      models.length?select('Compatible model','mlist','',['',...models.map(m=>m.id)]):'')+
      (catalog.nextPageToken?b('More voices','morevoices'):'')
    if(get('vlist'))get('vlist').onchange=()=>{
      const choice=voices[get('vlist').selectedIndex-1]
      if(choice){get('voice').value=choice.id;get('voiceLabel').value=choice.name}
    }
    if(get('mlist'))get('mlist').onchange=()=>{if(val('mlist'))get('model').value=val('mlist')}
    if(button('morevoices'))button('morevoices').onclick=()=>discover(catalog.nextPageToken)
  }
  function refresh(){
    const oa=service==='openai',convert=op==='convert',profile=profiles[service]
    get('speechProvider').value=service
    get('speechProvider').disabled=convert
    get('studioVoice').hidden=!oa
    get('elevenVoice').hidden=oa
    get('stockVoice').value=profiles.openai.id
    get('operation').value=op
    get('directory').hidden=get('tuning').hidden=oa
    get('performed').hidden=!convert
    get('lineText').hidden=convert
    get('sourceHint').textContent=cues.length?'Only the selected audio is sent. Compare pauses, emphasis and cadence before accepting.':'Record or import a human performance for this character first.'
    get('voice').value=oa?'':profile.id||''
    get('voiceLabel').value=oa?'':profile.name||''
    get('model').value=oa?'':profile[op]||''
    get('model').placeholder=oa?'Realtime speech model':convert?'e.g. eleven_multilingual_sts_v2':'e.g. eleven_flash_v2_5'
    for(const k of keys)get(k).value=profile[op+'Settings']?.[k]??''
    get('scope').textContent=oa?'OpenAI reads your script. Listen, then keep a draft or use the reading in the final cut. API charges may apply.':
      convert?'ElevenLabs changes the voice of your performance. The original stays in your project. Charges may apply.':
      'ElevenLabs reads the script as a draft. Charges may apply.'
    btn.textContent=convert?'Send and convert':'Send and generate'
    get('sourcePreview').pause()
    get('candidate').replaceChildren()
    status('')
    showList()
  }
  get('speechProvider').onchange=()=>{remember();generation=service=val('speechProvider');refresh()}
  get('operation').onchange=()=>{remember();op=val('operation');service=op==='convert'?'elevenlabs':generation;refresh()}
  get('voice').oninput=()=>{get('voiceLabel').value=''}
  get('sourceCue').onchange=()=>{
    const cue=cues[get('sourceCue').selectedIndex-1],audio=get('sourcePreview')
    audio.pause();audio.hidden=!cue
    if(cue){audio.src=cue.src;audio.currentTime=cue.trim||0;audio.playbackRate=cue.speed||1}
  }
  async function discover(pageToken){
    if(loading)return
    loading=true
    const trigger=button('fetchvoices')
    trigger.disabled=true
    try{
      const data=await api('generate',{provider:'elevenlabs',kind:'voices',pageToken,consent:true})
      if(!trigger.isConnected)return
      if(pageToken)data.voices=[...catalog.voices,...data.voices]
      catalog=data;showList()
    }catch(e){status(e.message)}
    finally{loading=false;trigger.disabled=false}
  }
  button('fetchvoices').onclick=()=>discover()
  const chosen=()=>{
    remember()
    const profile=profiles[service]
    if(!profile.id||!profile[op])fail('Choose a voice and model or enter both IDs.')
    if(service==='elevenlabs')for(const name of keys)if(!get(name).checkValidity())fail('Use voice settings from 0 to 1.')
    return profile
  }
  button('cast').onclick=async()=>{
    try{
      const profile=chosen()
      if(revision!==rev||original!==p.id)fail('Reopen casting after the project change.')
      Object.assign(mutable(a),{voiceId:profile.id,voiceName:profile.name||profile.id,voiceProvider:service,generationProvider:generation,casting:profiles,
        model:profile[op],ttsModel:profile.tts||'',convertModel:profile.convert||''})
      close();await commit('Save casting')
    }catch(e){status(e.message)}
  }
  // A paid result stays bound to the actor, shot, line and revision that requested it.
  const owner=shotId, at=frame
  const guard=e=>{
    if(!btn.isConnected||!btn.disabled)return
    e.preventDefault()
    e.stopPropagation()
    toast(get('candidate').children.length?'Accept or discard the take before closing.':'Waiting for the voice request to finish.')
  }
  dlg.addEventListener('cancel',guard)
  dlg.addEventListener('close',()=>dlg.removeEventListener('cancel',guard),{once:true})
  dlg.querySelector('header button').addEventListener('click',guard)
  function freeze(on){
    for(const el of panel.querySelectorAll('input,textarea,select,button')){
      if(el.closest('#candidate'))continue
      if(on){el.dataset.prior=String(el.disabled);el.disabled=true}
      else if(el.dataset.prior!==undefined){el.disabled=el.dataset.prior==='true';delete el.dataset.prior}
    }
  }
  btn.onclick=async()=>{
    if(btn.disabled||loading)return
    try{
      const profile=chosen(),provider=service,kind=op,voiceId=profile.id,model=profile[kind],label=profile.name
      const cue=kind==='convert'?cues[get('sourceCue').selectedIndex-1]:null
      const text=cue?(cue.text||cue.name||'Voice conversion'):val('prompt').trim()
      if(kind==='convert'&&!cue)fail('Select an unlocked performed recording.')
      if(kind==='tts'&&!text)fail('Enter a line for draft speech.')
      const start=cue?.start??at
      let end=Math.min(shot().duration,cue?start+(cue.reserved||cue.duration):Infinity)
      for(const line of p.audio){
        if(line.bus!=='dialogue'||line.shotId!==owner||line.actorId!==a.id||line.id===cue?.id)continue
        if(line.start<=start&&line.start+line.duration>start)
          fail('This speaker already has dialogue here. Move to a free frame before generating a draft.')
        if(line.start>start)end=Math.min(end,line.start)
      }
      const room=end-start
      if(room<1)fail('Choose a frame with room for dialogue.')
      const sourceId=cue?.takeId,settings=profile[kind+'Settings']
      const current=async()=>{
        const live=await api('status')
        const line=cue&&p.audio.find(c=>c.id===cue.id)
        if(!dlg.open||!btn.isConnected||p.id!==original||rev!==revision||owner!==shotId||
           actor()?.id!==a.id||live.projectId!==original||live.revision!==revision||
           (cue&&(!line||line.locked||line.takeId!==sourceId||line.src!==cue.src)))
          fail('The target changed. Download the result before reopening casting.')
      }
      freeze(true)
      btn.textContent='Request in progress…'
      await current()
      status('')
      const r=await api('generate',{kind,provider,model,voiceId,consent:true,fps:p.fps,
        ...(provider==='elevenlabs'&&Object.keys(settings).length?{settings}:{}),
        ...(cue?{src:cue.src,trim:cue.trim,speed:cue.speed,duration:cue.duration}:{text})})
      if(!btn.isConnected||!dlg.open)return
      const voiceName=r.voiceName===voiceId&&label?label:r.voiceName
      const candidate=get('candidate')
      const openAI=provider==='openai'
      const match=r.transcript?.trim()===text
      const transcript=match?'Transcript matches the script.':r.transcript?'Check the wording · '+r.transcript:'No transcript. Check the reading by ear.'
      const target=cue?'Replace “'+cue.name+'”':(openAI?'Reading for ':'Draft for ')+a.name
      candidate.innerHTML='<strong>'+esc([target+' · F '+start,voiceName||voiceId,model,
        r.seconds?r.seconds.toFixed(2)+' s':'',r.characterCost!=null?r.characterCost+' credits':''].filter(Boolean).join(' · '))+
        '</strong><audio controls></audio><small id="takeFit"></small>'+
        (openAI?'<div class="readback">'+esc(text)+'</div><small class="'+(match?'matched':'warm')+'">'+esc(transcript)+'</small>':'')+
        row('<a id="voiceCopy">Download full take</a>',b('Discard','discardgen'),openAI?b('Keep as draft','draftgen'):'',
          b(openAI?'Use in final':'Accept result','usegen','primary'))
      const audio=candidate.querySelector('audio')
      audio.src=r.src
      get('voiceCopy').href=r.src
      get('voiceCopy').download='Harbor-take-'+uid()+(r.src.startsWith('data:audio/wav')?'.wav':'.mp3')
      btn.textContent='Review the take below'
      const use=button('usegen'),discard=button('discardgen'),draft=button('draftgen')
      const block=on=>{use.disabled=on;if(draft)draft.disabled=on}
      block(true)
      discard.onclick=()=>{
        audio.pause();candidate.replaceChildren();status('');freeze(false);btn.textContent=cue?'Send and convert':'Send and generate'
      }
      const measurement=await api('analyze',{src:r.src,fps:p.fps})
      if(!use.isConnected)return
      const duration=Math.min(measurement.duration,room)
      const trim=measurement.duration-duration
      get('takeFit').classList.toggle('overrun',trim>0)
      get('takeFit').textContent=trim?
        'The take runs '+trim+' frame'+(trim===1?'':'s')+' over. Trim playback to '+duration+' frames and keep the full source.':
        duration+' frames · ends at F '+(start+duration-1)
      if(trim){
        use.textContent=openAI?'Trim and use in final':'Trim and accept'
        if(draft)draft.textContent='Trim and keep draft'
        for(const el of [use,draft].filter(Boolean)){el.title=el.textContent;el.setAttribute('aria-label',el.textContent)}
      }
      block(false)
      candidate.scrollIntoView({block:'nearest'})
      const place=async approved=>{
        if(use.disabled)return
        block(true);discard.disabled=true
        try{
          const {adoptTake}=await import('./dialogue.js')
          await current()
          const next=structuredClone(p)
          const meta={...measurement,duration,mouth:measurement.mouth.filter(k=>k.frame<duration)}
          const info={provider:r.provider,model:r.model,voiceId:r.voiceId,voiceName,voiceSettings:r.settings,
            origin:cue?'conversion':'synthetic',text,placeholder:!cue&&!approved,
            ...(openAI?{transcript:r.transcript,approvedForFinal:approved}:{})}
          if(cue){
            const line=next.audio.find(c=>c.id===cue.id)
            adoptTake(line,r.src,meta,next.fps,info)
            line.reviewTiming=!!(line.reviewTiming||trim)
          }else{
            next.audio.push({...meta,...info,id:uid(),takeId:uid(),name:text,src:r.src,bus:'dialogue',
              shotId:owner,actorId:a.id,start,gain:1,speed:1,trim:0})
          }
          if(!await command('edit',{project:next,label:cue?'Replace take':approved?'Use OpenAI reading in final':'Add draft speech'}))
            fail('Could not save. The result is still available. Retry acceptance or download it.')
          audio.pause()
          close()
        }catch(e){status(e.message);block(false);discard.disabled=false}
      }
      use.onclick=()=>place(openAI)
      if(draft)draft.onclick=()=>place(false)
    }catch(e){
      status(e.message)
      if(btn.isConnected&&!get('candidate').children.length){
        freeze(false);btn.textContent=op==='convert'?'Send and convert':'Send and generate'
      }
    }
  }
  refresh()
  if(performed && cues.includes(performed)){
    get('sourceCue').selectedIndex=cues.indexOf(performed)+1
    get('sourceCue').onchange()
  }
}
function jobs() {
  if (!$('#jobs')) return
  $('#jobs').innerHTML = status.jobs
    .filter((j) => j.projectId === p.id)
    .map(
      (j) =>
        '<div class="card stack">' +
        row(
          '<b>' + esc(j.preset) + ' · r' + j.revision + '</b>',
          esc(j.state),
          '<progress value="' + j.progress + '"></progress>',
          j.result
            ? b('Show', 'reveal:' + j.id)
            : ['failed', 'cancelled'].includes(j.state)
              ? b('Retry on current revision', 'retry:' + j.id)
              : b('Cancel', 'cancel:' + j.id),
        ) +
        '<p>' +
        esc(j.result?.path || j.message) +
        '</p>' + (j.result?.warnings||[]).map(w=>'<p class="warm">'+esc(w)+'</p>').join('')+
        (j.cleanupPending?'<p class="warm">Temporary media cleanup pending. Reconnect storage.</p>':'')+'</div>',
    )
    .join('')
}
async function deliver() {
  const { issues } = await api('preflight', params())
  const reviewIssues = issues.map((v,i) => {
    const target=p.shots.find(s=>s.id===v.shotId)
    return target ? b(v.message, 'issue:'+i, 'warm') : '<p class="warm">'+esc(v.message)+'</p>'
  }).join('') || '<p>✓ Ready for rendering</p>'
  modal(
    'Export & verification',
    '<h3>Episode check</h3>' + reviewIssues + '<p>' +
      esc(status.outputDir) +
      '</p>' +
      select(
        'Output',
        'scope',
        'Entire episode',
        range ? ['Entire episode', 'Current shot', 'Work range'] : ['Entire episode', 'Current shot'],
      ) +
      row(
        b('Review movie', 'render:review', 'primary'),
        b('Final MP4', 'render:final'),
        b('VEGAS package', 'render:vegas'),
        b('Frame PNG', 'render:frame'),
      ) +
      '<div class="stack" id="jobs"></div>',
  )
  issues.forEach((v,i)=>{
    const btn=$('[data-do="issue:'+i+'"]')
    if(!btn)return
    btn.onclick=()=>{
      const s=p.shots.find(s=>s.id===v.shotId)
      const c=p.audio.find(c=>c.id===v.cueId)
      inspector='Direct'
      navigate(s.id,c?.start||0,c?.actorId||s.actors.find(a=>a.id===(v.actorId||v.cueId))?.id)
      toast(v.message)
    }
  })
  if (issues.some(i=>i.severity==='error')) for(const btn of $$('article [data-do^="render:"]')){
    if(btn.dataset.do==='render:review') continue
    btn.disabled=true
    btn.title='Resolve the highlighted episode checks first'
  }
  jobs()
}
function review() {
  modal(
    'Episode review · r' + rev,
    '<div class="stack">' +
      p.shots
        .map((s, i) =>
          row(
            '<canvas width="128" height="72"></canvas>',
            b(s.name, 'shot:' + i),
            '<span class="grow">' +
              time(offset(s)) +
              ' · ' +
              s.duration +
              ' f · ' +
              p.audio.filter((c) => c.shotId === s.id && c.bus === 'dialogue').length +
              ' lines · ' +
              p.audio.filter((c) => c.shotId === s.id && c.placeholder).length +
              ' drafts</span>',
            b(s.approved ? '✓ Approved' : 'Approve', 'approve:' + i, s.approved ? 'active' : ''),
          ),
        )
        .join('') +
      '</div>' +
      field('Note at ' + time(offset() + frame), 'note', '') +
      b('Add note', 'addnote') +
      (p.notes || [])
        .map((v, i) =>
          row(
            b('F ' + v.frame, 'note:' + i),
            '<span class="grow">' + esc(v.text) + '</span>',
            b(v.done ? 'Reopen' : 'Resolve', 'done:' + i),
          ),
        )
        .join('') +
      '<h3>Dialogue approval</h3>'+
      (pendingCleanup?'<p class="warm">Retired media awaiting cleanup · '+pendingCleanup+'</p>'+b('Retry cleanup','cleanup'):'')+
      (lastLock?'<p>Last lock · r'+lastLock.revision+' · '+lastLock.retired+' retired · '+lastLock.shared+' retained for shared use</p>':'')+
      p.audio.map((c,i)=>c.bus==='dialogue'?row('<span class="grow">'+esc(c.name)+' · '+(c.placeholder?'Draft':c.approvedForFinal?'OpenAI · Final':c.duration+'f')+'</span>',b('Audition','cue:'+i),canApprove(c)?b('Use in final','approvevoice:'+i,'primary'):'',c.takes?.length?b('Review takes…','lockline:'+i):''):'').join('')+
      (p.audio.some(c=>c.bus==='dialogue' && c.takes?.length)?b('Review final dialogue…','lockaudio','warm'):'')+
      b('Check episode & export', 'export', 'primary'),
  )
  $$('article canvas').forEach((e, i) => thumb(e, p.shots[i]))
}
async function history() {
  const { checkpoints } = await api('checkpoints', params())
  modal(
    'Restore a version',
    '<p>Current revision ' +
      rev +
      ' · Saved ' +
      saved +
      '</p>' +
      checkpoints.map((c, i) => b(c.name, 'version:' + i)).join('') +
      '<div class="stack" id="preview"></div>',
  )
  checkpoints.forEach((c, i) => {
    $('[data-do="version:' + i + '"]').onclick = async () => {
      const { project } = await api('preview', { ...params(), checkpointId: c.id })
      $('#preview').innerHTML =
        '<canvas width="384" height="216"></canvas><p>' +
        esc(project.name) +
        ' · ' +
        project.shots.length +
        ' shots</p>' +
        b('Restore as new revision', 'restore', 'primary')
      draw(
        $('#preview canvas').getContext('2d'),
        { ...project, width: 384, height: 216 },
        0,
        await prepare(project, image),
      )
      $('[data-do="restore"]').onclick = () => {
        close()
        command('restore', { checkpointId: c.id })
      }
    }
  })
}
function trimShot() {
  const s = shot(),
    duration = n('duration'),
    delta = duration - s.duration,
    fixed = val('mode') === 'Fixed cut',
    name = val('shotname'),
    background = val('bg')
  if (!Number.isInteger(duration) || duration < 1) fail('Use a positive whole frame count.')
  const next = copy(p),
    index = next.shots.findIndex((x) => x.id === s.id),
    t = next.shots[index]
  t.name = name
  t.duration = duration
  if (background !== 'artwork' && background !== s.background) {
    t.background = background
    delete t.setRef
  }
  const apply = () => {
    close()
    return command('edit', { project: next, label: 'Edit shot' })
  }
  if (!delta) return apply()
  const end = offset() + s.duration,
    after = next.shots[index + 1]
  if (fixed) {
    if (delta > 0) {
      if (!after?.gap || after.duration < delta)
        fail('Fixed cut would overlap the following shot. Shorten the extension or use Ripple.')
      if (after.duration === delta) next.shots.splice(index + 1, 1)
      else after.duration -= delta
    } else next.shots.splice(index + 1, 0, { ...newShot('Gap', -delta), gap: true, background: '#000000' })
  }
  const local = next.audio.filter((c) => c.shotId === s.id && c.start + c.duration > duration)
  const actors = t.actors.filter(
    (a) =>
      [...(a.keys || []), ...(a.attach || [])].some((k) => k.frame >= duration) ||
      [...(a.cels || []), ...(a.clips || [])].some((k) => k.end > duration),
  )
  if (actors.some((a) => a.locked) || local.some((c) => c.locked))
    fail('Locked items cross this edit. Unlock them first.')
  const globals = p.audio.filter((c) => !c.shotId && c.start + c.duration > total() + (fixed ? 0 : delta))
  const beyond = t.camera?.keys?.filter((k) => k.frame >= duration) || []
  if (beyond.length && t.cameraLocked) fail('Unlock the camera to trim its keys.')
  modal(
    'Review cut',
    '<p>' +
      esc(name) +
      ' · ' +
      s.duration +
      ' → ' +
      duration +
      ' frames</p><p>' +
      (fixed
        ? 'Later shots retain their positions. Unfilled time becomes a black gap.'
        : 'Later shots and local sound shift ' + delta + ' frames from ' + time(end) + '.') +
      '</p><p>Global cues keep their original start. ' +
      globals.length +
      ' would extend past the episode.</p><p>Trim ' +
      actors.length +
      ' actor tracks, ' +
      beyond.length +
      ' camera keys and ' +
      local.length +
      ' local audio events. Items entirely outside the new cut will be removed. Undo restores the edit.</p>' +
      row(b('Cancel', 'close'), b('Apply cut', 'trimconfirm', 'primary')),
  )
  $('[data-do="trimconfirm"]').onclick = () => {
    for (const a of actors) {
      for (const k of ['keys', 'attach']) a[k] = (a[k] || []).filter((v) => v.frame < duration)
      for (const k of ['clips', 'cels'])
        a[k] = (a[k] || [])
          .filter((v) => v.start < duration)
          .map((v) => ({ ...v, end: Math.min(duration, v.end) }))
    }
    if (t.camera?.keys) t.camera.keys = t.camera.keys.filter((k) => k.frame < duration)
    for (const c of local) {
      c.duration = duration - c.start
      c.mouth = c.mouth?.filter((k) => k.frame < c.duration)
    }
    next.audio = next.audio.filter((c) => c.duration > 0)
    apply()
  }
}
function timing() {
  const s = shot(),
    a = actor(),
    keys = a?.keys || []
  modal(
    'Timing & playback',
    row(
      num('Episode in', 'inF', range?.start || 0),
      num('Out exclusive', 'outF', range?.end || total()),
      num('Snap frames', 'snap', snapTo),
    ) +
      row(
        b('Use range', 'setrange', 'primary'),
        b('This shot', 'shotrange'),
        b('Whole film', 'allrange'),
        b('Compare saved', 'compare'),
      ) +
      '<div id="ab"></div>' +
      row(field('Marker at ' + time(offset() + frame), 'marker', ''), b('Add marker', 'addmarker')) +
      (s.markers || []).map((v, i) => b(v.text + ' · ' + v.frame, 'marker:' + i)).join('') +
      (a
        ? '<h3>' +
          esc(a.name) +
          ' · shot keys</h3><p>Choose keys to shift, copy or set the interpolation to the next key.</p><div class="row">' +
          keys
            .map(
              (k, j) =>
                '<span title="' +
                esc(Object.keys(k).join(' ')) +
                '"><input type="checkbox" name="selectkey" value="' +
                j +
                '" ' +
                (k.frame === frame ? 'checked' : '') +
                '> ' +
                k.frame +
                '</span>',
            )
            .join('') +
          '</div>' +
          row(
            num('Offset', 'shift', 0),
            select('Easing', 'ease', 'Keep', ['Keep', 'linear', 'hold', 'smooth', 'ease-in', 'ease-out']),
          ) +
          row(b('Move / apply', 'shiftkeys'), b('Copy', 'copykeys'), b('Delete', 'delkeys', 'warm'))
        : ''),
  )
  $('[data-do="setrange"]').onclick = () => {
    if (
      !(
        n('inF') >= 0 &&
        n('outF') > n('inF') &&
        n('outF') <= total() &&
        Number.isInteger(n('inF')) &&
        Number.isInteger(n('outF'))
      )
    )
      fail('Use an episode range in whole frames.')
    range = { start: n('inF'), end: n('outF') }
    snapTo = Math.max(1, Math.round(n('snap')))
    close()
    jump(range.start)
    render()
  }
  $('[data-do="shotrange"]').onclick = () => {
    range = { start: offset(), end: offset() + s.duration }
    close()
    jump(range.start)
    render()
  }
  $('[data-do="allrange"]').onclick = () => {
    range = null
    snapTo = 1
    close()
    render()
  }
  $('[data-do="compare"]').onclick = async () => {
    const { project } = await api('preview', { ...params(), checkpointId: 'saved' })
    $('#ab').innerHTML =
      '<div class="two"><div>Saved<canvas width="320" height="180"></canvas></div><div>Working<canvas width="320" height="180"></canvas></div></div>'
    draw(
      $('#ab canvas').getContext('2d'),
      { ...project, width: 320, height: 180 },
      offset() + frame,
      await prepare(project, image),
    )
    thumb($$('#ab canvas')[1], s, frame)
  }
  $('[data-do="addmarker"]').onclick = () => {
    s.markers ??= []
    s.markers.push({ id: uid(), frame, text: val('marker') || 'Marker' })
    close()
    commit('Add marker')
  }
  for (const [i, m] of (s.markers || []).entries())
    $('[data-do="marker:' + i + '"]').onclick = () => navigate(s.id, m.frame, actorId)
  if (!a) return
  for (const op of ['shiftkeys', 'copykeys', 'delkeys'])
    $('[data-do="' + op + '"]').onclick = () => {
      mutable(a)
      const selected = $$('[name=selectkey]:checked').map((el) => keys[+el.value])
      if (!selected.length || selected.some((v) => v.locked)) fail('Select unlocked keys.')
      const rest = keys.filter((k) => op === 'copykeys' || !selected.includes(k))
      if (op !== 'delkeys')
        for (const k of selected) {
          const to = k.frame + n('shift')
          if (!Number.isInteger(to) || to < 0 || to >= s.duration || rest.some((v) => v.frame === to))
            fail('Key collision or frame outside this shot.')
          rest.push({ ...k, frame: to, curve: val('ease') === 'Keep' ? k.curve : val('ease'), manual: true })
        }
      a.keys = rest.sort((x, y) => x.frame - y.frame)
      close()
      commit('Edit keys')
    }
}
function navigate(id, f, who) {
  close()
  stop()
  const s = p.shots.find((s) => s.id === id)
  if (!s) fail('This shot is no longer in the episode.')
  choose(s, f, who)
  render()
}

async function act(raw) {
  const [cmd, arg, sub] = raw.split(':'),
    i = Number(arg),
    s = p && shot(),
    a = p && actor(),
    idx = p?.shots.indexOf(s)
  if (busy) return
  if (playing && cmd !== 'play') stop()
  switch (cmd) {
    case 'brief':
    case 'adjustentry':
    case 'directorrun':
    case 'titletrack': {
      const { brief } = await import('./director/brief.js')
      return brief({ api, modal, toast, close, command, esc, uid, image, navigate, draw, prepare, mix, cache,
        p: editing ? p : null, rev, reveal:revealItemInDir, frame:editing ? offset()+frame : 0,
        role: cmd==='adjustentry'?a?.role:undefined, runId:cmd==='directorrun'?arg:undefined,
        titleIndex:cmd==='titletrack'?(i||0):undefined })
    }
    case 'close':
      return close()
    case 'home':
      return home()
    case 'new':
      return modal(
        'New project',
        field('Episode title', 'title', 'Untitled episode') +
          row(num('Width', 'width', 1920), num('Height', 'height', 1080), num('FPS', 'fps', 24)) +
          num('First shot · seconds', 'seconds', 4) +
          row(b('Create', 'create', 'primary'), b('Guide my project', 'guided')),
      )
    case 'lesson':
    case 'create':
    case 'guided': {
      const fps = n('fps') || 24
      const project = {
        id: uid(),
        name: val('title') || 'My first episode',
        width: n('width') || 1920,
        height: n('height') || 1080,
        fps,
        shots: [newShot('Shot 01', Math.round((n('seconds') || 4) * fps))],
        audio: [],
        mix: {},
        notes: [],
      }
      if ((await command('create', { project }, true)) && cmd !== 'create') {
        guide = true
        inspector = 'Learn'
        render()
      }
      return
    }
    case 'pilot': {
      toast('Preparing the offline practice film…')
      const { project } = await api('pilot')
      await command('create', { project }, true)
      toast('Practice copy created')
      return
    }
    case 'open':
    case 'recover':
      if ((await command('open', { projectId: recent[i].id }, true)) && cmd === 'recover') return history()
      return
    case 'file':
      return modal(
        p.name,
        row(b('Projects', 'home'), b('New', 'new'), b('Save', 'save', 'primary')) +
          field('Project name', 'projectname', p.name) +
          b('Rename', 'rename') +
          field('Checkpoint name', 'checkpoint', 'Before edits') +
          row(b('Create checkpoint', 'checkpoint'), b('Version history', 'history')) +
          row(b('Export working ZIP', 'zip'), b('Import ZIP', 'unzip'), b('About & MCP', 'about')) +
          row(b('Save as show template', 'maketemplate'), b('Browse templates', 'catalog')),
      )
    case 'rename':
      p.name = val('projectname')
      close()
      return commit('Rename')
    case 'save':
    case 'undo':
    case 'redo':
      close()
      $('#toast').hidden=true
      if ((await command(cmd)) && cmd === 'save') toast('Saved revision ' + rev)
      return
    case 'checkpoint': {
      const name = val('checkpoint')
      close()
      if (await command('checkpoint', { name })) toast('Checkpoint saved')
      return
    }
    case 'history':
      return history()
    case 'zip': {
      const r = await api('zip', { ...params(), working: true })
      modal('Archive created', '<p>' + esc(r.path) + '</p>' + b('Show in Explorer', 'showzip'))
      $('[data-do="showzip"]').onclick = () => revealItemInDir(r.path)
      return
    }
    case 'unzip': {
      const path = await open({ filters: [{ name: 'Studio archive', extensions: ['zip'] }] })
      if (path) await command('unzip', { path, asNew: true }, true)
      return
    }
    case 'about':
      return modal(
        'Harbor Studio '+status.version,
        '<p>Studio host ' +
          esc(status.version) +
          ' · Session ' +
          esc(status.sessionId) +
          '</p><p>Project ' +
          esc(p.id) +
          ' · Working revision ' +
          rev +
          '</p><p>Use the installed runtime’s node.exe with mcp.mjs as its argument. Read studio_status before writing.</p><p>Built on OpenBone © UXCentury and contributors, MIT. See runtime for license texts.</p>',
      )
    case 'course':
      return modal(
        'Learn Harbor Studio',
        field('Find a lesson', 'searchlesson', '') +
          b('Start on an empty project', 'lesson', 'primary') +
          b('Create practice copy', 'pilot') +
          lessons
            .map(
              ([t, d], j) =>
                '<div data-lesson="' +
                j +
                '">' +
                (editing ? b(j + 1 + '. ' + t, 'lessonat:' + j) : '<p>' + esc(t) + ' · ' + esc(d) + '</p>') +
                '</div>',
            )
            .join(''),
      )
    case 'lessonat':
      learn = i
      guide = true
      close()
      inspector = 'Learn'
      return render()
    case 'advance':
    case 'back':
      learn = (learn + (cmd === 'advance' ? 1 : lessons.length - 1)) % lessons.length
      inspector = 'Learn'
      return render()
    case 'pauseguide':
      guide = false
      inspector = 'Direct'
      return render()
    case 'learn':
      guide = true
      inspector = 'Learn'
      return render()
    case 'sidebar':
      sidebar = !sidebar
      return render()
    case 'dock':
      sidebar = true
      dock = arg
      if (arg === 'Library')
        try {
          await loadAssets()
        } catch (e) {
          assets = []
          toast(e.message)
        }
      return render()
    case 'panel':
      inspector = arg
      return render()
    case 'shot':
      return navigate(p.shots[i].id, 0)
    case 'continue': {
      const id=uid()
      if(await command('change',{command:'continue',shotId,frame,id,duration:s.duration,name:s.name+' · Next'})) navigate(id,0)
      return
    }
    case 'add':
    case 'duplicate': {
      const next = cmd === 'add' ? newShot('Shot ' + String(p.shots.length + 1).padStart(2, '0')) : copy(s)
      if (cmd === 'duplicate') {
        next.name += ' · Copy'
        rebuildIds([next])
        const ids = new Map(s.actors.map((v,j)=>[v.id,next.actors[j].id]))
        for (const c of p.audio.filter(c=>c.shotId===s.id)) {
          const identity = {id:uid(),actorId:ids.get(c.actorId),shotId:next.id}
          const fresh = {...copy(c), ...identity}
          for(const take of fresh.takes||[]) Object.assign(take,identity)
          p.audio.push(fresh)
        }
      }
      p.shots.splice(idx + 1, 0, next)
      choose(next)
      return commit('Add shot')
    }
    case 'earlier':
    case 'later': {
      const to = idx + (cmd === 'earlier' ? -1 : 1)
      if (to >= 0 && to < p.shots.length) {
        p.shots.splice(idx, 1)
        p.shots.splice(to, 0, s)
        await commit('Reorder shots')
      }
      return
    }
    case 'deleteshot':
      if (p.shots.length === 1) fail('Keep at least one shot.')
      if (!confirm('Remove shot and its local audio?')) return
      p.shots.splice(idx, 1)
      p.audio = p.audio.filter((c) => c.shotId !== s.id)
      choose(p.shots[Math.max(0, idx - 1)])
      return commit('Remove shot')
    case 'setshot':
      return trimShot()
    case 'background': {
      const src = await data(await file('image/png,image/jpeg,image/webp'))
      await image(src)
      s.background = src
      return commit('Set background')
    }
    case 'camera':
      inspector = 'Camera'
      return render()
    case 'lockcam':
      s.cameraLocked = !s.cameraLocked
      return commit('Camera lock')
    case 'preset': {
      if (s.cameraLocked) fail('Unlock the camera first.')
      const k = a ? actorPose(s, a, frame, p.fps) : null
      keyAt((s.camera ??= {}), frame, {
        zoom: i,
        x: i === 1 || !k ? 0 : k.x - 960,
        y: i === 1 || !k ? 0 : k.y - 540 - (i === 2 ? 440 : 340) * k.scale,
      })
      return commit('Frame camera')
    }
    case 'guides':
      guides = !guides
      return render()
    case 'parallax':
      s.parallax = !s.parallax
      return commit('Toggle parallax')
    case 'setcam':
      if (s.cameraLocked) fail('Unlock the camera first.')
      keyAt((s.camera ??= { x: 0, y: 0, zoom: 1 }), frame, {
        x: n('pan'),
        y: n('tilt'),
        zoom: Math.max(0.1, n('zoom')),
      })
      return commit('Key camera')
    case 'actor':
      actorId = s.actors[i].id
      inspector = 'Direct'
      return render()
    case 'import':
    case 'views':
      return intake(cmd === 'views')
    case 'rig':
      sessionStorage.rigTarget = JSON.stringify({ projectId: p.id, shotId, actorId, frame, revision: rev })
      location.href = '/?rig=1'
      return
    case 'catalog':
      try {
        await loadAssets()
      } catch (e) {
        assets = []
        toast(e.message)
      }
      return catalog()
    case 'scratch':
      await api('scratch', { path: val('scratchRoot').trim() })
      status = await api('status')
      return catalog()
    case 'mount':
    case 'switchlibrary':
    case 'initialize':
      await api('mount', {
        path: val('rootPath'),
        libraryId: cmd === 'mount' ? status.libraryId : undefined,
        create: cmd === 'initialize',
      })
      status = await api('status')
      await loadAssets()
      return catalog()
    case 'used': {
      const x = assets[i].usedIn[Number(sub)]
      if ((await command('open', { projectId: x.id }, true)) && x.locations[0]?.shotId)
        navigate(x.locations[0].shotId, 0)
      return
    }
    case 'maketemplate': {
      return modal('Save as show template',
        '<p>Reuse just the cast and settings, or keep the performance with its music and effects. Dialogue takes stay private.</p>'+
        row(b('Setup','templatekind:setup'),b('Animated sequence','templatekind:sequence','primary')))
    }
    case 'templatekind':
      return publish('template',{name:p.name+(arg==='setup'?' setup':' sequence'),template:templateFor(p,arg)})
    case 'template': {
      const v = assets[i],
        project = instantiateTemplate(v.template)
      project.id = uid()
      project.name = v.name + ' · New episode'
      project.templateRef = { assetId: v.id, revision: v.revision, libraryId: v.libraryId }
      return command('create', { project }, true)
    }
    case 'asset':
    case 'lib':
      close()
      return putAsset(cmd === 'asset' ? items()[i] : assets[i])
    case 'adopt': {
      const item = assets[i]
      mutable(a)
      if (item.id !== a.assetId) fail('Select a revision of this character.')
      return reviewArtwork(a, item)
    }
    case 'publish':
      return publish('character', { actor: mutable(a) })
    case 'publishset':
      return publish('set', {
        name: s.name,
        background: s.background,
        camera: copy(s.camera),
        actors: s.actors.filter((a) => a.kind === 'prop').map((a) => ({ ...a, attach: [] })),
      })
    case 'key': {
      mutable(a)
      // Placement edits must leave unedited action channels free to animate.
      // With no changed fields the explicit key still captures the full pose.
      const fields = ['x','y','scale','rotation','arm','head','leg'].filter(id=>$('#'+id))
      const changed = fields.filter(id=>n(id)!==Number($('#'+id).defaultValue))
      const patch = Object.fromEntries((changed.length ? changed : fields).map(id=>[id,n(id)]))
      if ('scale' in patch) patch.scale = Math.max(0.01,patch.scale)
      if ('rotation' in patch) patch.rotation -= actorPose(s,a,frame,p.fps).tilt||0
      return setPose(patch)
    }
    case 'unkey':
      if (a?.keys?.some((k) => k.frame === frame && k.locked)) fail('This key is locked.')
      mutable(a).keys = a.keys?.filter((k) => k.frame !== frame) || []
      return commit('Remove key')
    case 'flip':
      mutable(a)
      return setPose({ flip: !pose(a, frame).flip })
    case 'lockactor':
      a.locked = !a.locked
      return commit('Toggle lock')
    case 'remove':
      mutable(a)
      if (a.keys?.some((k) => k.locked)) fail('An actor key is locked.')
      if (
        p.audio.some((c) => c.actorId === a.id) ||
        s.actors.some((v) => v.attach?.some((t) => t.parentId === a.id))
      )
        fail('Remove linked sound or attachments first.')
      s.actors.splice(s.actors.indexOf(a), 1)
      actorId = s.actors[0]?.id
      return commit('Remove actor')
    case 'up':
    case 'down': {
      mutable(a)
      const index = s.actors.indexOf(a)
      s.actors.splice(index, 1)
      s.actors.splice(Math.max(0, index + (cmd === 'up' ? 1 : -1)), 0, a)
      return commit('Layer order')
    }
    case 'attach':
      mutable(a)
      return modal(
        'Attach at this frame',
        b('Release at current position', 'parent:none') +
          s.actors.map((v, j) => (v !== a ? b('Follow ' + v.name + ' · hand', 'parent:' + j) : '')).join(''),
      )
    case 'parent': {
      const old = actorPose(s, a, frame, p.fps),
        parent = s.actors[i]
      const before = a.attach || []
      a.attach = [
        ...before.filter((t) => t.frame !== frame),
        { frame, parentId: parent?.id || null, x: parent ? 0 : old.x, y: parent ? 0 : old.y },
      ]
      try {
        actorPose(s, a, frame, p.fps)
      } catch (e) {
        a.attach = before
        throw e
      }
      close()
      return commit('Attach or release')
    }
    case 'poses': {
      const k = pose(mutable(a), frame, p.fps)
      return publish('pose', {
        name: a.name + ' pose',
        pose: { arm: k.arm, leg: k.leg, head: k.head, expression: k.expression, view: k.view },
      })
    }
    case 'capture': {
      mutable(a)
      if (!a.keys?.length) fail('Add pose keys first.')
      const name = prompt('Action name')
      if (!name) return
      const action = { name, kind: a.kind, id: uid(), duration: s.duration, keys: copy(a.keys) }
      p.actions ??= []
      p.actions.push(action)
      await commit('Capture action')
      return publish('action', { name, action })
    }
    case 'cutout':
      mutable(a)
      return (await import('./actions.js')).cutout(context())
    case 'faceparts':
      mutable(a)
      await (await import('./drawings.js')).drawings(context())
      dlg.querySelector('[data-dc-action="views"]')?.click()
      return
    case 'action':
      return actionDialog()
    case 'clip':
      actorId = s.actors[i].id
      return actionDialog(actor().clips[Number(sub)])
    case 'cel':
      actorId = s.actors[i].id
      frame = Number(sub)
      render()
    case 'draw':
      mutable(actor())
      return (await import('./drawings.js')).drawings(context())
    case 'play':
      return play()
    case 'timingtools':
      return timing()
    case 'loop':
      loop = !loop
      return render()
    case 'first':
    case 'prev':
    case 'next':
      jump(cmd === 'first' ? 0 : offset() + frame + (cmd === 'next' ? 1 : -1))
      return render()
    case 'timefit':
      timeScope=arg
      zoomLevel=1
      return render()
    case 'zoom':
      zoomLevel=arg==='reset'?1:Math.max(1, Math.min(64,zoomLevel*(arg==='in'?2:.5)))
      render()
      $('.tracks').scrollLeft = ($('#playhead').getBoundingClientRect().left - $('.ruler .rail').getBoundingClientRect().left) - $('.tracks').clientWidth*.42
      return
    case 'seek':
      frame=Number(sub)
      if(arg==='camera')inspector='Camera'
      else {actorId=s.actors[i].id;inspector='Direct'}
      return render()
    case 'foldaudio':
      compactAudio=!compactAudio
      return render()
    case 'expand':
      customHeight=0
      expanded = !expanded
      return render()
    case 'audio':
      return audioDialog()
    case 'replaceaudio':
      return audioDialog(p.audio[i])
    case 'cue':
    case 'record': {
      const cue =
        cmd === 'cue'
          ? p.audio[i]
          : p.audio.find(
              (c) =>
                c.shotId === shotId &&
                c.actorId === actorId &&
                c.bus === 'dialogue' &&
                c.start <= frame &&
                frame < c.start + c.duration,
            )
      if (cue && cue.bus !== 'dialogue') return editEvent(cue)
      if (cue?.shotId && cmd==='cue' && (cue.shotId!==shotId || cue.actorId!==actorId || frame<cue.start || frame>=cue.start+cue.duration)) navigate(cue.shotId, cue.start, cue.actorId)
      return (await import('./dialogue.js')).record(context(cue))
    }
    case 'mix':
      return mix()
    case 'event':
      return editEvent(p.audio[i])
    case 'removecue':
      p.audio.splice(i, 1)
      close()
      return commit('Remove sound')
    case 'ai':
      return (await import('./artwork.js')).artwork(context())
    case 'approvevoice':
      return approveReading(p.audio[i])
    case 'voices':
      return provider()
    case 'cleanup':
      pendingCleanup=(await api('cleanup')).pendingCleanup
      return review()
    case 'lockaudio':
    case 'lockline': {
      const next = copy(p),
        targets = cmd === 'lockline' ? [next.audio[i]] : next.audio.filter(c=>c.bus==='dialogue')
      if (!targets.length || targets.some((c) => c.placeholder || !c.src))
        fail('Choose Use in final for OpenAI readings or replace outstanding drafts first.')
      let count = 0
      for (const c of targets) delete c.takes
      const keep = new Set(next.audio.flatMap(c=>[c.src,...(c.takes||[]).map(t=>t.src)]))
      const rows = targets.map(c=>{
        const cue=p.audio.find(v=>v.id===c.id), takes=cue.takes||[]
        count+=takes.length
        const shot=p.shots.find(s=>s.id===c.shotId)
        const who=shot?.actors.find(a=>a.id===c.actorId)
        return '<div class="card stack"><strong>'+esc(shot?.name)+' · '+esc(who?.name)+' · '+esc(c.name)+'</strong>'+
          '<p>Keep · '+esc(c.takeId||c.origin||'Current recording')+' · '+c.duration+' frames</p>'+
          takes.map((t,j)=>'<p class="warm">Remove alternate '+(j+1)+' · '+esc(t.takeId||t.origin||t.name)+' · '+(keep.has(t.src)?'Shared file stays in use':'Retire if unused')+'</p>').join('')+'</div>'
      }).join('')
      modal('Approve final dialogue', rows+
        '<p>Remove '+count+' alternate takes permanently. Any source still used elsewhere is retained. Older versions use the approved sound. Music, effects, original files and previous exports stay intact. Current exports will be cancelled.</p>'+
        row(b('Cancel','close'),b('Lock final takes','confirmLock','warm')))
      $('[data-do="confirmLock"]').onclick = async () => {
        close()
        if (await command('lock', { project: next, dialogueOnly:true, cueId: cmd === 'lockline' ? targets[0].id : undefined })) {
          review()
          toast(pendingCleanup?'Dialogue approved. Cleanup pending.':'Final dialogue saved')
        }
      }
      return
    }
    case 'sheet':
      return (await import('./sheet.js')).sheet({ ...context(), params, command, navigate })
    case 'review':
      return review()
    case 'approve':
      p.shots[i].approved = !p.shots[i].approved
      await commit('Director review')
      return review()
    case 'addnote':
      if (!val('note')) return
      p.notes ??= []
      p.notes.push({ id: uid(), text: val('note'), frame, shotId, actorId })
      await commit('Review note')
      return review()
    case 'note': {
      const v = p.notes[i]
      return navigate(v.shotId, v.frame, v.actorId)
    }
    case 'done':
      p.notes[i].done = !p.notes[i].done
      await commit('Resolve note')
      return review()
    case 'export':
      return deliver()
    case 'render':
    case 'retry': {
      const j = cmd === 'retry' ? status.jobs.find((j) => j.id === arg) : null
      const scope = j
        ? { preset: j.preset, shotId: j.shotId, frame: j.frame, start: j.start, end: j.end }
        : {
            preset: arg,
            shotId: arg === 'frame' || val('scope') === 'Current shot' ? shotId : undefined,
            frame: arg === 'frame' ? frame : undefined,
            ...(arg !== 'frame' && val('scope') === 'Work range' ? range : {}),
          }
      await api('render', { ...params(), ...scope })
      status = await api('status')
      return jobs()
    }
    case 'cancel':
      return api('cancel', { jobId: arg })
    case 'reveal':
      return revealItemInDir(status.jobs.find((j) => j.id === arg).result.path)
  }
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-trim]') || drag?.edge) return
  const el = e.target.closest('[data-do]')
  if (el && !el.onclick) void act(el.dataset.do)
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'searchlesson')
    for (const el of $$('[data-lesson]'))
      el.hidden = !lessons[+el.dataset.lesson]
        .slice(0, 2)
        .join(' ')
        .toLowerCase()
        .includes(e.target.value.toLowerCase())
})
document.addEventListener('change', (e) => {
  const k = e.target.id
  if (!dlg.open && ['expression', 'view'].includes(k)) setPose({ [k]: val(k) })
})
document.addEventListener('keydown', (e) => {
  if (dlg.open || !editing || e.target.closest('input,select,textarea,[contenteditable]')) return
  if (drag?.edge) {
    e.preventDefault()
    if (e.key==='Escape') finishTrim(false)
    return
  }
  const clip=e.target.closest('.clip[aria-keyshortcuts]')
  if (clip && ['ArrowLeft','ArrowRight'].includes(e.key) && (e.ctrlKey || e.shiftKey)) {
    e.preventDefault()
    if (!busy && !e.repeat) {
      stop()
      const d=trimTarget(clip,e.ctrlKey?'end':'start')
      const patch=placement({...d,delta:(e.key==='ArrowRight'?1:-1)*snapTo})
      if (patch) void applyTrim(d,patch)
      else toast('Edge already at its limit.')
    }
    return
  }
  if (e.key===' ' && e.target.closest('button:focus-visible')) return
  if (e.target.id==='split' && ['ArrowUp','ArrowDown'].includes(e.key)) {
    e.preventDefault()
    resizeTimeline($('.timeline').offsetHeight+(e.key==='ArrowUp'?16:-16))
    return
  }
  const cmd = e.ctrlKey
    ? { s: 'save', z: e.shiftKey ? 'redo' : 'undo', y: 'redo' }[e.key.toLowerCase()]
    : { ' ': 'play', ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first' }[e.key]
  if (cmd) {
    e.preventDefault()
    if (!e.repeat || cmd === 'next' || cmd === 'prev') act(cmd)
  }
})
document.addEventListener('paste', async (e) => {
  if (!editing || dlg.open || e.target.closest('input,textarea,[contenteditable]')) return
  const path = e.clipboardData.getData('text').trim().replace(/^"|"$/g, '')
  if (/^[A-Za-z]:\\[^\r\n]+\.(wav|mp3|ogg|m4a|aac|flac|webm)$/i.test(path)) {
    e.preventDefault()
    const f = await api('audioFile', { path })
    await audioAdd(f.src, f.name)
  }
})
function trimTarget(button,edge) {
  const [kind,i,j]=button.dataset.do.split(':')
  const actor=kind==='clip'?shot().actors[i]:null
  const item=actor?actor.clips[j]:p.audio[i]
  const owner=actor?shot():p.shots.find(s=>s.id===item.shotId)
  return {button,edge,actor,item,shot:owner,total:total(),fps:p.fps,project:p,revision:rev,
    origin:(owner?offset(owner):0)-timelineOrigin(),span:timelineFrames()}
}
async function applyTrim(d,patch) {
  const scroller=$('.tracks')
  const x=scroller.scrollLeft,y=scroller.scrollTop
  if(!d.actor){
    busy=true
    try{
      const meta=await api('analyze',{src:d.item.src,fps:d.fps,trim:patch.trim,speed:d.item.speed||1})
      patch=audioPatch(d.item,patch,meta)
    }finally{busy=false}
  }
  if (p!==d.project || rev!==d.revision || !d.button.isConnected) return toast('The edit changed. Please trim again.')
  if(!d.actor&&d.item.link) patch.link={...d.item.link,offset:(d.item.link.offset||0)+patch.start-d.item.start}
  Object.assign(d.item,patch)
  if(await commit(d.actor?'Trim action':'Trim sound')){
    const replacement=$('.clip[data-do="'+d.button.dataset.do+'"]')
    $('.tracks').scrollLeft=x
    $('.tracks').scrollTop=y
    replacement?.focus({preventScroll:true})
    const status=$('.project'), previous=status.innerHTML
    status.textContent=d.item.name+' · '+(patch.duration??patch.end-patch.start)+'f'+
      (d.item.bus==='dialogue'?' · Check timing in Record':'')
    setTimeout(()=>{if(status.isConnected)status.innerHTML=previous},2500)
  }
}
function updateTrim(d) {
  if (!d.button.isConnected) return finishTrim(false)
  const r=d.rail.getBoundingClientRect()
  const raw=(d.x-r.left-d.anchor)*d.span/r.width
  const delta=Math.round(raw/snapTo)*snapTo
  const tip=d.tip
  d.patch=null
  let message
  try {
    d.patch=placement({...d,delta})
  } catch(error) {
    message=error.message
  }
  const item=d.patch??d.item, end=item.end??item.start+item.duration
  d.button.style.left=100*(d.origin+item.start)/d.span+'%'
  d.button.style.width=100*(end-item.start)/d.span+'%'
  tip.classList.toggle('invalid',!!message)
  tip.textContent=message||(delta&&!d.patch?'Edge already at its limit.':
    (d.shot?'Shot ':'Episode ')+item.start+' – '+(end-1)+'  ·  '+(end-item.start)+'f  ·  Esc cancels')
  tip.style.left=Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,d.x-tip.offsetWidth/2))+'px'
  tip.style.top=(r.top-tip.offsetHeight-5)+'px'
}
function scrollTrim(){
  const d=drag
  if(!d?.edge)return
  const view=d.scroller.getBoundingClientRect()
  const left=view.left+$('.ruler > small').offsetWidth
  const speed=Math.min(0,d.x-left)+Math.max(0,d.x-view.right)
  const before=d.scroller.scrollLeft
  if(speed)d.scroller.scrollLeft+=Math.sign(speed)*Math.min(28,Math.abs(speed))
  if(before!==d.scroller.scrollLeft)updateTrim(d)
  d.raf=requestAnimationFrame(scrollTrim)
}
function finishTrim(save) {
  const d=drag
  if(!d?.edge)return
  drag=null
  cancelAnimationFrame(d.raf)
  d.tip.remove()
  d.button.classList.remove('trimming')
  d.button.style.cssText=d.style
  if (save&&d.patch)void applyTrim(d,d.patch)
  else if(save&&d.tip.classList.contains('invalid'))toast(d.tip.textContent)
}
function world(e) {
  const r = $('#stage').getBoundingClientRect(),
    c = camera(shot(), frame)
  return {
    x: 960 + c.x + (((e.clientX - r.left) / r.width) * 1920 - 960) / c.zoom,
    y: 540 + c.y + (((e.clientY - r.top) / r.height) * 1080 - 540) / c.zoom,
  }
}
document.addEventListener('pointerdown', (e) => {
  if (busy || dlg.open || !editing || e.button !== 0 || drag || !e.isPrimary) return
  if (e.target.dataset.trim) {
    e.preventDefault()
    stop()
    $('#toast').hidden=true
    const button=e.target.closest('button'), rail=button.closest('.rail')
    const tip=document.createElement('output')
    tip.className='trim-tip'
    document.body.append(tip)
    e.target.setPointerCapture(e.pointerId)
    button.classList.add('trimming')
    drag={...trimTarget(button,e.target.dataset.trim),rail,tip,id:e.pointerId,
      style:button.style.cssText,x:e.clientX,anchor:e.clientX-rail.getBoundingClientRect().left,scroller:$('.tracks')}
    updateTrim(drag)
    scrollTrim()
    return
  }
  if (e.target.id==='split') {
    timelineDrag=true
    e.preventDefault()
    return
  }
  if (e.target.matches('.rail,.ruler .rail *,.clip.base,.clip.base *')) {
    stop()
    drag = { rail: e.target.closest('.rail').getBoundingClientRect(), origin:timelineOrigin(),duration:timelineFrames(), range:e.shiftKey }
    scrub(e)
    return
  }
  if (e.target.id !== 'stage') return
  stop()
  const w = world(e)
  for (const {a,k} of stageOrder(shot())) {
    if (
      !k.hidden && k.opacity !== 0 && !a.decorative &&
      Math.abs(w.x - k.x) < 260 * k.scale &&
      w.y > k.y - (a.kind==='capybara'?345:(a.height || 650)) * k.scale &&
      w.y < k.y + 20
    ) {
      actorId = a.id
      inspector = 'Direct'
      if (!a.locked && !a.keys?.some(v=>v.locked && v.frame===frame)) drag = { a, x: k.x - w.x, y: k.y - w.y }
      render()
      return
    }
  }
})
function scrub(e) {
  const f=drag.origin+Math.min(drag.duration-1,Math.max(0,Math.round((((e.clientX - drag.rail.left) / drag.rail.width) * drag.duration) / snapTo) * snapTo))
  if (drag.range) {
    drag.from??=f
    range={start:Math.min(f,drag.from),end:Math.max(f,drag.from)+1}
    const band=$('.range')
    if(band) {
      band.style.left=(100*(range.start-drag.origin)/drag.duration)+'%'
      band.style.width=(100*(range.end-range.start)/drag.duration)+'%'
    } else render()
  }
  jump(f)
}
function describeHeight(){
  const split=$('#split')
  if(!split)return
  split.setAttribute('aria-valuemin','130')
  split.setAttribute('aria-valuemax',String(Math.round(innerHeight*.55)))
  split.setAttribute('aria-valuenow',String($('.timeline').offsetHeight))
}
window.addEventListener('resize',describeHeight)
function resizeTimeline(height){
  customHeight=Math.max(130,Math.min(innerHeight*.55, height))
  main.style.setProperty('--timeline',customHeight+'px')
  describeHeight()
}
document.addEventListener('pointermove', (e) => {
  if (timelineDrag) return resizeTimeline(innerHeight-e.clientY)
  if (!drag) return
  if (drag.edge) {
    if (drag.id===e.pointerId) {
      drag.x=e.clientX
      updateTrim(drag)
    }
    return
  }
  if (drag.rail) return scrub(e)
  const w = world(e)
  keyAt(drag.a, frame, { x: Math.round(w.x + drag.x), y: Math.round(w.y + drag.y) })
  drag.changed = true
  paint()
})
function endDrag(e) {
  timelineDrag=false
  if (!drag) return
  if(drag.edge){
    if(e.type==='blur')return finishTrim(false)
    if(drag.id!==e.pointerId)return
    if(e.type==='pointerup'){
      drag.x=e.clientX
      updateTrim(drag)
    }
    return finishTrim(e.type==='pointerup')
  }
  const d = drag
  drag = null
  if (d.changed) commit('Move actor')
  else render()
}
document.addEventListener('pointerup', endDrag)
document.addEventListener('pointercancel', endDrag)
document.addEventListener('lostpointercapture',e=>{
  if(drag?.edge&&drag.id===e.pointerId)finishTrim(false)
})
window.addEventListener('blur', endDrag)
let lastPick,
  lastOpen,
  guides = false,
  range,
  solo = new Set(),
  snapTo = 1
function directorHome() {
  const box = $('#director-home')
  if (!box) return
  const runs = (status.directorRuns||[]).filter(r=>r.stage!=='cancelled').slice(0,3)
  const key = JSON.stringify(runs.map(r=>[r.id,r.stage,r.updated]))
  if(box.dataset.key===key)return
  box.dataset.key=key
  box.hidden=!runs.length
  if(runs.length)box.innerHTML='<h2>Director jobs</h2>'+runs.map(r=>
    row('<strong class="grow">'+esc(r.name)+'</strong>', '<span class="muted">'+esc(r.stage)+'</span>',b('Inspect','directorrun:'+r.id))).join('')
}
// A renewable advisory lock protects unsent editor work. Mutation requests
// still require their revision even after the editor has released the lease.
let lastBusy, busySince=0
function reportPending() {
  if(!status.directorVersion||!editing||!p)return
  const pending=!!(busy||drag||timelineDrag||playing||(dlg.open&&!$('#director-brief'))||
    (!dlg.open&&document.activeElement?.matches('input,textarea,select,[contenteditable]')))
  const key=p.id+'/'+pending
  if(key===lastBusy&&(!pending||performance.now()-busySince<4000))return
  lastBusy=key
  busySince=performance.now()
  api('directorBusy',{projectId:p.id,busy:pending}).catch(()=>{lastBusy=null})
}
for(const event of ['pointerdown','pointerup','focusin','focusout','pointercancel','close'])
  document.addEventListener(event,()=>queueMicrotask(reportPending),true)
async function start() {
  try {
    status = await api('status')
    lastOpen = status.openSerial
    lastPick = status.selection?.serial
    const rig = JSON.parse(sessionStorage.getItem('rigTarget') || 'null')
    if (rig && rig.projectId === status.projectId) {
      sessionStorage.removeItem('rigTarget')
      await accept(await api('get'))
      navigate(rig.shotId, rig.frame, rig.actorId)
    } else await home()
  } catch (e) {
    main.textContent = 'Waiting for the studio host · ' + e.message
    setTimeout(start, 900)
    return
  }
  setInterval(async () => {
    try {
      status = await api('status')
      directorHome()
      reportPending()
      jobs()
      if (
        editing && !busy && !drag &&
        inspector === 'Learn' &&
        !dlg.open &&
        lessons[learn][3]() &&
        $('.ins [data-do="advance"].primary') === null
      )
        render()
      if (busy || drag || timelineDrag || playing || dlg.open || document.activeElement.matches('input,textarea,select')) return
      if (status.openSerial && lastOpen !== status.openSerial) {
        lastOpen = status.openSerial
        await accept(await api('get'), true)
      }
      if (!editing) return
      const pick = status.selection
      if (pick?.serial && pick.serial !== lastPick && pick.shotId && status.projectId === p.id) {
        lastPick = pick.serial
        navigate(pick.shotId, pick.frame || 0, pick.actorId)
      }
      if (
        status.projectId &&
        (!p || status.projectId !== p.id || status.revision !== rev || status.savedRevision !== saved)
      )
        await accept(await api('get'))
    } catch (e) {
      toast(e.message)
    }
  }, 950)
}
start()

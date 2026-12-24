// Installed host media API. Only caller-selected output and scratch roots may be written.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { setImmediate as yieldToHost } from 'node:timers/promises'
import { dialogueConflicts } from './plan.mjs'
import { loadRaster } from './decode.mjs'
import { lipSync } from './openbone-lipsync.mjs'

const renderer=await import('./visual.mjs').catch(()=>null)
const unavailable='The studio renderer is unavailable. Repair the installation.'
const SR = 48000
const BLOCK = 16384
const buses = ['dialogue', 'music', 'sfx']
const sample = (frame, fps) => Math.round(frame * SR / fps)
const within = (x, low, high) => Number.isFinite(x) && x >= low && x <= high
const check = (condition, msg) => { if (!condition) throw new Error(msg) }
const dataSource = (src) => typeof src === 'string' && /^data:[^,]{0,160};base64,/i.test(src) && src.length > src.indexOf(',') + 1
const bytes = src => {
  check(dataSource(src), 'Supply embedded media from the project store.')
  return Buffer.from(src.slice(src.indexOf(',') + 1), 'base64')
}
const getBinary = name => {
  const exe = name + (process.platform === 'win32' ? '.exe' : '')
  const roots = [path.join(import.meta.dirname, 'bin'), 'C:/Program Files/ffmpeg/bin',
    ...(process.env.PATH||'').split(path.delimiter)]
  const root = roots.find(dir => path.isAbsolute(dir) && existsSync(path.join(dir,exe)))
  check(root, 'Install FFmpeg and ffprobe, then restart the editor.')
  return path.join(root, exe)
}

// Always use a fixed argument vector. Decoders read project bytes on stdin, with no URL
// or filesystem access from container metadata. The encoder is allowed its own staged WAV.
export async function run(name, args, {signal, input, onData} = {}) {
  signal?.throwIfAborted()
  const proc = spawn(getBinary(name), ['-v','error',...args], {windowsHide:true, signal})
  let stderr = '', cause
  const chunks = []
  const stop = e => { cause ??= e; proc.kill() }
  const exit = new Promise(resolve => {
    proc.once('error', e => cause ??= e)
    proc.once('close', resolve)
    proc.stderr.on('data', b => stderr = (stderr + b).slice(-960))
    proc.stdout.on('data', b => {
      try { if (onData) onData(b); else chunks.push(b) } catch(e) { stop(e) }
    })
    proc.stdin.on('error', e => cause ??= e)
  })
  try {
    if (typeof input === 'function') {
      await input(data => new Promise((resolve,reject) => {
        proc.stdin.write(data, e => e ? reject(e) : resolve())
      }))
      proc.stdin.end()
    } else proc.stdin.end(input)
  } catch(e) { stop(e) }
  const status = await exit
  signal?.throwIfAborted()
  if (status !== 0 || cause) throw new Error(stderr.trim() || cause?.message || name + ' failed.')
  return Buffer.concat(chunks)
}
const decode = ['-xerror','-protocol_whitelist','pipe','-i','pipe:0','-map','0:a:0','-vn','-sn','-dn']
function playback(trim=0,speed=1) {
  check(within(trim,0,1e6) && within(speed,0.01,100), 'Invalid source trim or playback speed.')
  return 'aresample=48000,atrim=start_sample='+Math.round(trim*SR)+
    ',asetrate='+Math.round(SR*speed)+',aresample=48000'
}
const framesFor=(count,fps)=>Math.ceil(count*fps/SR)

// Isolate the performed segment selected for conversion. Never send surrounding
// material, monitor mix, alternate takes, gain staging or other project tracks.
export async function dryTake({src,trim=0,speed=1,duration,fps}) {
  check(Number.isSafeInteger(duration) && duration>0 && within(fps,1,240),'Select a timed dialogue cue first.')
  check(duration<=300*fps,'Convert a segment of at most five minutes.')
  const samples=sample(duration,fps)
  const raw=await run('ffmpeg',[...decode,'-af',playback(trim,speed)+',atrim=end_sample='+samples,
    '-ac','1','-f','s16le','pipe:1'],{input:bytes(src)})
  check(raw.length && framesFor(raw.length/2,fps)>=duration,'The selected take ends too early after trim.')
  return Buffer.concat([wavHeader(raw.length/2,1,SR),raw])
}

export async function analyze(src, fps, trim=0, speed=1) {
  check(within(fps,1,240) && within(trim,0,1e6) && within(speed,0.01,100), 'Invalid frame rate, trim or speed.')
  // Trim before changing the playback clock. Let OpenBone quantize once, on the played signal.
  const raw = await run('ffmpeg', [...decode,'-af',playback(trim,speed),'-ac','1','-f','f32le','pipe:1'], {input:bytes(src)})
  const samples = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  check(samples.length, 'No audio remains after trimming this take.')
  const seconds = samples.length / SR
  const duration = framesFor(samples.length,fps)
  const waveform = Array(Math.min(samples.length,256)).fill(0)
  for (let i=0; i<samples.length; ++i) {
    const j = Math.floor(i * waveform.length / samples.length)
    waveform[j] = Math.max(waveform[j], Math.abs(samples[i]))
  }
  const names = {rest:'X',closed:'A',small:'B',open:'C',wide:'D',round:'F'}
  const mouth = []
  for (const key of lipSync(samples, SR, {fps})) {
    const frame = Math.round(key.time * fps)
    if (frame >= duration) break
    if (mouth.at(-1)?.frame === frame) mouth.pop()
    if (mouth.at(-1)?.shape !== names[key.shape]) mouth.push({frame,shape:names[key.shape]})
  }
  return {duration,seconds,mouth,waveform,analyzer:'openbone-0.5.0',analysis:{fps,trim,speed}}
}

function schedule(p) {
  let length = 0
  const shots = (p.shots ?? []).map(shot => {
    const start = length
    length += shot.duration
    return {id:shot.id, name:shot.name, start, end:length}
  })
  const cues = (p.audio ?? []).map(cue => {
    const shot = shots.find(s => s.id === cue.shotId)
    const start = (shot?.start ?? 0) + cue.start
    return {cue, shot, start, end:start + cue.duration}
  })
  return {length,shots,cues}
}

function missingMouthViews(actor,cue) {
  if(!renderer?.canSpeak || actor.hidden || cue.silent || cue.muted)return []
  const frames=new Set([cue.start])
  const finish=cue.start+cue.duration
  for(const e of [...(actor.keys||[]),...(actor.clips||[])]){
    for(const f of [e.start,e.end,e.frame])if(f>=cue.start && f<finish)frames.add(f)
  }
  const views=new Set()
  for(const frame of frames){
    const keys=(actor.keys||[]).filter(k=>k.view && k.frame<=frame).sort((a,b)=>a.frame-b.frame)
    const view=keys.at(-1)?.view||actor.view||'right'
    if(view!=='back' && !renderer.canSpeak(actor,view))views.add(view)
  }
  return [...views]
}

export function preflight(p, draft=false) {
  const issues = []
  const issue = (message,shotId,cueId,severity='error') => issues.push({message,severity,shotId,cueId})
  if(!renderer)issue(unavailable)
  if (!p.shots?.length) issue('Add a shot before rendering.')
  if (!within(p.fps,1,240)) issue('Choose a valid project frame rate.')
  if (![p.width,p.height].every(x => Number.isInteger(x) && within(x,2,16384) && !(x%2)))
    issue('Choose even pixel dimensions for H.264 delivery.')
  const {length,cues} = schedule(p)
  for(const [first,second] of dialogueConflicts(p.audio))issue('Overlapping dialogue. Move '+(second.name||second.id)+' clear of '+(first.name||first.id)+'.',second.shotId,second.id)
  const known = new Set()
  for (const shot of p.shots ?? []) {
    if (known.has(shot.id)) issue('Duplicate shot ID.',shot.id)
    known.add(shot.id)
    if (!Number.isSafeInteger(shot.duration) || shot.duration < 1) issue('Set a positive shot length in frames.',shot.id)
    if (!draft && (shot.placeholder || shot.background?.placeholder)) issue('Replace the draft shot or background.',shot.id)
    if (typeof shot.background==='string' && /^(?:data:|file:|https?:)/i.test(shot.background) && !dataSource(shot.background))
      issue('Relink or replace the background image.',shot.id)
    const actors = new Set((shot.actors||[]).map(a=>a.id))
    for (const actor of shot.actors ?? []) {
      const art = [actor.src,...(actor.frames||[]),...Object.values(actor.views||{}).map(view=>typeof view==='string'?view:view?.src)]
      if ((!draft && actor.placeholder) || art.some(src=>src && !dataSource(src)) ||
          (actor.kind==='image' && !art.some(dataSource)))
        issue('Resolve artwork for ' + actor.name,shot.id,actor.id)
      for(const event of actor.attach||[]) if(event.parentId && !actors.has(event.parentId))
        issue('Restore or release the missing attachment for '+actor.name,shot.id,actor.id)
      for(const cel of actor.cels||[]) if(!cel.hidden && !dataSource(cel.src))
        issue('Restore the missing drawing on '+actor.name,shot.id,cel.id)
      for (const clip of [...(actor.clips ?? []), ...(actor.cels ?? [])]) {
        if (!Number.isInteger(clip.start) || !Number.isInteger(clip.end) || clip.start < 0 || clip.start >= clip.end || clip.end > shot.duration)
          issue('Check the clip or drawing range on ' + actor.name, shot.id, clip.id)
      }
    }
  }
  for (const {cue:c,shot,start,end} of cues) {
    const flag = (m,severity) => issue((c.name || c.id) + ' — ' + m,c.shotId,c.id,severity)
    if (c.shotId && !shot) flag('missing shot')
    if (!dataSource(c.src) && !(draft && c.placeholder && !c.src)) flag('missing project audio')
    if (c.placeholder) flag(c.provider==='openai' && c.origin==='synthetic' && c.src
      ? 'choose Use in final on the dialogue line or replace this reading'
      : 'replace the placeholder take before final delivery',draft?'warning':'error')
    if (!Number.isInteger(c.start) || !Number.isInteger(c.duration) || c.start < 0 || end <= start || end > (shot?.end ?? length))
      flag('trim this event or extend the shot or episode')
    if (c.bus && !buses.includes(c.bus)) flag('select dialogue, music or SFX')
    if (!within(c.trim ?? 0,0,1e6) || !within(c.speed ?? 1,0.01,100) ||
        ![c.fadeIn,c.fadeOut,c.gain].every(v => within(v ?? 0,0,1e6))) flag('invalid trim, speed, gain or fade')
    const owner = p.shots?.find(s=>s.id===c.shotId)
    if(c.bus==='dialogue' && c.actorId && !c.offscreen) {
      const speaker=owner?.actors?.find(a=>a.id===c.actorId)
      if (owner && !speaker)
        flag('restore the speaker, reassign the line or mark it off screen')
      if(speaker){
        const missing=missingMouthViews(speaker,c)
        if(missing.length)flag('map speaking drawings for '+speaker.name+' ('+missing.join(', ')+') or mark the speaker off screen','warning')
      }
      if (c.reviewTiming || c.mouth?.some(k=>k.frame<0 || k.frame>=c.duration) ||
          [...(c.overrides||[]),...(c.acting||[])].some(e=>e.start<0 || e.end>c.duration || e.start>=e.end))
        flag('review performance timing after the retake','warning')
      if (c.analysis && (c.analysis.fps!==p.fps || c.analysis.trim!==(c.trim??0) || c.analysis.speed!==(c.speed??1)))
        flag('reanalyze this line after changing speed, trim or frame rate','warning')
    }
  }
  for (const key of Object.keys(p.mix ?? {})) {
    if (!within(p.mix[key]?.gain ?? 1,0,1e6)) issue('Check the gain on ' + key)
  }
  return issues
}

// A check initiated by the director can verify the source containers and run
// installed tools. Fast structural checks above remain available for plan edits.
export async function checkEpisode(p) {
  const issues=preflight(p)
  const error=(message,c)=>issues.push({message,severity:'error',shotId:c?.shotId,cueId:c?.id})
  try {
    const encoders=await run('ffmpeg',['-encoders'])
    check(/\blibx264\b/.test(encoders) && /\baac\b/.test(encoders),'Install an FFmpeg build with H.264 and AAC encoding.')
    await run('ffprobe',['-version'])
  } catch(e) {error(e.message);return issues}
  if(!within(p.fps,1,240) || !renderer)return issues
  const {prepare}=renderer

  for (const shot of p.shots) {
    try {await prepare({shots:[shot]},loadRaster)}
    catch {
      let found=false
      for(const a of shot.actors || []) {
        try {await prepare({shots:[{actors:[a]}]},loadRaster)}
        catch {
          found=true
          issues.push({severity:'error',shotId:shot.id,actorId:a.id,message:'Replace unreadable artwork for '+a.name+' in '+shot.name+'.'})
        }
      }
      if(!found)error('Replace the unreadable background in '+shot.name+'.',{shotId:shot.id})
    }
  }
  for(const c of p.audio||[]){
    if(!dataSource(c.src) || issues.some(i=>i.cueId===c.id && i.severity==='error'))continue
    try {
      let samples=0
      await run('ffmpeg',[...decode,'-af',playback(c.trim,c.speed),'-ac','1','-f','s16le','pipe:1'],
        {input:bytes(c.src),onData:b=>samples+=b.length/2})
      const duration=framesFor(samples,p.fps)
      if(duration<c.duration)error((c.name||c.id)+' — only '+duration+' frames remain after trim and speed. Shorten the event.',c)
    } catch {error((c.name||c.id)+' — audio cannot be decoded after trim. Restore or replace the take.',c)}
  }
  return issues
}

export function wavHeader(samples,channels=2,rate=SR) {
  const dataSize = samples * channels * 2
  check(dataSize < 0x100000000 - 36, 'The requested WAV exceeds 4 GB. Export shorter ranges.')
  const header = Buffer.alloc(44)
  header.write('RIFF')
  header.writeUInt32LE(dataSize + 36, 4)
  header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16)
  header.writeUInt16LE(1,20)
  header.writeUInt16LE(channels,22)
  header.writeUInt32LE(rate,24)
  header.writeUInt32LE(rate * channels * 2,28)
  header.writeUInt16LE(channels * 2,32)
  header.writeUInt16LE(16,34)
  header.write('data',36)
  header.writeUInt32LE(dataSize,40)
  return header
}

// Decode to job-owned scratch, then read only the portion needed in each output block.
// Source trim, playback rate, fades and bus routing live on the event, not the media object.
async function mix(p, events, range, scratch, dest, stems, report, signal) {
  const position = f => sample(f,p.fps) - sample(range.start,p.fps)
  const total = position(range.end)
  const header = wavHeader(total)
  const tracks = []
  for (const {cue,start,end} of events) {
    signal?.throwIfAborted()
    if (!cue.src) continue  // explicitly marked draft placeholder
    const bus = cue.bus || 'dialogue'
    const bindings = [cue,p.mix?.[bus],p.mix?.master]
    if (cue.actorId) bindings.push(p.mix?.[cue.actorId],p.mix?.actors?.[cue.actorId])
    const gain = bindings.reduce((acc,v) => v?.muted ? 0 : acc * (v?.gain ?? 1),1)
    const file = path.join(scratch,'clip-' + tracks.length + '.pcm')
    try {
      const filter = playback(cue.trim,cue.speed)
      await run('ffmpeg',[...decode,'-af',filter,'-ac','2','-f','f32le',file], {input:bytes(cue.src),signal})
      const count = (await fs.stat(file)).size / 8
      check(count > 0 && Number.isInteger(count), 'No audio after trim.')
      check(framesFor(count,p.fps)>=cue.duration,'The trimmed take is shorter than its event. Shorten the event or select a longer take.')
      tracks.push({file,bus,gain,start:position(start),end:Math.min(position(end),position(start)+count),
        fadeIn:Math.round((cue.fadeIn ?? 0)*SR),fadeOut:Math.round((cue.fadeOut ?? 0)*SR)})
    } catch(e) {
      throw new Error('Could not decode ' + (cue.name || cue.id) + ' (' + cue.id + '): ' + e.message)
    }
    report(0.4 * tracks.length / events.length)
  }
  const files = new Map()
  let peak = 0, clipped = 0
  const peaks = new Float32Array(Math.ceil(total / 4800))
  try {
    for (const name of stems ? ['mix', ...buses] : ['mix']) {
      const fd = await fs.open(path.join(dest,name+'.wav'),'wx')
      files.set(name,fd)
      await fd.writeFile(header)
    }
    const scratchBlock = Buffer.alloc(BLOCK*8)
    const pcm = new Float32Array(scratchBlock.buffer, scratchBlock.byteOffset, BLOCK*2)
    const channels = Object.fromEntries(['mix',...buses].map(k => [k, new Float32Array(BLOCK*2)]))
    const buffer = Buffer.alloc(BLOCK*4)
    for (let at=0; at<total; at+=BLOCK) {
      signal?.throwIfAborted()
      const len = Math.min(BLOCK,total-at)
      for (const channel of Object.values(channels)) channel.fill(0)
      for (const track of tracks) {
        const start = Math.max(at,track.start)
        const end = Math.min(at+len,track.end)
        if (!track.gain || end <= start) continue
        track.fd ??= await fs.open(track.file,'r')
        const size = (end-start)*8
        const {bytesRead} = await track.fd.read(scratchBlock,0,size,(start-track.start)*8)
        check(bytesRead === size, 'A staged audio file became unavailable.')
        const stream = channels[track.bus]
        for(let i=start; i<end; ++i) {
          const local = (i-start)*2
          const dest = (i-at)*2
          const gain = track.gain * (track.fadeIn ? Math.min(1,(i-track.start)/track.fadeIn) : 1) *
            (track.fadeOut ? Math.min(1,(track.end-i)/track.fadeOut) : 1)
          stream[dest] += gain*pcm[local]
          stream[dest+1] += gain*pcm[local+1]
        }
        if (end === track.end || end === total) { await track.fd.close(); track.fd = null }
      }
      for (let i=0; i<len*2; ++i) {
        const value = channels.dialogue[i] + channels.music[i] + channels.sfx[i]
        check(Number.isFinite(value), 'Audio contains invalid samples.')
        const window = Math.floor((at + (i>>1))/4800)
        peaks[window] = Math.max(peaks[window], Math.abs(value))
        peak = Math.max(peak,Math.abs(value))
        if (Math.abs(value) > 1) clipped++
        channels.mix[i] = value
      }
      for (const [name,fd] of files) {
        const data = channels[name]
        for(let i=0;i<len*2;i++) buffer.writeInt16LE(Math.max(-32768, Math.min(32767,Math.round(32768*data[i]))),2*i)
        await fd.writeFile(buffer.subarray(0,len*4))
      }
      report(0.4 + 0.6 * (at+len)/total)
    }
  } finally {
    await Promise.allSettled([...files.values(),...tracks.map(t=>t.fd).filter(Boolean)].map(f=>f.close()))
  }
  return {peaks,peak,clipped,total}
}

async function verifySound(file, reference, signal) {
  let count = 0, tail = Buffer.alloc(0)
  const peaks = new Float32Array(reference.peaks.length)
  await run('ffmpeg',['-xerror','-i',file,'-map','0:a:0','-ac','2','-ar',String(SR),'-f','s16le','pipe:1'],{signal,
    onData: data => {
      const chunk = tail.length ? Buffer.concat([tail,data]) : data
      const n = chunk.length - chunk.length%4
      for (let i=0; i<n; i+=4) {
        const index = Math.floor(count++ / 4800)
        if (index < peaks.length)
          peaks[index] = Math.max(peaks[index],Math.abs(chunk.readInt16LE(i))/32768,Math.abs(chunk.readInt16LE(i+2))/32768)
      }
      tail = chunk.subarray(n)
    }})
  check(!tail.length && Math.abs(count-reference.total) <= 1024, 'Audio length mismatch after encoding.')
  for (let i=0; i<peaks.length; i++) {
    if (reference.peaks[i] > 0.003)
      check(Math.max(peaks[i],peaks[i-1]??0,peaks[i+1]??0) > 0.0001, 'Expected audio missing at ' + (i/10) + ' s.')
    if (Math.max(reference.peaks[i],reference.peaks[i-1]??0,reference.peaks[i+1]??0) < 0.00001)
      check(peaks[i] < 0.001, 'Unexpected audio in a silent range at ' + (i/10) + ' s.')
  }
  return count
}

async function verifyStems(folder,total,signal) {
  const files=[]
  let maximum=0
  try {
    for(const name of ['mix',...buses]){
      const fd=await fs.open(path.join(folder,name+'.wav'),'r')
      const buffer=Buffer.alloc(4*BLOCK)
      files.push({fd,buffer})
      check((await fd.stat()).size===44+4*total,'Misaligned WAV export.')
      const header=await fd.read(buffer,0,44,0)
      check(header.bytesRead===44 && buffer.subarray(0,44).equals(wavHeader(total)),'Wrong WAV format in '+name)
    }
    const [mix,dialogue,music,sfx]=files.map(({buffer})=>new Int16Array(buffer.buffer,buffer.byteOffset,2*BLOCK))
    for(let at=0;at<total;at+=BLOCK){
      signal?.throwIfAborted()
      const count=Math.min(BLOCK,total-at)
      for(const {fd,buffer} of files){
        const {bytesRead}=await fd.read(buffer,0,count*4,44+at*4)
        check(bytesRead===count*4,'Could not read back an exported stem.')
      }
      for(let i=0;i<count*2;i++){
        maximum=Math.max(maximum, Math.abs(mix[i]-dialogue[i]-music[i]-sfx[i]))
      }
    }
  } finally {await Promise.allSettled(files.map(({fd})=>fd.close()))}
  check(maximum<=2,'The stems do not sum to the reference. Check for clipping and lower the affected gains.')
  return maximum
}

// Sample a small grid from the uncompressed source around each cut. Compare with
// area-filtered RGB from the decoded stream to allow for subsampling and H.264 loss.
function signature(data,w,h) {
  const cells = new Float32Array(16*9*3)
  for (let y=0; y<90; y++) for (let x=0; x<160; x++) {
    const i = (Math.floor((y+.5)*h/90)*w + Math.floor((x+.5)*w/160))*4
    const j = (Math.floor(y/10)*16 + Math.floor(x/10))*3
    for (let k=0;k<3;k++) cells[j+k] += data[i+k]/100
  }
  return cells
}

async function verifyPicture(filename, {fps,width,height,frames,refs,mixed}, signal) {
  const result = await run('ffprobe',['-show_streams','-of','json',filename],{signal})
  const {streams} = JSON.parse(result)
  const v = streams.find(s=>s.codec_type==='video')
  const a = streams.find(s=>s.codec_type==='audio')
  check(v && v.codec_name==='h264' && v.width===width && v.height===height && +v.nb_frames===frames,
    'Encoded picture dimensions, codec or frame count do not match the requested delivery.')
  const [num,den] = v.avg_frame_rate.split('/').map(Number)
  check(Math.abs(num/den - fps) < 0.0001, 'Encoded frame rate differs from the timeline.')
  check(mixed ? a && a.codec_name==='aac' && a.channels===2 && +a.sample_rate===SR : !a,
    'Unexpected or missing audio stream.')
  check(Math.abs(+v.start_time)<1/fps && (!mixed || Math.abs(+a.start_time - +v.start_time)<=1024/SR),
    'Unexpected start offset between audio and picture.')
  let count = 0, tail = Buffer.alloc(0), maxError = 0
  const size = 16*9*3
  await run('ffmpeg',['-xerror','-i',filename,'-an','-vf','scale=16:9:flags=area',
    '-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{signal,
    onData: data => {
      const chunk = tail.length ? Buffer.concat([tail,data]) : data
      const n = chunk.length - chunk.length%size
      for (let offset=0;offset<n;offset+=size) {
        const ref = refs.get(count++)
        if (!ref) continue
        let diff = 0
        for(let i=0;i<size;i++) diff += Math.abs(ref[i]-chunk[offset+i])
        const error = diff/size
        maxError = Math.max(maxError,error)
        check(error < 15, 'Picture mismatch at decoded frame ' + (count-1))
      }
      tail = chunk.subarray(n)
    }})
  check(!tail.length && count===frames,'Decoded frame count mismatch.')
  return {frames:count, checkedFrames:[...refs.keys()], maxRgbError:+maxError.toFixed(3), rate:v.avg_frame_rate}
}

function withinRange({start,end},range) { return start < range.end && end > range.start }
function stamp(frame,fps) {
  const rate = Math.round(fps)
  const seconds = Math.floor(frame/rate)
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60,frame%rate]
    .map(n=>String(n).padStart(2,'0')).join(':')
}
function describe({start,end},range,fps) {
  const a = Math.max(range.start,start), b = Math.min(range.end,end)
  return {episodeFrame:a, start:a-range.start, end:b-range.start, frames:b-a,
    timecode:stamp(a,fps), endTimecode:stamp(b,fps),
    offsetSamples:sample(a,fps)-sample(range.start,fps), samples:sample(b,fps)-sample(a,fps)}
}

async function encode(p, range, painter, filename, audio, report, signal) {
  const {canvas,paint} = painter
  const {width,height} = canvas
  const frames = range.end-range.start
  const refs = new Map()
  const checkpoints = new Set([range.start,range.end-1])
  for(const t of p.titles||[])for(const f of [t.start-1,t.start,t.end-1,t.end])checkpoints.add(f)
  for (const [index,{start}] of schedule(p).shots.entries()) {
    checkpoints.add(start-1)
    checkpoints.add(start)
    for(const actor of p.shots[index].actors??[]){
      for(const event of [...(actor.cels??[]),...(actor.clips??[]),...(actor.keys??[])]){
        for(const local of [event.start,event.end,event.frame]) if(Number.isInteger(local)){
          checkpoints.add(start+local-1)
          checkpoints.add(start+local)
        }
      }
    }
  }
  await run('ffmpeg',['-f','rawvideo','-pixel_format','rgba','-video_size',width+'x'+height,
    '-framerate',String(p.fps),'-i','pipe:0',...(audio ? ['-i',audio,'-c:a','aac','-b:a','192k'] : ['-an']),
    '-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',filename],
  {signal,input:async write=>{
    for (let frame=range.start;frame<range.end;frame++) {
      signal?.throwIfAborted()
      paint(frame)
      const rgba = canvas.data()
      if (checkpoints.has(frame)) refs.set(frame-range.start,signature(rgba,width,height))
      await write(rgba)
      if (!(frame%8)) await yieldToHost()
      report(.88*(frame-range.start+1)/frames)
    }
  }})
  const verification = await verifyPicture(filename,{fps:p.fps,frames,width,height,refs,mixed:!!audio},signal)
  report(1)
  return verification
}

async function renderStaged(p, options, scratch, report, signal) {
  const {preset='review',shotId,frame=0} = options
  const {shots,cues,length} = schedule(p)
  const shot = shotId ? shots.find(s=>s.id===shotId) : null
  check(!shotId || shot, 'Selected shot is no longer available.')
  const range = {start:shot?.start ?? options.start ?? 0,end:shot?.end ?? options.end ?? length}
  check(Number.isInteger(range.start) && Number.isInteger(range.end) &&
    range.start >= 0 && range.end <= length && range.start < range.end, 'Invalid render range.')
  const events = cues.filter(event=>withinRange(event,range))
  const {createCanvas,loadImage} = await import('@napi-rs/canvas')
  const {prepare,draw}=renderer
  const cache = await prepare(p,loadRaster)
  const scale = preset === 'review' ? Math.min(1,960/p.width) : 1
  const canvas = createCanvas(Math.max(2,Math.round(p.width*scale/2)*2),Math.max(2,Math.round(p.height*scale/2)*2))
  const ctx = canvas.getContext('2d')
  const paint = current => {
    ctx.save()
    try {
      ctx.scale(canvas.width/p.width,canvas.height/p.height)
      draw(ctx,p,current,cache)
    } finally { ctx.restore() }
  }
  signal?.throwIfAborted()
  const vegas = preset === 'vegas'
  const staged = path.join(scratch,vegas ? 'handoff' : preset==='frame' ? 'frame.png' : 'movie.mp4')
  if (preset === 'frame') {
    check(Number.isInteger(frame) && frame >= 0 && range.start+frame < range.end,'Choose a frame inside the selected shot or episode.')
    paint(range.start+frame)
    await fs.writeFile(staged,canvas.toBuffer('image/png'))
    const image = await loadImage(await fs.readFile(staged))
    check(image.width===canvas.width && image.height===canvas.height,'Could not verify the rendered PNG.')
    return {staged,frames:1,verified:true}
  }
  if (vegas) await fs.mkdir(staged)
  const soundDir = vegas ? staged : scratch
  const sound = await mix(p,events,range,scratch,soundDir,vegas,v=>report(.22*v),signal)
  const wav = path.join(soundDir,'mix.wav')
  const video = vegas ? path.join(staged,'picture.mp4') : staged
  const verification = await encode(p,range,{canvas,paint},video,vegas ? null : wav,
    v=>report(.22 + (vegas ? .39 : .72)*v),signal)
  verification.decodedSamples = await verifySound(vegas ? wav : video,sound,signal)
  const audio = {sampleRate:SR,channels:2,samples:sound.total,peak:sound.peak,clippedSamples:sound.clipped}
  if (vegas) {
    verification.stemPeakError=await verifyStems(staged,sound.total,signal)
    const clips = shots.filter(s=>withinRange(s,range))
    const manifest = {version:1, projectId:p.id, name:p.name, revision:p.revision ?? p.rev,
      fps:p.fps,width:p.width,height:p.height, ...describe(range,range,p.fps),
      picture:'picture.mp4',audio:{...audio,mix:'mix.wav',stems:buses.map(b=>b+'.wav')},
      timecodeFormat:'HH:MM:SS:FF non-drop, episode clock, exclusive end', shots:[],
      cues:events.map(({cue,start,end})=>({id:cue.id,name:cue.name,actorId:cue.actorId,shotId:cue.shotId,
        bus:cue.bus||'dialogue',muted:!!cue.muted,...describe({start,end},range,p.fps)})),verification}
    let finished = 0
    for (let i=0;i<clips.length;i++) {
      const clip = clips[i]
      const data = describe(clip,range,p.fps)
      const file = 'shot-'+String(i+1).padStart(3,'0')+'.mp4'
      const sub = {start:data.episodeFrame,end:data.episodeFrame+data.frames}
      const checked = await encode(p,sub,{canvas,paint},path.join(staged,file),null,
        v=>report(.61+.36*(finished+data.frames*v)/verification.frames),signal)
      finished += data.frames
      manifest.shots.push({id:clip.id,name:clip.name,file,...data,verification:checked})
    }
    await fs.writeFile(path.join(staged,'manifest.json'),JSON.stringify(manifest,null,2))
    await fs.writeFile(path.join(staged,'README.txt'),[
      'In VEGAS, set a progressive project at '+p.width+' x '+p.height+', '+verification.rate+' fps and 48 kHz stereo.',
      'Place picture.mp4 and mix.wav at zero. For individual shots, use the shot files instead of picture.mp4.',
      'For a remix, mute mix.wav and align dialogue.wav, music.wav and sfx.wav at zero.',
      'For a 48 kHz PCM bounce, use Wave (Microsoft). Avoid Scott Studios Wave, which can shorten the tail.',
      'Manifest start/end and offsetSamples are relative to this export. Episode timecodes use a non-drop clock.',
      'Review the first and last frame, cuts, cue onsets and mix before saving.'
    ].join('\r\n'))
  }
  return {staged,frames:verification.frames,verified:true,verification,audio}
}

export async function render(p, options, progress=()=>{}, signal) {
  const preset = options.preset ?? 'review'
  check(['frame','review','final','vegas'].includes(preset),'Unknown export preset.')
  // Keep all cut offsets while excluding dependencies outside this request.
  // A missing drawing in another shot must not defeat a targeted retry.
  if(options.shotId || options.start!=null || options.end!=null) {
    const {shots,cues,length}=schedule(p)
    const range=options.shotId ? shots.find(s=>s.id===options.shotId) :
      {start:options.start??0,end:options.end??length}
    check(range,'Selected shot is no longer available.')
    p={...p,
      shots:p.shots.map((shot,i)=>withinRange(shots[i],range)?shot:{id:shot.id,duration:shot.duration,actors:[]}),
      audio:cues.filter(t=>withinRange(t,range) || options.shotId && t.cue.shotId===options.shotId).map(t=>t.cue)}
  }
  const issues = preflight(p,preset==='review' || preset==='frame')
  const failed = issues.find(i=>i.severity==='error')
  check(!failed,failed?.message)
  signal?.throwIfAborted()
  check(options.outputDir && path.isAbsolute(options.outputDir),'Choose a delivery folder.')
  const scratchRoot = options.scratchDir ?? path.join(os.tmpdir(),'AnimationStudio','Scratch')
  options.verifyScratch?.()
  await fs.mkdir(scratchRoot,{recursive:true})
  await fs.mkdir(options.outputDir,{recursive:true})
  options.verifyScratch?.()
  const scratch = await fs.mkdtemp(path.join(scratchRoot,'media-'))
  let staging
  try {
    const {staged,...result} = await renderStaged(p,options,scratch,progress,signal)
    signal?.throwIfAborted()
    options.verifyScratch?.()
    const title = String(p.name || 'Episode').replace(/[^\p{L}\p{N} _-]/gu,'_').slice(0,60)
    const destination = path.join(options.outputDir,title+'-'+preset+'-'+randomUUID().slice(0,12)+path.extname(staged))
    // Prefer one atomic move and no duplicate temporary media. A delivery to
    // another drive must first stage its copy alongside the destination.
    try {
      await fs.rename(staged,destination)
    } catch (e) {
      if(e.code!=='EXDEV')throw e
      staging = await fs.mkdtemp(path.join(options.outputDir,'.publishing-'))
      const payload = path.join(staging,'payload')
      await fs.cp(staged,payload,{recursive:true,force:false,errorOnExist:true})
      signal?.throwIfAborted()
      options.verifyScratch?.()
      await fs.rename(payload,destination)
    }
    progress(1)
    return {...result,path:destination,preset,revision:p.revision ?? p.rev,
      shotId:options.shotId,frame:options.frame,start:options.start,end:options.end,
      warnings:[...issues.map(i=>i.message),...(result.audio?.clippedSamples ? ['The mix clips. Lower gains before delivery.'] : [])]}
  } finally {
    for (const dir of [staging,options.verifyScratch ? null : scratch].filter(Boolean))
      await fs.rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100})
  }
}

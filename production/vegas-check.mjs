// Compare actual reopened-project snapshots and rendered WAVs to the handoff.
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {createCanvas,loadImage} from '@napi-rs/canvas'

process.chdir(process.argv[2])
const ffmpeg = fs.existsSync('C:/Program Files/ffmpeg/bin/ffmpeg.exe') ?
  'C:/Program Files/ffmpeg/bin/ffmpeg.exe' : 'ffmpeg'
const decode = (file,args) => execFileSync(ffmpeg,['-v','error','-xerror','-i',file,...args,'pipe:1'],
  {windowsHide:true,maxBuffer:16*1024*1024})
const pcm = file => {
  const bytes = decode(file+'.wav',['-f','s16le'])
  assert.equal(bytes.byteLength,480000*4,file+' must contain exactly 480,000 sample pairs')
  return new Int16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2)
}
const audio = pcm('mix')
const stems = ['dialogue','music','sfx'].map(pcm)
const manifest = JSON.parse(fs.readFileSync('manifest.json','utf8'))
assert.deepEqual(manifest.shots.map(s=>s.offsetSamples),[0,192000,336000])
for (const {bus,offsetSamples,samples} of manifest.cues) {
  const stereo = stems[['dialogue','music','sfx'].indexOf(bus)]
  const first = Math.floor(stereo.findIndex(v=>Math.abs(v)>4)/2)
  const last = Math.floor(stereo.findLastIndex(v=>Math.abs(v)>4)/2)
  assert.ok(first>=offsetSamples && last<offsetSamples+samples,bus+' outside scheduled range')
  console.log(bus,'first/last active sample pair (>4 PCM counts)',first,last)
}
const frames=[0,95,96,167,168,239]
const select = 'select='+frames.map(f=>'eq(n\\,'+f+')').join('+')
const rgb = decode('picture.mp4',['-vf',select+',scale=480:270:flags=bicubic','-fps_mode','passthrough',
  '-an','-pix_fmt','rgba','-f','rawvideo'])
assert.equal(rgb.length,480*270*4*frames.length)
for(const mode of ['whole','shots']){
  const errors = []
  for(const [index,frame] of frames.entries()){
    const image=await loadImage(fs.readFileSync(mode+'-'+frame+'.png'))
    const canvas=createCanvas(480,270)
    canvas.getContext('2d').drawImage(image,0,0,480,270)
    const data=canvas.data()
    let sum=0
    for(let i=0;i<data.length;i++) if(i%4!==3)sum+=Math.abs(data[i]-rgb[index*data.length+i])
    errors.push(+(sum/(480*270*3)).toFixed(3))
  }
  console.log(mode,'RGB mean absolute errors',errors)
  assert.ok(errors.every(x=>x<15),'Reopened snapshot differs from intended picture')
  const samples=pcm(mode+'-decoded')
  let max=0,sum=0
  for(let i=0;i<samples.length;i++){
    const error=Math.abs(samples[i]-audio[i])
    max=Math.max(error,max)
    sum+=error*error
  }
  console.log(mode,'480000 pairs, max absolute PCM difference',max,'RMS',Math.sqrt(sum/audio.length).toFixed(4))
  assert.ok(max<=(mode==='whole'?1:2),'Unexpected difference from reference mix')
}

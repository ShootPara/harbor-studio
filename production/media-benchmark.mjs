// Optional development probe. Uses only the shipped practice line.
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {analyze} from './media.mjs'

const line=path.join(import.meta.dirname,'sample','line.wav')
const audio=fs.readFileSync(line)
const src='data:audio/wav;base64,'+audio.toString('base64')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'harbor-dialogue-probe-'))
try {
  const script=path.join(root,'transcript.txt')
  fs.writeFileSync(script,'There it is!')
  const samples=audio.subarray(audio.indexOf('data')+8)
  const rate=audio.readUInt32LE(24)
  const active=[]
  for(let i=0; i<samples.length/2; i+=rate/24){
    let sum=0
    for(let j=i;j<Math.min(i+rate/24,samples.length/2);j++) sum+=(samples.readInt16LE(j*2)/32768)**2
    if(10*Math.log10(sum/(rate/24))>=-50)active.push(i*24/rate)
  }
  console.log('Energy at -50 dBFS or above',active)
  for(const method of ['OpenBone','Rhubarb','Rhubarb with script']){
    const ms=[]
    let keys
    for(let i=0;i<3;i++){
      const started=performance.now()
      if(method==='OpenBone') keys=(await analyze(src,24)).mouth
      else {
        const args=['--extendedShapes','X','-f','json']
        if(method.endsWith('script'))args.push('--dialogFile',script)
        const json=execFileSync(process.argv[2],[...args,line],{stdio:['ignore','pipe','ignore'],windowsHide:true})
        keys=JSON.parse(json).mouthCues.map(k=>({frame:Math.round(k.start*24),shape:k.value}))
      }
      ms.push(Math.round(performance.now()-started))
    }
    console.log(method,'ms',ms,'median',ms.sort((a,b)=>a-b)[1],keys.map(k=>k.frame+k.shape))
  }
} finally {
  fs.rmSync(root,{recursive:true,force:true})
}

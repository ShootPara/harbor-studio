// Project bytes are immutable. PNG pixels are decoded by declared format, never
// guessed from text found inside metadata. Cache only a bounded set of hashes.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import { createCanvas, loadImage } from '@napi-rs/canvas'
const known = new Set()
const signature = Buffer.from('89504e470d0a1a0a','hex')
function reject(reason) {
  throw Object.assign(new Error('Artwork could not be decoded. '+reason),{code:'INVALID_INPUT'})
}
function raster(src) {
  if(Buffer.isBuffer(src)) return src
  if(typeof src!=='string'||!/^data:image\/[a-z0-9.+-]+;base64,/i.test(src))reject('Choose an embedded image.')
  return Buffer.from(src.slice(src.indexOf(',')+1),'base64')
}
function png(data) {
  if(data.length<57||data.readUInt32BE(8)!==13||data.toString('latin1',12,16)!=='IHDR')reject('Incomplete PNG header.')
  const width=data.readUInt32BE(16),height=data.readUInt32BE(20)
  if(!width||!height||width>16384||height>16384||width*height>33554432)reject('Use at most 32 megapixels and 16384 pixels per side.')
  let ended=false
  for(let i=8;i<data.length;){
    if(i+12>data.length)reject('Incomplete PNG.')
    const end=i+8+data.readUInt32BE(i),kind=data.toString('latin1',i+4,i+8)
    if(end+4>data.length||crc32(data.subarray(i+4,end))!==data.readUInt32BE(end))reject('Invalid PNG chunk.')
    if(kind==='IHDR'&&i!==8)reject('Unexpected second PNG header.')
    if(kind==='IEND'){
      if(end+4!==data.length||end!==i+8)reject('Unexpected PNG trailer.')
      ended=true
    }
    i=end+4
  }
  if(!ended)reject('Incomplete PNG.')
  try {return PNG.sync.read(data,{checkCRC:true})}
  catch {reject('Invalid PNG pixel data.')}
}
export function validateRaster(src) {
  const key=createHash('sha256').update(src).digest('hex')
  if(known.has(key))return
  const data=raster(src)
  if(data.subarray(0,8).equals(signature))png(data)
  else {
    if(data.length<24 || /^data:image\/png;/i.test(src))reject('Invalid or truncated raster file.')
    // First encounter only. Isolate native decoding so malformed art cannot take down the revision owner.
    const result=spawnSync(process.execPath,['--input-type=commonjs','-e',
      "const fs=require('node:fs');require('@napi-rs/canvas').loadImage(fs.readFileSync(0)).then(i=>{if(i.width>0&&i.height>0&&i.width*i.height<=33554432)process.stdout.write('ok')}).catch(()=>process.exitCode=1)"],
      {cwd:fileURLToPath(new URL('.',import.meta.url)),input:data,windowsHide:true,timeout:8000,maxBuffer:8192})
    if(result.status!==0||result.stdout?.toString()!=='ok')reject('Unreadable image or over 32 megapixels. Try an exported PNG.')
  }
  if(known.size>=1024)known.delete(known.values().next().value)
  known.add(key)
}
export async function loadRaster(src) {
  const data=raster(src)
  if(!data.subarray(0,8).equals(signature)){
    validateRaster(src)
    return loadImage(data)
  }
  const {width,height,data:pixels}=png(data)
  const canvas=createCanvas(width,height)
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(width,height)
  image.data.set(pixels)
  ctx.putImageData(image,0,0)
  return canvas
}

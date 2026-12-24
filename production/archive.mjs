// A portable project is a ZIP of regular files. Never extract paths from a
// supplied archive. Callers read named entries from memory and validate IDs.
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib"
import { createHash } from "node:crypto"

export const sha = bytes => createHash("sha256").update(bytes).digest("hex")
const MAX = 512 * 1024 * 1024
function check(v) { if (!v) throw Error("ZIP is incomplete, unsafe, too large or incompatible") }
function valid(name) {
  check(/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(name) &&
    name.split("/").every(part => !part.startsWith(".") && !part.endsWith(".")) && name.length < 200)
}
function block(...fields) {
  const buf = Buffer.alloc(fields.reduce((n, x) => n + (Array.isArray(x) ? 4 : 2), 0))
  let i = 0
  for (const field of fields) i = Array.isArray(field) ? buf.writeUInt32LE(field[0], i) : buf.writeUInt16LE(field, i)
  return buf
}
export function zip(files) {
  const stream = [], index = []
  let at = 0, total = 0
  check(files.size > 0 && files.size <= 10000)
  for (const [name, raw] of files) {
    valid(name)
    const file = Buffer.from(name)
    total += raw.length
    check(Buffer.isBuffer(raw) && total <= MAX)
    const packed = deflateRawSync(raw, {level: 3})
    const meta = block(20, 0, 8, 0, 33, [crc32(raw)], [packed.length], [raw.length], file.length, 0)
    const header = Buffer.concat([block([0x04034b50]), meta, file])
    stream.push(header, packed)
    index.push(block([0x02014b50], 20), meta, block(0, 0, 0, [0], [at]), file)
    at += header.length + packed.length
  }
  const entries = Buffer.concat(index)
  const data = Buffer.concat([...stream, entries, block([0x06054b50], 0, 0, files.size, files.size, [entries.length], [at], 0)])
  check(data.length <= MAX)
  return data
}

export function unzip(data) {
  const result = new Map()
  check(data.length >= 22 && data.length <= MAX)
  const u16 = i => data.readUInt16LE(i)
  const u32 = i => data.readUInt32LE(i)
  const end = data.length - 22
  const count = u16(end + 10), first = u32(end + 16)
  check(u32(end) === 0x06054b50 && u32(end+4) === 0 && !u16(end+20) &&
    count > 0 && count <= 10000 && count === u16(end + 8) && first + u32(end+12) === end)
  let i = first, total = 0, offset = 0
  for (let n = 0; n < count; n++) {
    check(i+46 <= end && u32(i) === 0x02014b50)
    const len = u16(i+28), packed = u32(i+20), size = u32(i+24), method = u16(i+10)
    const metaOffset = u32(i+42)
    const name = data.toString("utf8",i+46,i+46+len)
    valid(name)
    check(!result.has(name) && metaOffset === offset && u32(offset) === 0x04034b50 &&
      !u16(i+8) && [0,8].includes(method) && u16(offset+28) === 0 &&
      data.subarray(i+6,i+32).equals(data.subarray(offset+4,offset+30)) &&
      data.toString("utf8",offset+30,offset+30+len) === name)
    total += size
    offset += 30+len
    check(total <= MAX && offset+packed <= first)
    const chunk = data.subarray(offset,offset+packed)
    const raw = method === 0 ? chunk : inflateRawSync(chunk, {maxOutputLength: Math.max(1,size)})
    check(raw.length === size && u32(i+16) === crc32(raw))
    result.set(name,raw)
    offset += packed
    i += 46+len+u16(i+30)+u16(i+32)
  }
  check(i === end && offset === first)
  return result
}

// Checks icon.png: 512 by 512, a whole and ordinary PNG, and nothing in it but the picture. Read by check.mjs.
// It is a stranger's file, so nothing is unpacked further than a picture of this size can be.
import { crc32, inflateSync } from 'node:zlib'

export const SIDE = 512
const MAGIC = Buffer.from('89504e470d0a1a0a', 'hex')
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }                          // by color type
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }
// What may stand in it, and how long each may be. Text, dates, camera data, color profiles and animation may not.
const LENGTHS = { IHDR: n => n === 13, PLTE: n => n > 0 && n <= 768 && n % 3 === 0, tRNS: n => n > 0 && n <= 256, IDAT: () => true, IEND: n => n === 0,
  sRGB: n => n === 1, gAMA: n => n === 4, cHRM: n => n === 32, pHYs: n => n === 9, sBIT: n => n > 0 && n <= 4, bKGD: n => n > 0 && n <= 6 }
const SRGB = Buffer.from([31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000].flatMap(n => [0, n >> 16, n >> 8 & 255, n & 255]))   // the usual ones
const STRIP = 'Save it again without metadata, for example with: oxipng --strip all icon.png'

/** bytes: the file. say: takes each problem. */
export function checkPng(bytes, say) {
  if (!bytes.subarray(0, 8).equals(MAGIC)) return say('is not a PNG.')
  const data = [], seen = []
  let at = 8, head, palette = 0
  while (seen.at(-1) !== 'IEND') {
    if (at + 12 > bytes.length) return say('is cut short.')
    const long = bytes.readUInt32BE(at), type = bytes.toString('latin1', at + 4, at + 8), end = at + 8 + long
    if (!/^[A-Za-z]{4}$/.test(type) || end + 4 > bytes.length) return say('is damaged.')
    if (!Object.hasOwn(LENGTHS, type)) return say(`has a part called ${type}, which we don't take. ${STRIP}`)
    if (!LENGTHS[type](long) || crc32(bytes.subarray(at + 4, end)) !== bytes.readUInt32BE(end)) return say(`is damaged: its ${type} part is wrong.`)
    if (!seen.length !== (type === 'IHDR')) return say('is damaged: its parts are out of order.')
    if (type === 'IDAT' ? seen.includes('IDAT') && seen.at(-1) !== 'IDAT' : seen.includes(type)) return say(`is damaged: its ${type} part comes twice.`)
    if (type === 'IHDR') head = bytes.subarray(at + 8, end)
    if (type === 'PLTE') palette = long
    if (type === 'gAMA' && bytes.readUInt32BE(at + 8) !== 45455) return say(`has a gamma of its own. ${STRIP}`)   // it would look different from one viewer to the next
    if (type === 'cHRM' && !bytes.subarray(at + 8, end).equals(SRGB)) return say(`has colors of its own. ${STRIP}`)
    if (type === 'tRNS' && !(bytes[25] === 3 ? long <= palette / 3 : long === { 0: 2, 2: 6 }[bytes[25]])) return say('is damaged: its tRNS part is wrong.')
    if (data.length && type !== 'IDAT' && type !== 'IEND') return say('is damaged: its parts are out of order.')
    if (type === 'IDAT') data.push(bytes.subarray(at + 8, end))
    seen.push(type); at = end + 4
  }
  if (at !== bytes.length) say(`has ${bytes.length - at} bytes after its end. ${STRIP}`)

  const wide = head.readUInt32BE(0), high = head.readUInt32BE(4), [depth, color, packing, filter, interlaced] = head.subarray(8)
  if (wide !== SIDE || high !== SIDE) return say(`is ${wide} by ${high}. It must be ${SIDE} by ${SIDE}.`)
  if (!DEPTHS[color]?.includes(depth) || packing || filter || interlaced > 1) return say('is damaged: its header is wrong.')
  if (interlaced) return say('is interlaced. Save it without that.')
  if ((color === 3) !== seen.includes('PLTE') || (color === 3 && palette > 3 << depth)) return say('is damaged: its palette is wrong.')
  const row = 1 + Math.ceil(SIDE * CHANNELS[color] * depth / 8), whole = row * SIDE, packed = Buffer.concat(data)
  let out
  try { out = inflateSync(packed, { maxOutputLength: whole + 1, info: true }) } catch { return say('is damaged: its picture can\'t be unpacked.') }
  if (out.buffer.length !== whole) return say('is damaged: its picture is not the size it says.')
  if (out.engine.bytesWritten !== packed.length) return say(`has something behind its picture. ${STRIP}`)
  for (let i = 0; i < whole; i += row) if (out.buffer[i] > 4) return say('is damaged: its picture is wrong.')
}

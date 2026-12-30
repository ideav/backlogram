import { crc32, inflateRawSync } from 'node:zlib'

export const limit = 1024 * 1024
export class ExchangeError extends Error {}
export function ensure(valid, message = 'Проверьте формат CommerceML.') {
  if (!valid) throw new ExchangeError(message)
}

// Names are only keys in memory. Never resolve them on disk or fetch them by URL.
export function filename(value) {
  const name = value.normalize('NFC').replaceAll('\\', '/')
  ensure(name.length <= 255 && name.split('/').every(part => /^[\p{L}\d_-][\p{L}\d_. -]{0,127}$/u.test(part)),
    'Проверьте имя файла обмена.')
  return name
}

export function jpeg(data) {
  ensure(data.length <= limit && data.subarray(0, 3).toString('hex') === 'ffd8ff'
    && data.subarray(-2).toString('hex') === 'ffd9', 'Ожидается JPEG до 1 МиБ.')
  return data
}

function directory(data) {
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (data.readUInt32LE(i) === 0x06054b50 && i + 22 + data.readUInt16LE(i + 20) === data.length) return i
  }
  return -1
}

export function completeZip(data) {
  return directory(data) !== -1
}

// Classic single-disk ZIP. Check the directory and local headers and bound the
// actual output of zlib independently of sizes supplied by the sender.
export function unpack(data, budget) {
  const end = directory(data)
  ensure(end >= 0 && data.readUInt32LE(end + 4) === 0)
  const count = data.readUInt16LE(end + 10)
  let at = data.readUInt32LE(end + 16)
  const start = at
  ensure(count > 0 && count <= 256 && count === data.readUInt16LE(end + 8)
    && start + data.readUInt32LE(end + 12) === end)
  const entries = new Map()
  const offsets = new Set()
  for (let i = 0; i < count; i++) {
    ensure(at + 46 <= end && data.readUInt32LE(at) === 0x02014b50)
    const flags = data.readUInt16LE(at + 8)
    const method = data.readUInt16LE(at + 10)
    const crc = data.readUInt32LE(at + 16)
    const packed = data.readUInt32LE(at + 20)
    const size = data.readUInt32LE(at + 24)
    const length = data.readUInt16LE(at + 28)
    const local = data.readUInt32LE(at + 42)
    const kind = data.readUInt16LE(at + 40) >>> 12
    ensure(!(flags & ~0x080e) && (method === 0 || method === 8) && data.readUInt16LE(at + 34) === 0)
    ensure(local + 30 <= start && !offsets.has(local) && data.readUInt32LE(local) === 0x04034b50
      && flags === data.readUInt16LE(local + 6) && method === data.readUInt16LE(local + 8)
      && length === data.readUInt16LE(local + 26))
    offsets.add(local)
    const raw = data.subarray(at + 46, at + 46 + length)
    ensure(raw.equals(data.subarray(local + 30, local + 30 + length)))
    const pos = local + 30 + length + data.readUInt16LE(local + 28)
    ensure(pos + packed <= start && size <= budget, 'Превышен размер распаковки ZIP.')
    at += 46 + length + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
    ensure(at <= end)
    const path = new TextDecoder(flags & 0x800 ? 'utf-8' : 'ibm866', { fatal: true }).decode(raw)
    if (path.endsWith('/')) {
      filename(path.slice(0, -1))
      ensure(!size && (!kind || kind === 4))
      continue
    }
    const name = filename(path)
    ensure((!kind || kind === 8) && !entries.has(name) && size && /\.(xml|jpe?g)$/i.test(name))
    const input = data.subarray(pos, pos + packed)
    const bytes = method ? inflateRawSync(input, { maxOutputLength: size }) : input
    ensure(bytes.length === size && crc32(bytes) === crc)
    entries.set(name, bytes)
    budget -= size
  }
  ensure(at === end && entries.size)
  return entries
}

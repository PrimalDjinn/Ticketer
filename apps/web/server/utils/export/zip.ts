/**
 * A small ZIP writer for workspace exports (server/utils/export/archive.ts): no dependencies, Web APIs only, so it runs
 * on Node and Workers alike. Each entry is built whole in memory (an NDJSON part or one stored file) with its CRC and
 * sizes known before its header is written, so no data descriptors are needed. Entries are STORE (method 0) or DEFLATE
 * (method 8, through `CompressionStream('deflate-raw')`). Offsets past 4 GiB and more than 65,535 entries use ZIP64
 * records in the central directory and at the end, so large workspaces still open everywhere.
 *
 * The writer itself is stateless: callers keep the list of `ZipRecord`s and the running offset between steps, write
 * `entryBytes(...)` as they go, and `centralDirectory(...)` once at the end.
 */

const encoder = new TextEncoder()
const MAX32 = 0xffffffff
const MAX16 = 0xffff

let crcTable: Uint32Array | undefined

function table() {
  if (crcTable) return crcTable
  crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcTable[n] = c >>> 0
  }
  return crcTable
}

/** CRC-32 (IEEE), as ZIP uses it. Pass the previous result as `crc` to continue over more bytes. */
export function crc32(data: Uint8Array, crc = 0) {
  const t = table()
  let c = (crc ^ MAX32) >>> 0
  for (let i = 0; i < data.length; i++) c = t[(c ^ data[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ MAX32) >>> 0
}

/** Raw DEFLATE (no zlib header), as ZIP method 8 stores it. */
export async function deflateRaw(data: Uint8Array) {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** What the central directory needs to know about an entry already written. */
export interface ZipRecord {
  name: string
  method: 0 | 8
  crc: number
  compressedSize: number
  size: number
  /** Where the entry's local header starts in the archive. */
  offset: number
  dosTime: number
  dosDate: number
}

/** MS-DOS date and time (UTC; ZIP has no zone), the format ZIP headers use. */
export function dosDateTime(date: Date) {
  const year = Math.max(1980, date.getUTCFullYear())
  return {
    dosTime: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2),
    dosDate: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  }
}

/** Entry names: forward slashes, no leading slash, no `..`, at most 65,535 bytes. */
export function safeEntryName(name: string) {
  const clean = name
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/')
  if (!clean) throw new Error('A ZIP entry needs a name')
  if (encoder.encode(clean).length > MAX16) throw new Error('ZIP entry name too long')
  return clean
}

class Bytes {
  readonly view: DataView
  readonly bytes: Uint8Array
  private at = 0
  constructor(length: number) {
    this.bytes = new Uint8Array(length)
    this.view = new DataView(this.bytes.buffer)
  }
  u16(value: number) {
    this.view.setUint16(this.at, value, true)
    this.at += 2
    return this
  }
  u32(value: number) {
    this.view.setUint32(this.at, value >>> 0, true)
    this.at += 4
    return this
  }
  u64(value: number) {
    this.view.setBigUint64(this.at, BigInt(value), true)
    this.at += 8
    return this
  }
  raw(data: Uint8Array) {
    this.bytes.set(data, this.at)
    this.at += data.length
    return this
  }
}

const MADE_BY = (3 << 8) | 45

/** UTF-8 names (general purpose flag bit 11). */
const FLAGS = 0x0800

/**
 * One entry, ready to append at `offset`: its local header followed by its data. Compresses with DEFLATE when asked and
 * when that makes it smaller; otherwise stores it.
 */
export async function entryBytes(
  name: string,
  data: Uint8Array,
  options: { offset: number; date: Date; compress?: boolean },
): Promise<{ bytes: Uint8Array; record: ZipRecord }> {
  const entryName = safeEntryName(name)
  const nameBytes = encoder.encode(entryName)
  if (data.length >= MAX32) throw new Error(`${entryName} is too large for one ZIP entry`)
  const crc = crc32(data)
  let method: 0 | 8 = 0
  let body = data
  if (options.compress && data.length > 64) {
    const deflated = await deflateRaw(data)
    if (deflated.length < data.length) {
      method = 8
      body = deflated
    }
  }
  const { dosTime, dosDate } = dosDateTime(options.date)
  const out = new Bytes(30 + nameBytes.length + body.length)
  out
    .u32(0x04034b50)
    .u16(20)
    .u16(FLAGS)
    .u16(method)
    .u16(dosTime)
    .u16(dosDate)
    .u32(crc)
    .u32(body.length)
    .u32(data.length)
    .u16(nameBytes.length)
    .u16(0)
    .raw(nameBytes)
    .raw(body)
  return {
    bytes: out.bytes,
    record: {
      name: entryName,
      method,
      crc,
      compressedSize: body.length,
      size: data.length,
      offset: options.offset,
      dosTime,
      dosDate,
    },
  }
}

/**
 * The central directory and end records for `records`, to append at `offset` (the archive's length so far). ZIP64
 * records are added when needed, or always with `forceZip64` (for tests).
 */
export function centralDirectory(records: ZipRecord[], offset: number, options: { forceZip64?: boolean } = {}) {
  const parts: Uint8Array[] = []
  let size = 0
  for (const r of records) {
    const nameBytes = encoder.encode(r.name)
    const zip64 = options.forceZip64 || r.offset >= MAX32
    const extra = zip64 ? 12 : 0
    const out = new Bytes(46 + nameBytes.length + extra)
    out
      .u32(0x02014b50)
      // Made by: Unix, spec 4.5, so unzip tools take the UTF-8 names as they are (MS-DOS would mean code page 437).
      .u16(MADE_BY)
      .u16(zip64 ? 45 : 20)
      .u16(FLAGS)
      .u16(r.method)
      .u16(r.dosTime)
      .u16(r.dosDate)
      .u32(r.crc)
      .u32(r.compressedSize)
      .u32(r.size)
      .u16(nameBytes.length)
      .u16(extra)
      .u16(0)
      .u16(0)
      .u16(0)
      // External attributes: a regular file, rw-r--r--.
      .u32(0o100644 << 16)
      .u32(zip64 ? MAX32 : r.offset)
      .raw(nameBytes)
    // ZIP64 extended information: only the fields set to 0xFFFFFFFF above, here the local header offset.
    if (zip64) out.u16(0x0001).u16(8).u64(r.offset)
    parts.push(out.bytes)
    size += out.bytes.length
  }
  const needs64 = options.forceZip64 || records.length >= MAX16 || size >= MAX32 || offset >= MAX32
  if (needs64) {
    const zip64End = offset + size
    parts.push(
      new Bytes(56)
        .u32(0x06064b50)
        .u64(44)
        .u16(MADE_BY)
        .u16(45)
        .u32(0)
        .u32(0)
        .u64(records.length)
        .u64(records.length)
        .u64(size)
        .u64(offset).bytes,
      new Bytes(20).u32(0x07064b50).u32(0).u64(zip64End).u32(1).bytes,
    )
  }
  parts.push(
    new Bytes(22)
      .u32(0x06054b50)
      .u16(0)
      .u16(0)
      .u16(needs64 ? MAX16 : records.length)
      .u16(needs64 ? MAX16 : records.length)
      .u32(needs64 ? MAX32 : size)
      .u32(needs64 ? MAX32 : offset)
      .u16(0).bytes,
  )
  return concatBytes(parts)
}

export function concatBytes(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

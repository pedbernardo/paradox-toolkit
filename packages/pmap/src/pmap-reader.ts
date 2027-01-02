import { BinaryReaderError, ParseError, createBinaryReader, utf8 } from '@paradoxlab/utils'
import type { BinaryReader } from '@paradoxlab/utils'
import { checkRead } from './pmap-check.js'
import { crc32 } from './pmap-checksum.js'
import {
  CHECKSUM_BYTES,
  CHUNK_AREA,
  CHUNK_ENTRY_BYTES,
  CHUNK_MASK,
  CHUNK_SHIFT,
  FLOOR_MAX,
  HEADER_BYTES,
  MAGIC,
  MAX_BYTES,
  PMAP_CHUNK_SIZE,
  PMAP_VERSION,
  PRESENCE_BYTES,
  REPEATABLE,
  SECTION_ENTRY_BYTES,
  Section
} from './pmap-config.js'
import { noneContained, readContained } from './pmap-contained.js'
import { readHouses } from './pmap-houses.js'
import { checkLanguages, readLanguage, withLanguages } from './pmap-languages.js'
import type { ReadLanguage } from './pmap-languages.js'
import { MARKS, emptyMarkLists, readMarks } from './pmap-marks.js'
import { readNpcs } from './pmap-npcs.js'
import { readSpawns } from './pmap-spawns.js'
import type {
  PmapItems,
  PmapMap,
  PmapProperties,
  PmapReadOptions,
  PmapTiles,
  PmapTown
} from './types.js'

const CHUNK_POSITION_MAX = (1 << (16 - CHUNK_SHIFT)) - 1
const KNOWN: ReadonlySet<string> = new Set(Object.values(Section))

type StoredSection = {
  readonly tag: string
  readonly bytes: Uint8Array
  /** Bytes it takes uncompressed. */
  readonly size: number
}

type Directory = {
  readonly chunks: PmapMap['chunks']
  /** Items before each chunk, one more entry than chunks. */
  readonly itemStart: Uint32Array
  readonly perBlock: number
}

/**
 * Reads a map whole. Everything is checked: a truncated, altered or oversized file is an error, and
 * nothing is allocated for a size that the file could not hold. So is a section this version does
 * not know: a map read without it would lose it when written back.
 */
export async function readPmap(bytes: Uint8Array, options: PmapReadOptions): Promise<PmapMap> {
  const { properties, sections } = readTable(bytes, options.maxBytes ?? MAX_BYTES)
  const open = async <T>(section: StoredSection, decode: (reader: BinaryReader) => T) =>
    decodeSection(section, await inflated(section, options), decode)

  const info = await open(only(sections, Section.Info), readInfo)
  const directory = await open(only(sections, Section.Chunks), readChunks)
  const { chunks, itemStart, perBlock } = directory
  const blocks = sections.filter(({ tag }) => tag === Section.Tiles)
  if (blocks.length !== Math.ceil(chunks.count / perBlock))
    throw new ParseError(`Invalid .pmap: ${blocks.length} tile blocks for ${chunks.count} chunks`)

  const tileCount = chunks.tileStart[chunks.count]!
  const itemCount = itemStart[chunks.count]!
  const blockBytes = blocks.reduce((sum, { size }) => sum + size, 0)
  if (blockBytes < chunks.count * PRESENCE_BYTES + (tileCount + itemCount) * 2)
    throw new ParseError('Invalid .pmap: it announces more tiles and items than it holds')
  const tiles: PmapTiles = {
    count: tileCount,
    x: new Uint16Array(tileCount),
    y: new Uint16Array(tileCount),
    z: new Uint8Array(tileCount),
    flags: new Uint32Array(tileCount),
    itemStart: new Uint32Array(tileCount + 1)
  }
  const items: PmapItems = {
    count: itemCount,
    sid: new Uint16Array(itemCount),
    amount: new Uint8Array(itemCount)
  }
  for (const [index, block] of blocks.entries()) {
    const first = index * perBlock
    const end = Math.min(first + perBlock, chunks.count)
    await open(block, (reader) => readTiles(reader, directory, first, end, tiles, items))
  }
  const towns = await open(only(sections, Section.Towns), readTowns)
  const openAny = async <T>(tag: string, none: T, decode: (reader: BinaryReader) => T) => {
    const section = sections.find((stored) => stored.tag === tag)
    return section === undefined ? none : open(section, decode)
  }
  const contained = await openAny(Section.Contained, noneContained(), (reader) =>
    readContained(reader, itemCount)
  )
  const houses = await openAny(Section.Houses, [], (reader) => readHouses(reader, tileCount))
  const marks = emptyMarkLists()
  for (const spec of MARKS)
    await openAny(spec.tag, undefined, (reader) =>
      readMarks(reader, spec, marks, itemCount + contained.count)
    )
  const languages: ReadLanguage[] = []
  for (const section of sections)
    if (section.tag === Section.Language) languages.push(await open(section, readLanguage))

  const { texts, descriptions } = marks
  const map: PmapMap = {
    ...properties,
    ...info,
    chunks,
    tiles,
    items,
    contained,
    spawns: await openAny(Section.Spawns, [], readSpawns),
    npcs: await openAny(Section.Npcs, [], readNpcs),
    ...marks,
    ...withLanguages({ texts, descriptions, towns, houses }, languages)
  }
  checkRead(() => checkLanguages(map))
  return map
}

function readTable(
  bytes: Uint8Array,
  maxBytes: number
): { properties: Omit<PmapProperties, 'language' | 'description'>; sections: StoredSection[] } {
  const reader = createBinaryReader(bytes, { text: utf8 })
  if (bytes.length < HEADER_BYTES || reader.str(MAGIC.length) !== MAGIC)
    throw new ParseError('Not a .pmap file')
  const version = reader.u16()
  if (version !== PMAP_VERSION)
    throw new ParseError(`.pmap version ${version} is not supported (expected ${PMAP_VERSION})`)
  reader.u16() // reserved
  const lineage = { otbMajor: reader.u32(), otbMinor: reader.u32() }
  const properties = { lineage, width: reader.u16(), height: reader.u16() }
  const count = reader.u32()
  const tableEnd = HEADER_BYTES + count * SECTION_ENTRY_BYTES
  let at = tableEnd + CHECKSUM_BYTES
  if (at > bytes.length) throw new ParseError('Invalid .pmap: it ends before its sections')

  const entries = Array.from({ length: count }, () => ({
    tag: reader.str(4),
    stored: reader.u32(),
    size: reader.u32()
  }))
  if (reader.u32() !== crc32(bytes.subarray(0, tableEnd)))
    throw new ParseError('Invalid .pmap: its header is damaged')
  const total = entries.reduce((sum, { size }) => sum + size, 0)
  if (total > maxBytes)
    throw new ParseError(
      `This .pmap takes ${total} bytes uncompressed, over the ${maxBytes} allowed`
    )
  const sections = entries.map(({ tag, stored, size }) => {
    at += stored
    return { tag, bytes: bytes.subarray(at - stored, at), size }
  })
  if (at !== bytes.length)
    throw new ParseError(`Invalid .pmap: ${bytes.length} bytes where ${at} were announced`)
  checkTags(sections)
  return { properties, sections }
}

function checkTags(sections: readonly StoredSection[]): void {
  const seen = new Set<string>()
  for (const { tag } of sections) {
    if (!KNOWN.has(tag)) throw new ParseError(`Invalid .pmap: no section is called ${tag}`)
    if (seen.has(tag) && !REPEATABLE.has(tag))
      throw new ParseError(`Invalid .pmap: it has more than one ${tag} section`)
    seen.add(tag)
  }
}

function only(sections: readonly StoredSection[], tag: string): StoredSection {
  const found = sections.find((section) => section.tag === tag)
  if (found === undefined) throw new ParseError(`Invalid .pmap: it needs a ${tag} section`)
  return found
}

async function inflated(
  { tag, bytes, size }: StoredSection,
  { inflate }: PmapReadOptions
): Promise<Uint8Array> {
  let raw: Uint8Array
  try {
    raw = await inflate(bytes, size)
  } catch (error) {
    throw new ParseError(`Invalid .pmap: section ${tag} is damaged (${String(error)})`)
  }
  if (raw.length !== size)
    throw new ParseError(`Invalid .pmap: section ${tag} has ${raw.length} bytes, not ${size}`)
  return raw
}

function decodeSection<T>(
  { tag }: StoredSection,
  raw: Uint8Array,
  decode: (reader: BinaryReader) => T
): T {
  const reader = createBinaryReader(raw, { text: utf8 })
  try {
    const value = decode(reader)
    if (!reader.isEOF) throw new ParseError(`Invalid .pmap: section ${tag} has bytes left over`)
    return value
  } catch (error) {
    if (error instanceof BinaryReaderError)
      throw new ParseError(`Invalid .pmap: section ${tag} ends early`)
    throw error
  }
}

const readInfo = (reader: BinaryReader): Pick<PmapMap, 'language' | 'description'> => ({
  language: reader.str(reader.u16()),
  description: reader.str(reader.u16())
})

function readChunks(reader: BinaryReader): Directory {
  const count = reader.u32()
  const perBlock = reader.u32()
  if (perBlock === 0) throw new ParseError('Invalid .pmap: blocks without chunks')
  if (reader.byteLength - reader.offset !== count * CHUNK_ENTRY_BYTES)
    throw new ParseError(`Invalid .pmap: it does not list the ${count} chunks it announces`)
  const chunks = {
    count,
    x: new Uint16Array(count),
    y: new Uint16Array(count),
    z: new Uint8Array(count),
    tileStart: new Uint32Array(count + 1)
  }
  const itemStart = new Uint32Array(count + 1)
  let last = -1
  let items = 0
  for (let c = 0; c < count; c++) {
    const x = (chunks.x[c] = reader.u16())
    const y = (chunks.y[c] = reader.u16())
    const z = (chunks.z[c] = reader.u8())
    const tiles = reader.u16()
    items += reader.u32()
    const place = (z * (CHUNK_POSITION_MAX + 1) + y) * (CHUNK_POSITION_MAX + 1) + x
    const isOnMap = x <= CHUNK_POSITION_MAX && y <= CHUNK_POSITION_MAX && z <= FLOOR_MAX
    if (!isOnMap || place <= last)
      throw new ParseError(`Invalid .pmap: chunk ${x},${y},${z} is off the map or out of order`)
    if (tiles < 1 || tiles > CHUNK_AREA || items > 0xffff_ffff)
      throw new ParseError(`Invalid .pmap: chunk ${x},${y},${z} announces ${tiles} tiles`)
    last = place
    chunks.tileStart[c + 1] = chunks.tileStart[c]! + tiles
    itemStart[c + 1] = items
  }
  return { chunks, itemStart, perBlock }
}

/** Fills the tiles and items of chunks `first` to `end - 1`. */
function readTiles(
  reader: BinaryReader,
  { chunks, itemStart }: Directory,
  first: number,
  end: number,
  tiles: PmapTiles,
  items: PmapItems
): void {
  let t = chunks.tileStart[first]!
  for (let c = first; c < end; c++) {
    const present = reader.bytes(PRESENCE_BYTES)
    const chunkEnd = chunks.tileStart[c + 1]!
    for (let cell = 0; cell < CHUNK_AREA; cell++) {
      if ((present[cell >> 3]! & (1 << (cell & 7))) === 0) continue
      if (t === chunkEnd) throw wrongCount('tiles', c)
      tiles.x[t] = chunks.x[c]! * PMAP_CHUNK_SIZE + (cell & CHUNK_MASK)
      tiles.y[t] = chunks.y[c]! * PMAP_CHUNK_SIZE + (cell >> CHUNK_SHIFT)
      tiles.z[t] = chunks.z[c]!
      t++
    }
    if (t !== chunkEnd) throw wrongCount('tiles', c)
  }

  let i = itemStart[first]!
  for (let c = first; c < end; c++) {
    for (let tile = chunks.tileStart[c]!; tile < chunks.tileStart[c + 1]!; tile++) {
      i += reader.u16()
      tiles.itemStart[tile + 1] = i
    }
    if (i !== itemStart[c + 1]) throw wrongCount('items', c)
  }
  for (let item = itemStart[first]!; item < i; item++) items.sid[item] = reader.u16()

  const tileFrom = chunks.tileStart[first]!
  const flagged = readIndexes(reader, t - tileFrom)
  for (const at of flagged) tiles.flags[tileFrom + at] = reader.u32()
  const itemFrom = itemStart[first]!
  const counted = readIndexes(reader, i - itemFrom)
  for (const at of counted) items.amount[itemFrom + at] = reader.u8()
}

const wrongCount = (what: string, chunk: number): ParseError =>
  new ParseError(`Invalid .pmap: chunk ${chunk} does not have the ${what} it announces`)

/** Indexes below `limit`, each greater than the one before. */
function readIndexes(reader: BinaryReader, limit: number): Uint32Array {
  const count = reader.u32()
  if (count > limit) throw new ParseError(`Invalid .pmap: ${count} values for ${limit} places`)
  const indexes = new Uint32Array(count)
  let last = -1
  for (let n = 0; n < count; n++) {
    const index = reader.u32()
    if (index <= last || index >= limit)
      throw new ParseError(`Invalid .pmap: index ${index} is out of order or over ${limit}`)
    indexes[n] = last = index
  }
  return indexes
}

function readTowns(reader: BinaryReader): PmapTown[] {
  const count = reader.u32()
  const towns: PmapTown[] = []
  for (let n = 0; n < count; n++) {
    const id = reader.u32()
    const [x, y, z] = [reader.u16(), reader.u16(), reader.u8()]
    if (z > FLOOR_MAX) throw new ParseError(`Invalid .pmap: town ${id} is on floor ${z}`)
    towns.push({ id, name: reader.str(reader.u16()), x, y, z })
  }
  return towns
}

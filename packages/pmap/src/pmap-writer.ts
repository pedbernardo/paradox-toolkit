import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import { checkInteger, checkPosition, checkString } from './pmap-check.js'
import { crc32 } from './pmap-checksum.js'
import {
  CHUNKS_PER_BLOCK,
  CHUNK_AREA,
  CHUNK_MASK,
  CHUNK_SHIFT,
  MAGIC,
  PMAP_VERSION,
  POSITION_MAX,
  PRESENCE_BYTES,
  Section,
  U32_MAX
} from './pmap-config.js'
import { checkContained, encodeContained } from './pmap-contained.js'
import { checkHouses, encodeHouses } from './pmap-houses.js'
import { checkLanguages, encodeLanguages } from './pmap-languages.js'
import { MARKS, checkMarks, encodeMarks } from './pmap-marks.js'
import { checkNpcs, encodeNpcs } from './pmap-npcs.js'
import { checkSpawns, encodeSpawns } from './pmap-spawns.js'
import type { PmapMap, PmapWriteOptions } from './types.js'

const ITEMS_PER_TILE_MAX = 0xffff

type RawSection = { readonly tag: string; readonly bytes: Uint8Array }

/**
 * Writes a map: a header, a table of sections, and the sections, each compressed on its own. The
 * bytes before compression depend on the map alone.
 */
export async function writePmap(map: PmapMap, options: PmapWriteOptions): Promise<Uint8Array> {
  const perBlock = options.chunksPerBlock ?? CHUNKS_PER_BLOCK
  if (!Number.isInteger(perBlock) || perBlock < 1)
    throw new RangeError(`chunksPerBlock must be a positive integer, got ${perBlock}`)
  checkProperties(map)
  checkOrder(map)
  const itemCount = map.items.count + map.contained.count
  checkContained(map.contained, map.items.count)
  checkHouses(map.houses, map.tiles.count)
  checkSpawns(map.spawns)
  checkNpcs(map.npcs)
  for (const spec of MARKS) checkMarks(map, spec, itemCount)
  checkLanguages(map)
  const sections = sectionsOf(map, perBlock)

  const stored: Uint8Array[] = []
  for (const { bytes } of sections) stored.push(await options.deflate(bytes))

  const head = createBinaryWriter()
  head.bytes(utf8.encode(MAGIC))
  head.u16(PMAP_VERSION)
  head.u16(0) // reserved
  head.u32(map.lineage.otbMajor)
  head.u32(map.lineage.otbMinor)
  head.u16(map.width)
  head.u16(map.height)
  head.u32(sections.length)
  sections.forEach(({ tag, bytes }, index) => {
    head.bytes(utf8.encode(tag))
    head.u32(stored[index]!.length)
    head.u32(bytes.length)
  })
  const table = head.finish()

  const out = createBinaryWriter()
  out.bytes(table)
  out.u32(crc32(table))
  for (const bytes of stored) out.bytes(bytes)
  return out.finish()
}

function sectionsOf(map: PmapMap, perBlock: number): RawSection[] {
  const sections: RawSection[] = [
    { tag: Section.Info, bytes: encodeInfo(map) },
    { tag: Section.Chunks, bytes: encodeChunks(map, perBlock) }
  ]
  for (let first = 0; first < map.chunks.count; first += perBlock) {
    const end = Math.min(first + perBlock, map.chunks.count)
    sections.push({ tag: Section.Tiles, bytes: encodeTiles(map, first, end) })
  }
  sections.push({ tag: Section.Towns, bytes: encodeTowns(map) })
  // A map without any of the next ones takes no byte for them.
  const addAny = (tag: string, count: number, encode: () => Uint8Array): void => {
    if (count > 0) sections.push({ tag, bytes: encode() })
  }
  addAny(Section.Contained, map.contained.count, () => encodeContained(map.contained))
  addAny(Section.Houses, map.houses.length, () => encodeHouses(map.houses))
  addAny(Section.Spawns, map.spawns.length, () => encodeSpawns(map.spawns))
  addAny(Section.Npcs, map.npcs.length, () => encodeNpcs(map.npcs))
  for (const spec of MARKS) addAny(spec.tag, map[spec.list].length, () => encodeMarks(map, spec))
  for (const bytes of encodeLanguages(map)) sections.push({ tag: Section.Language, bytes })
  return sections
}

function encodeInfo({ language, description }: PmapMap): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.str(language)
  out.str(description)
  return out.finish()
}

/** Every chunk with its tile and item counts, so a reader knows all sizes before the tiles. */
function encodeChunks({ chunks, tiles }: PmapMap, perBlock: number): Uint8Array {
  const out = createBinaryWriter()
  out.u32(chunks.count)
  out.u32(perBlock)
  for (let c = 0; c < chunks.count; c++) {
    const from = chunks.tileStart[c]!
    const to = chunks.tileStart[c + 1]!
    out.u16(chunks.x[c]!)
    out.u16(chunks.y[c]!)
    out.u8(chunks.z[c]!)
    out.u16(to - from)
    out.u32(tiles.itemStart[to]! - tiles.itemStart[from]!)
  }
  return out.finish()
}

/**
 * The tiles of a run of chunks, one field after another: which cells have a tile, items per tile,
 * sids, then flags and amounts as lists of the few that are not 0.
 */
function encodeTiles({ chunks, tiles, items }: PmapMap, first: number, end: number): Uint8Array {
  const out = createBinaryWriter()
  for (let c = first; c < end; c++) {
    const present = new Uint8Array(PRESENCE_BYTES)
    for (let t = chunks.tileStart[c]!; t < chunks.tileStart[c + 1]!; t++) {
      const cell = cellOf(tiles.x[t]!, tiles.y[t]!)
      present[cell >> 3]! |= 1 << (cell & 7)
    }
    out.bytes(present)
  }
  const tileFrom = chunks.tileStart[first]!
  const tileTo = chunks.tileStart[end]!
  const itemFrom = tiles.itemStart[tileFrom]!
  const itemTo = tiles.itemStart[tileTo]!
  for (let t = tileFrom; t < tileTo; t++) out.u16(tiles.itemStart[t + 1]! - tiles.itemStart[t]!)
  for (let i = itemFrom; i < itemTo; i++) out.u16(items.sid[i]!)
  const flagged = othersThanZero(tiles.flags, tileFrom, tileTo)
  out.u32(flagged.length)
  for (const at of flagged) out.u32(at)
  for (const at of flagged) out.u32(tiles.flags[tileFrom + at]!)
  const counted = othersThanZero(items.amount, itemFrom, itemTo)
  out.u32(counted.length)
  for (const at of counted) out.u32(at)
  for (const at of counted) out.u8(items.amount[itemFrom + at]!)
  return out.finish()
}

/** Indexes from `from` on whose value is not 0. */
function othersThanZero(column: Uint8Array | Uint32Array, from: number, to: number): number[] {
  const indexes: number[] = []
  for (let index = from; index < to; index++) if (column[index] !== 0) indexes.push(index - from)
  return indexes
}

function encodeTowns({ towns }: PmapMap): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.u32(towns.length)
  for (const { id, name, x, y, z } of towns) {
    out.u32(id)
    out.u16(x)
    out.u16(y)
    out.u8(z)
    out.str(name)
  }
  return out.finish()
}

const cellOf = (x: number, y: number): number =>
  ((y & CHUNK_MASK) << CHUNK_SHIFT) | (x & CHUNK_MASK)

/** The columns hold only what fits them; these numbers are plain, and would be cut when written. */
function checkProperties({ lineage, width, height, description, towns }: PmapMap): void {
  checkInteger(lineage.otbMajor, U32_MAX, 'otbMajor')
  checkInteger(lineage.otbMinor, U32_MAX, 'otbMinor')
  checkInteger(width, POSITION_MAX, 'width')
  checkInteger(height, POSITION_MAX, 'height')
  checkString(description, 'description of the map')
  for (const town of towns) {
    checkInteger(town.id, U32_MAX, 'town id')
    checkPosition(town, `town ${town.id}`)
    checkString(town.name, `name of town ${town.id}`)
  }
}

/** Refuses columns that are not in the order of the format, which would be written as another map. */
function checkOrder({ chunks, tiles, items }: PmapMap): void {
  const isWhole =
    chunks.tileStart[0] === 0 &&
    chunks.tileStart[chunks.count] === tiles.count &&
    tiles.itemStart[0] === 0 &&
    tiles.itemStart[tiles.count] === items.count
  if (!isWhole) throw new RangeError('Invalid map: its tiles or items do not add up')
  let last = -1
  for (let c = 0; c < chunks.count; c++) {
    const [x, y, z] = [chunks.x[c]!, chunks.y[c]!, chunks.z[c]!]
    const tilesInChunk = chunks.tileStart[c + 1]! - chunks.tileStart[c]!
    if (tilesInChunk < 1 || tilesInChunk > CHUNK_AREA)
      throw new RangeError(`Invalid map: chunk ${c} has ${tilesInChunk} tiles`)
    for (let t = chunks.tileStart[c]!; t < chunks.tileStart[c + 1]!; t++) {
      const [tileX, tileY] = [tiles.x[t]!, tiles.y[t]!]
      const isInside = tileX >> CHUNK_SHIFT === x && tileY >> CHUNK_SHIFT === y && tiles.z[t] === z
      // A number that grows with floor, chunk row, chunk column and cell, in that order.
      const place = ((z * 0x800 + y) * 0x800 + x) * CHUNK_AREA + cellOf(tileX, tileY)
      if (!isInside || place <= last)
        throw new RangeError(`Invalid map: tile ${tileX},${tileY},${tiles.z[t]} is out of order`)
      last = place
      const count = tiles.itemStart[t + 1]! - tiles.itemStart[t]!
      if (count < 0 || count > ITEMS_PER_TILE_MAX)
        throw new RangeError(`Invalid map: tile ${tileX},${tileY},${z} has ${count} items`)
    }
  }
}

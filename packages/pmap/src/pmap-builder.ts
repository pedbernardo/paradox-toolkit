import { checkInteger } from './pmap-check.js'
import {
  CHUNK_AREA,
  CHUNK_MASK,
  CHUNK_SHIFT,
  FLOOR_MAX,
  PMAP_CHUNK_SIZE,
  POSITION_MAX
} from './pmap-config.js'
import { DEPOT_TOWN_MAX } from './pmap-depots.js'
import { orderedSpawns } from './pmap-spawns.js'
import { checkDestination } from './pmap-teleports.js'
import { checkWords } from './pmap-texts.js'
import type {
  PmapBuilder,
  PmapDepot,
  PmapItemMarks,
  PmapMap,
  PmapPosition,
  PmapProperties,
  PmapSpawn,
  PmapTeleport,
  PmapText,
  PmapTown
} from './types.js'

const COLUMNS_PER_ROW = 1 << (16 - CHUNK_SHIFT)
const SID_MAX = 0xffff
const AMOUNT_MAX = 0xff
const TILE_CAPACITY = 1024

type Column = Uint8Array | Uint16Array | Uint32Array | Int32Array

/** A chunk's place in the order of the format: by floor, then row, then column. */
const chunkKey = (x: number, y: number, z: number): number =>
  (z * COLUMNS_PER_ROW + (y >> CHUNK_SHIFT)) * COLUMNS_PER_ROW + (x >> CHUNK_SHIFT)

function grown<T extends Column>(column: T, capacity: number): T {
  const next = new (column.constructor as new (length: number) => T)(capacity)
  next.set(column)
  return next
}

/**
 * Collects a map in columns as its tiles come, then lays them out in the order of the format. That
 * takes one pass over the tiles and one over the cells of the chunks in use, with no sort of the
 * tiles.
 */
export function createPmapBuilder(): PmapBuilder {
  // Tiles and items as they come. Each chunk has a slot, from 0 in order of appearance, with the
  // number of the tile in each of its cells, -1 for none.
  let tileCount = 0
  let flagsOf = new Uint32Array(TILE_CAPACITY)
  let itemStartOf = new Uint32Array(TILE_CAPACITY + 1)
  let itemCount = 0
  let sids = new Uint16Array(TILE_CAPACITY)
  let amounts = new Uint8Array(TILE_CAPACITY)
  const slots = new Map<number, number>()
  const cells: Int32Array[] = []
  const towns: PmapTown[] = []
  const spawns: PmapSpawn[] = []
  // The depots, texts and teleports of each tile that has any, by the items as they come.
  const depotsOf = new Map<number, PmapDepot[]>()
  const textsOf = new Map<number, PmapText[]>()
  const teleportsOf = new Map<number, PmapTeleport[]>()
  let lastKey = -1
  let lastSlot = -1

  return { tile, item, town, spawn, build }

  function tile(x: number, y: number, z: number, flags = 0): void {
    checkInteger(x, POSITION_MAX, 'x')
    checkInteger(y, POSITION_MAX, 'y')
    checkInteger(z, FLOOR_MAX, 'z')
    checkInteger(flags, 0xffff_ffff, 'flags')
    const key = chunkKey(x, y, z)
    if (key !== lastKey) {
      lastSlot = slotFor(key)
      lastKey = key
    }
    const cell = ((y & CHUNK_MASK) << CHUNK_SHIFT) | (x & CHUNK_MASK)
    const tileOf = cells[lastSlot]!
    if (tileOf[cell] !== -1) throw new RangeError(`Tile ${x},${y},${z} was given twice`)
    tileOf[cell] = tileCount
    if (tileCount === flagsOf.length) growTiles()
    flagsOf[tileCount] = flags
    itemStartOf[tileCount] = itemCount
    tileCount++
  }

  function item(sid: number, amount = 0, marks?: PmapItemMarks): void {
    if (tileCount === 0) throw new Error('An item needs a tile: call tile() first')
    checkInteger(sid, SID_MAX, 'sid')
    checkInteger(amount, AMOUNT_MAX, 'amount')
    if (marks?.depot !== undefined) markDepot(marks.depot)
    if (marks?.text !== undefined) markText(marks.text, marks.author ?? '')
    if (marks?.teleport !== undefined) markTeleport(marks.teleport)
    if (itemCount === sids.length) {
      sids = grown(sids, itemCount * 2)
      amounts = grown(amounts, itemCount * 2)
    }
    sids[itemCount] = sid
    amounts[itemCount] = amount
    itemCount++
  }

  /** Has the item about to be added open the depot of a town. */
  function markDepot(ofTown: number): void {
    checkInteger(ofTown, DEPOT_TOWN_MAX, 'town of a depot')
    const depots = depotsOf.get(tileCount - 1) ?? []
    depots.push({ item: itemCount, town: ofTown })
    depotsOf.set(tileCount - 1, depots)
  }

  /** Has something be written on the item about to be added. */
  function markText(text: string, author: string): void {
    checkWords(text, author)
    const texts = textsOf.get(tileCount - 1) ?? []
    texts.push({ item: itemCount, text, author })
    textsOf.set(tileCount - 1, texts)
  }

  /** Has the item about to be added take whoever steps on it somewhere. */
  function markTeleport({ x, y, z }: PmapPosition): void {
    checkDestination({ x, y, z })
    const teleports = teleportsOf.get(tileCount - 1) ?? []
    teleports.push({ item: itemCount, to: { x, y, z } })
    teleportsOf.set(tileCount - 1, teleports)
  }

  function town(added: PmapTown): void {
    towns.push({ ...added })
  }

  function spawn(added: PmapSpawn): void {
    spawns.push({ ...added })
  }

  function slotFor(key: number): number {
    const known = slots.get(key)
    if (known !== undefined) return known
    slots.set(key, cells.length)
    return cells.push(new Int32Array(CHUNK_AREA).fill(-1)) - 1
  }

  function growTiles(): void {
    const capacity = tileCount * 2
    flagsOf = grown(flagsOf, capacity)
    itemStartOf = grown(itemStartOf, capacity + 1)
  }

  function build({ lineage, width, height }: PmapProperties): PmapMap {
    itemStartOf[tileCount] = itemCount
    const keys = [...slots.keys()].sort((a, b) => a - b)
    const chunks = {
      count: keys.length,
      x: Uint16Array.from(keys, (key) => key % COLUMNS_PER_ROW),
      y: Uint16Array.from(keys, (key) => Math.floor(key / COLUMNS_PER_ROW) % COLUMNS_PER_ROW),
      z: Uint8Array.from(keys, (key) => Math.floor(key / (COLUMNS_PER_ROW * COLUMNS_PER_ROW))),
      tileStart: new Uint32Array(keys.length + 1)
    }
    const tiles = {
      count: tileCount,
      x: new Uint16Array(tileCount),
      y: new Uint16Array(tileCount),
      z: new Uint8Array(tileCount),
      flags: new Uint32Array(tileCount),
      itemStart: new Uint32Array(tileCount + 1)
    }
    const items = {
      count: itemCount,
      sid: new Uint16Array(itemCount),
      amount: new Uint8Array(itemCount)
    }
    const depots: PmapDepot[] = []
    const texts: PmapText[] = []
    const teleports: PmapTeleport[] = []
    let t = 0
    let i = 0
    for (let c = 0; c < keys.length; c++) {
      const tileOf = cells[slots.get(keys[c]!)!]!
      for (let cell = 0; cell < CHUNK_AREA; cell++) {
        const from = tileOf[cell]!
        if (from === -1) continue
        tiles.x[t] = chunks.x[c]! * PMAP_CHUNK_SIZE + (cell & CHUNK_MASK)
        tiles.y[t] = chunks.y[c]! * PMAP_CHUNK_SIZE + (cell >> CHUNK_SHIFT)
        tiles.z[t] = chunks.z[c]!
        tiles.flags[t] = flagsOf[from]!
        for (const depot of depotsOf.get(from) ?? [])
          depots.push({ item: depot.item - itemStartOf[from]! + i, town: depot.town })
        for (const text of textsOf.get(from) ?? [])
          texts.push({ ...text, item: text.item - itemStartOf[from]! + i })
        for (const teleport of teleportsOf.get(from) ?? [])
          teleports.push({ ...teleport, item: teleport.item - itemStartOf[from]! + i })
        for (let source = itemStartOf[from]!; source < itemStartOf[from + 1]!; source++, i++) {
          items.sid[i] = sids[source]!
          items.amount[i] = amounts[source]!
        }
        t++
        tiles.itemStart[t] = i
      }
      chunks.tileStart[c + 1] = t
    }
    const places = { towns: [...towns], spawns: orderedSpawns(spawns), depots, texts, teleports }
    return { lineage, width, height, chunks, tiles, items, ...places }
  }
}

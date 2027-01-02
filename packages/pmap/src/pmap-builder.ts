import { checkInteger, lowerBound } from './pmap-check.js'
import {
  CHUNK_AREA,
  CHUNK_MASK,
  CHUNK_SHIFT,
  FLOOR_MAX,
  NESTING_MAX,
  PMAP_CHUNK_SIZE,
  POSITION_MAX
} from './pmap-config.js'
import { checkHouse, checkHouses } from './pmap-houses.js'
import { checkLanguages } from './pmap-languages.js'
import { addMarks, emptyMarkLists } from './pmap-marks.js'
import type { MarkList } from './pmap-marks.js'
import { orderedNpcs } from './pmap-npcs.js'
import { orderedSpawns } from './pmap-spawns.js'
import type {
  PmapBuilder,
  PmapContained,
  PmapHouse,
  PmapHouseProperties,
  PmapItemMarks,
  PmapMap,
  PmapNpc,
  PmapProperties,
  PmapSpawn,
  PmapTown
} from './types.js'

const COLUMNS_PER_ROW = 1 << (16 - CHUNK_SHIFT)
const SID_MAX = 0xffff
const AMOUNT_MAX = 0xff
const TILE_CAPACITY = 1024

type Inside = {
  /** What its container is known as. */
  readonly within: number
  readonly sid: number
  readonly amount: number
  /** How many items deep it is, the one on the tile included. */
  readonly depth: number
}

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
  const houses = new Map<number, PmapHouseProperties>()
  const spawns: PmapSpawn[] = []
  const npcs: PmapNpc[] = []
  // What lies in other items, as it comes. Entry `n` is known as `-1 - n`, and an item of a tile by
  // its number as it came, so one number says which of the two it is.
  const inside: Inside[] = []
  const marks = emptyMarkLists()
  // The few tiles with something to follow into the map: a house, or items others point to.
  let isFollowed = new Uint8Array(TILE_CAPACITY)
  const houseOf = new Map<number, number>()
  const followedOf = new Map<number, Set<number>>()
  let lastKey = -1
  let lastSlot = -1

  return { tile, item, contained, town, house, spawn, npc, build }

  function tile(x: number, y: number, z: number, flags = 0, ofHouse?: number): void {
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
    const tileAt = cells[lastSlot]!
    if (tileAt[cell] !== -1) throw new RangeError(`Tile ${x},${y},${z} was given twice`)
    tileAt[cell] = tileCount
    if (tileCount === flagsOf.length) growTiles()
    flagsOf[tileCount] = flags
    itemStartOf[tileCount] = itemCount
    if (ofHouse !== undefined) {
      houseOf.set(tileCount, ofHouse)
      isFollowed[tileCount] = 1
    }
    tileCount++
  }

  function item(sid: number, amount = 0, itemMarks?: PmapItemMarks): number {
    if (tileCount === 0) throw new Error('An item needs a tile: call tile() first')
    checkInteger(sid, SID_MAX, 'sid')
    checkInteger(amount, AMOUNT_MAX, 'amount')
    if (itemMarks !== undefined && addMarks(marks, itemCount, itemMarks)) follow(itemCount)
    if (itemCount === sids.length) {
      sids = grown(sids, itemCount * 2)
      amounts = grown(amounts, itemCount * 2)
    }
    sids[itemCount] = sid
    amounts[itemCount] = amount
    return itemCount++
  }

  function contained(within: number, sid: number, amount = 0, itemMarks?: PmapItemMarks): number {
    checkInteger(sid, SID_MAX, 'sid')
    checkInteger(amount, AMOUNT_MAX, 'amount')
    const isKnown = Number.isInteger(within) && within < itemCount && within >= -inside.length
    if (!isKnown) throw new RangeError(`No item is known as ${within}`)
    const depth = within < 0 ? inside[-1 - within]!.depth + 1 : 2
    if (depth > NESTING_MAX) throw new RangeError(`An item is nested more than ${NESTING_MAX} deep`)
    const known = -1 - inside.length
    if (itemMarks !== undefined) addMarks(marks, known, itemMarks)
    if (within >= 0) follow(within)
    inside.push({ within, sid, amount, depth })
    return known
  }

  /** Has an item of a tile be found again once the map is laid out. */
  function follow(itemAsItCame: number): void {
    const onTile = tileBefore(itemAsItCame)
    const followed = followedOf.get(onTile) ?? new Set()
    followed.add(itemAsItCame)
    followedOf.set(onTile, followed)
    isFollowed[onTile] = 1
  }

  /** The tile an item came in, which is nearly always the last one. */
  function tileBefore(itemAsItCame: number): number {
    if (itemAsItCame >= itemStartOf[tileCount - 1]!) return tileCount - 1
    return lowerBound((t) => itemStartOf[t]!, itemAsItCame + 1, 0, tileCount) - 1
  }

  function town(added: PmapTown): void {
    towns.push({ ...added })
  }

  function house(added: PmapHouseProperties): void {
    checkHouse(added)
    if (houses.has(added.id)) throw new RangeError(`House ${added.id} was given twice`)
    houses.set(added.id, { ...added })
  }

  function spawn(added: PmapSpawn): void {
    spawns.push({ ...added })
  }

  function npc(added: PmapNpc): void {
    npcs.push({ ...added })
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
    isFollowed = grown(isFollowed, capacity)
  }

  function build(properties: PmapProperties): PmapMap {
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
    /** The item numbers in the map, by what each item is known as here. */
    const numberOf = new Map<number, number>()
    const tilesOf = new Map<number, number[]>()
    let t = 0
    let i = 0
    for (let c = 0; c < keys.length; c++) {
      const tileAt = cells[slots.get(keys[c]!)!]!
      for (let cell = 0; cell < CHUNK_AREA; cell++) {
        const from = tileAt[cell]!
        if (from === -1) continue
        tiles.x[t] = chunks.x[c]! * PMAP_CHUNK_SIZE + (cell & CHUNK_MASK)
        tiles.y[t] = chunks.y[c]! * PMAP_CHUNK_SIZE + (cell >> CHUNK_SHIFT)
        tiles.z[t] = chunks.z[c]!
        tiles.flags[t] = flagsOf[from]!
        if (isFollowed[from] === 1) {
          for (const known of followedOf.get(from) ?? [])
            numberOf.set(known, known - itemStartOf[from]! + i)
          const ofHouse = houseOf.get(from)
          if (ofHouse !== undefined) {
            const ofSame = tilesOf.get(ofHouse)
            if (ofSame === undefined) tilesOf.set(ofHouse, [t])
            else ofSame.push(t)
          }
        }
        for (let source = itemStartOf[from]!; source < itemStartOf[from + 1]!; source++, i++) {
          items.sid[i] = sids[source]!
          items.amount[i] = amounts[source]!
        }
        t++
        tiles.itemStart[t] = i
      }
      chunks.tileStart[c + 1] = t
    }
    const map: PmapMap = {
      ...properties,
      description: properties.description ?? '',
      chunks,
      tiles,
      items,
      contained: layOutContained(numberOf),
      towns: [...towns],
      houses: housesWith(tilesOf),
      spawns: orderedSpawns(spawns),
      npcs: orderedNpcs(npcs),
      ...marksWith(numberOf)
    }
    checkHouses(map.houses, tileCount)
    checkLanguages(map)
    return map
  }

  /** Numbers what lies in other items, a level at a time, so containers come before contents. */
  function layOutContained(numberOf: Map<number, number>): PmapContained {
    const levels: number[][] = []
    for (const [n, { depth }] of inside.entries()) (levels[depth - 2] ??= []).push(n)
    const containerOf = (n: number): number => numberOf.get(inside[n]!.within)!
    const order: number[] = []
    for (const level of levels) {
      level.sort((one, other) => containerOf(one) - containerOf(other))
      for (const n of level) numberOf.set(-1 - n, itemCount + order.push(n) - 1)
    }
    return {
      count: order.length,
      within: Uint32Array.from(order, containerOf),
      sid: Uint16Array.from(order, (n) => inside[n]!.sid),
      amount: Uint8Array.from(order, (n) => inside[n]!.amount)
    }
  }

  function housesWith(tilesOf: ReadonlyMap<number, readonly number[]>): PmapHouse[] {
    for (const id of tilesOf.keys())
      if (!houses.has(id)) throw new RangeError(`There are tiles of house ${id}, never declared`)
    return [...houses.values()]
      .sort((one, other) => one.id - other.id)
      .map((of) => ({ ...of, tiles: Uint32Array.from(tilesOf.get(of.id) ?? []) }))
  }

  function marksWith(numberOf: ReadonlyMap<number, number>): typeof marks {
    const laidOut = emptyMarkLists()
    for (const list of Object.keys(marks) as MarkList[]) {
      const entries = marks[list].map((entry) => ({ ...entry, item: numberOf.get(entry.item)! }))
      entries.sort((one, other) => one.item - other.item)
      ;(laidOut[list] as object[]) = entries
    }
    return laidOut
  }
}

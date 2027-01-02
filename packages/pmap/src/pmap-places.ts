import type { BinaryReader, BinaryWriter } from '@paradoxlab/utils'
import { ParseError, createBinaryWriter, utf8 } from '@paradoxlab/utils'
import { checkInteger, checkPosition, checkRead, checkString, placeOf } from './pmap-check.js'
import { Section, U16_MAX, U32_MAX } from './pmap-config.js'
import type {
  PmapDirection,
  PmapHouse,
  PmapHouseProperties,
  PmapMap,
  PmapPosition,
  PmapSpawn
} from './types.js'

/** What a map has at places of its own: everything but tiles and items. */
type PlaceLists = Pick<PmapMap, 'towns' | 'houses' | 'spawns' | 'npcs'>
type PlaceList = keyof PlaceLists

/** One list of places: its section, and how it is checked, written and read. */
type PlaceSpec<L extends PlaceList = PlaceList> = {
  readonly list: L
  readonly tag: string
  check(places: PmapMap[L], tileCount: number): void
  write(out: BinaryWriter, places: PmapMap[L]): void
  read(reader: BinaryReader): PmapMap[L]
}

/** Every map has its section, with no town in it when there is none. */
export const TOWNS: PlaceSpec<'towns'> = {
  list: 'towns',
  tag: Section.Towns,
  check(towns) {
    for (const town of towns) {
      checkInteger(town.id, U32_MAX, 'town id')
      checkPosition(town, `town ${town.id}`)
      checkString(town.name, `name of town ${town.id}`)
    }
  },
  write: (out, towns) =>
    writeList(out, towns, (town) => {
      out.u32(town.id)
      writePosition(out, town)
      out.str(town.name)
    }),
  read: (reader) =>
    readList(reader, () => {
      const id = reader.u32()
      const position = readPosition(reader)
      return { id, name: readString(reader), ...position }
    })
}

const Has = { Entry: 1 << 0, Town: 1 << 1, Guildhall: 1 << 2 } as const
const HAS_MAX = Has.Entry | Has.Town | Has.Guildhall

const HOUSES: PlaceSpec<'houses'> = {
  list: 'houses',
  tag: Section.Houses,
  check(houses, tileCount) {
    const taken = new Uint8Array(houses.length === 0 ? 0 : tileCount)
    let lastId = 0
    for (const house of houses) {
      checkHouse(house)
      if (house.id <= lastId)
        throw new RangeError(`House ${house.id} is out of order or given twice`)
      lastId = house.id
      takeTiles(house, taken)
    }
  },
  write: (out, houses) =>
    writeList(out, houses, ({ id, name, entry, town, rent, guildhall, tiles }) => {
      out.u32(id)
      out.str(name)
      out.u32(rent)
      out.u8(
        (entry === undefined ? 0 : Has.Entry) |
          (town === undefined ? 0 : Has.Town) |
          (guildhall ? Has.Guildhall : 0)
      )
      if (entry !== undefined) writePosition(out, entry)
      if (town !== undefined) out.u32(town)
      out.u32(tiles.length)
      for (const tile of tiles) out.u32(tile)
    }),
  read: (reader) =>
    readList(reader, () => {
      const id = reader.u32()
      const name = readString(reader)
      const rent = reader.u32()
      const has = reader.u8()
      checkRead(() => checkInteger(has, HAS_MAX, `what house ${id} has`))
      const entry = (has & Has.Entry) === 0 ? {} : { entry: readPosition(reader) }
      const town = (has & Has.Town) === 0 ? {} : { town: reader.u32() }
      const tiles = Uint32Array.from(readList(reader, () => reader.u32()))
      return { id, name, ...entry, ...town, rent, guildhall: (has & Has.Guildhall) !== 0, tiles }
    })
}

export function checkHouse({ id, name, entry, town, rent }: PmapHouseProperties): void {
  checkInteger(id, U32_MAX, 'id of a house', 1)
  checkString(name, `name of house ${id}`)
  if (entry !== undefined) checkPosition(entry, `the entry of house ${id}`)
  if (town !== undefined) checkInteger(town, U32_MAX, `town of house ${id}`)
  checkInteger(rent, U32_MAX, `rent of house ${id}`)
}

/** Marks the tiles of a house as taken, refusing one of another house or of no tile of the map. */
function takeTiles({ id, tiles }: PmapHouse, taken: Uint8Array): void {
  let last = -1
  for (const tile of tiles) {
    if (tile <= last || tile >= taken.length)
      throw new RangeError(`Tile ${tile} of house ${id} is out of order or not of the map`)
    if (taken[tile] === 1) throw new RangeError(`Tile ${tile} is of two houses`)
    taken[tile] = 1
    last = tile
  }
}

const SPAWNS: PlaceSpec<'spawns'> = {
  list: 'spawns',
  tag: Section.Spawns,
  check(spawns) {
    for (const spawn of spawns) {
      const { monster, x, y, z, respawnSeconds } = spawn
      checkPosition(spawn, 'a spawn')
      checkString(monster, 'id of a monster')
      if (monster === '') throw new RangeError(`Spawn ${x},${y},${z} has no monster`)
      if (respawnSeconds !== undefined) checkRespawn(respawnSeconds)
    }
    checkOnePerTile(spawns, 'Spawn')
  },
  /** The names of the monsters once each, then the spawns, then those with a time of their own. */
  write(out, spawns) {
    const kinds = [...new Set(spawns.map(({ monster }) => monster))].sort()
    checkInteger(kinds.length, U16_MAX, 'kinds of monster')
    const numberOf = new Map(kinds.map((kind, number) => [kind, number]))
    out.u16(kinds.length)
    for (const kind of kinds) out.str(kind)
    writeList(out, spawns, (spawn) => {
      out.u16(numberOf.get(spawn.monster)!)
      writePosition(out, spawn)
    })
    const timed = spawns.flatMap(({ respawnSeconds }, at) =>
      respawnSeconds === undefined ? [] : [{ at, ...respawnSeconds }]
    )
    writeList(out, timed, ({ at, from, to }) => {
      out.u32(at)
      out.u32(from)
      out.u32(to)
    })
  },
  read(reader) {
    const kinds = Array.from({ length: reader.u16() }, () => readString(reader))
    const spawns: PmapSpawn[] = readList(reader, () => {
      const monster = kinds[reader.u16()]
      if (monster === undefined) throw new ParseError('Invalid .pmap: a spawn of no known monster')
      return { monster, ...readPosition(reader) }
    })
    let last = -1
    for (let left = reader.u32(); left > 0; left--) {
      const at = reader.u32()
      const spawn = spawns[at]
      if (spawn === undefined || at <= last)
        throw new ParseError(`Invalid .pmap: time ${at} is out of order or of no spawn`)
      spawns[at] = { ...spawn, respawnSeconds: { from: reader.u32(), to: reader.u32() } }
      last = at
    }
    return spawns
  }
}

function checkRespawn({ from, to }: { readonly from: number; readonly to: number }): void {
  checkInteger(from, U32_MAX, 'respawnSeconds.from')
  checkInteger(to, U32_MAX, 'respawnSeconds.to')
  if (from < 1 || from > to)
    throw new RangeError(`respawnSeconds from ${from} to ${to} is no range`)
}

/** As OTServer numbers them. */
export const DIRECTIONS: readonly PmapDirection[] = ['north', 'east', 'south', 'west']
/** In the place of a direction, which are numbered from 1. */
const NO_DIRECTION = 0

const NPCS: PlaceSpec<'npcs'> = {
  list: 'npcs',
  tag: Section.Npcs,
  check(npcs) {
    for (const at of npcs) {
      const { npc, x, y, z, direction } = at
      checkPosition(at, 'an NPC')
      if (npc === '') throw new RangeError(`The NPC at ${x},${y},${z} has no id`)
      checkString(npc, 'id of an NPC')
      if (direction !== undefined && !DIRECTIONS.includes(direction))
        throw new RangeError(`No direction is "${direction}"`)
    }
    checkOnePerTile(npcs, 'NPC')
  },
  write: (out, npcs) =>
    writeList(out, npcs, (at) => {
      out.str(at.npc)
      writePosition(out, at)
      out.u8(at.direction === undefined ? NO_DIRECTION : DIRECTIONS.indexOf(at.direction) + 1)
    }),
  read: (reader) =>
    readList(reader, () => {
      const npc = readString(reader)
      const position = readPosition(reader)
      const number = reader.u8()
      const direction = DIRECTIONS[number - 1]
      if (direction === undefined && number !== NO_DIRECTION)
        throw new ParseError(`Invalid .pmap: no direction has the number ${number}`)
      return { npc, ...position, ...(direction === undefined ? {} : { direction }) }
    })
}

/** The ones a map may have none of, and then takes no byte for. */
export const PLACES: readonly PlaceSpec[] = [HOUSES, SPAWNS, NPCS]

export const emptyPlaces = (): PlaceLists => ({ towns: [], houses: [], spawns: [], npcs: [] })

/** Refuses what would be written as other places. */
export function checkPlaces(map: PlaceLists, { list, check }: PlaceSpec, tileCount: number): void {
  check(map[list], tileCount)
}

export function encodePlaces(map: PlaceLists, { list, write }: PlaceSpec): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  write(out, map[list])
  return out.finish()
}

/** Fills one of the lists from its section. */
export function readPlaces(
  reader: BinaryReader,
  spec: PlaceSpec,
  lists: PlaceLists,
  tileCount: number
): void {
  Object.assign(lists, { [spec.list]: spec.read(reader) })
  checkRead(() => checkPlaces(lists, spec, tileCount))
}

/** By floor, then row, then column, as the format has spawns and NPCs. */
export const inPlaceOrder = <T extends PmapPosition>(places: readonly T[]): T[] =>
  [...places].sort((one, other) => placeOf(one) - placeOf(other))

/**
 * The same map with these spawns in place of its own. Throws `RangeError` for one where the map has
 * no tile, and for two on the same one.
 */
export function withSpawns(map: PmapMap, spawns: readonly PmapSpawn[]): PmapMap {
  const placed = { ...map, spawns: inPlaceOrder(spawns) }
  checkPlaces(placed, SPAWNS, map.tiles.count)
  checkTilesUnder(map, placed.spawns)
  return placed
}

function checkTilesUnder({ tiles }: PmapMap, spawns: readonly PmapSpawn[]): void {
  const lost = new Map(spawns.map((spawn) => [placeOf(spawn), spawn]))
  for (let t = 0; t < tiles.count && lost.size > 0; t++)
    lost.delete(placeOf({ x: tiles.x[t]!, y: tiles.y[t]!, z: tiles.z[t]! }))
  if (lost.size === 0) return
  const where = Array.from(lost.values(), ({ x, y, z }) => `${x},${y},${z}`)
  throw new RangeError(`The map has no tile at ${where.join(' ')}, where there would be spawns`)
}

function checkOnePerTile(places: readonly PmapPosition[], what: string): void {
  let last = -1
  for (const at of places) {
    const place = placeOf(at)
    if (place <= last)
      throw new RangeError(`${what} ${at.x},${at.y},${at.z} is out of order or given twice`)
    last = place
  }
}

function writeList<T>(out: BinaryWriter, entries: readonly T[], write: (entry: T) => void): void {
  out.u32(entries.length)
  for (const entry of entries) write(entry)
}

function readList<T>(reader: BinaryReader, read: () => T): T[] {
  const entries: T[] = []
  for (let left = reader.u32(); left > 0; left--) entries.push(read())
  return entries
}

function writePosition(out: BinaryWriter, { x, y, z }: PmapPosition): void {
  out.u16(x)
  out.u16(y)
  out.u8(z)
}

const readPosition = (reader: BinaryReader): PmapPosition => ({
  x: reader.u16(),
  y: reader.u16(),
  z: reader.u8()
})

const readString = (reader: BinaryReader): string => reader.str(reader.u16())

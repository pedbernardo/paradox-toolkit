import type { BinaryReader } from '@paradoxlab/utils'
import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import { checkInteger, checkPosition, checkRead, checkString } from './pmap-check.js'
import { U32_MAX } from './pmap-config.js'
import type { PmapHouse, PmapHouseProperties } from './types.js'

const Has = { Entry: 1 << 0, Town: 1 << 1, Guildhall: 1 << 2 } as const
const HAS_MAX = Has.Entry | Has.Town | Has.Guildhall

export function checkHouse({ id, name, entry, town, rent }: PmapHouseProperties): void {
  checkInteger(id, U32_MAX, 'id of a house', 1)
  checkString(name, `name of house ${id}`)
  if (entry !== undefined) checkPosition(entry, `the entry of house ${id}`)
  if (town !== undefined) checkInteger(town, U32_MAX, `town of house ${id}`)
  checkInteger(rent, U32_MAX, `rent of house ${id}`)
}

/** Refuses houses out of the order of their ids, and a tile of two or of no tile of the map. */
export function checkHouses(houses: readonly PmapHouse[], tileCount: number): void {
  const taken = new Uint8Array(houses.length === 0 ? 0 : tileCount)
  let lastId = 0
  for (const house of houses) {
    checkHouse(house)
    const { id, tiles } = house
    if (id <= lastId) throw new RangeError(`House ${id} is out of order or given twice`)
    lastId = id
    let last = -1
    for (const tile of tiles) {
      if (tile <= last || tile >= tileCount)
        throw new RangeError(`Tile ${tile} of house ${id} is out of order or not of the map`)
      if (taken[tile] === 1) throw new RangeError(`Tile ${tile} is of two houses`)
      taken[tile] = 1
      last = tile
    }
  }
}

export function encodeHouses(houses: readonly PmapHouse[]): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.u32(houses.length)
  for (const { id, name, entry, town, rent, guildhall, tiles } of houses) {
    out.u32(id)
    out.str(name)
    out.u32(rent)
    out.u8(
      (entry === undefined ? 0 : Has.Entry) |
        (town === undefined ? 0 : Has.Town) |
        (guildhall ? Has.Guildhall : 0)
    )
    if (entry !== undefined) {
      out.u16(entry.x)
      out.u16(entry.y)
      out.u8(entry.z)
    }
    if (town !== undefined) out.u32(town)
    out.u32(tiles.length)
    for (const tile of tiles) out.u32(tile)
  }
  return out.finish()
}

export function readHouses(reader: BinaryReader, tileCount: number): PmapHouse[] {
  const count = reader.u32()
  const houses: PmapHouse[] = []
  for (let n = 0; n < count; n++) {
    const [id, name, rent, has] = [
      reader.u32(),
      reader.str(reader.u16()),
      reader.u32(),
      reader.u8()
    ]
    checkRead(() => checkInteger(has, HAS_MAX, `what house ${id} has`))
    const entry =
      (has & Has.Entry) === 0 ? {} : { entry: { x: reader.u16(), y: reader.u16(), z: reader.u8() } }
    const town = (has & Has.Town) === 0 ? {} : { town: reader.u32() }
    const tiles: number[] = []
    for (let left = reader.u32(); left > 0; left--) tiles.push(reader.u32())
    const guildhall = (has & Has.Guildhall) !== 0
    houses.push({ id, name, ...entry, ...town, rent, guildhall, tiles: Uint32Array.from(tiles) })
  }
  checkRead(() => checkHouses(houses, tileCount))
  return houses
}

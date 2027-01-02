import fc from 'fast-check'
import { createPmapBuilder } from '../../src/pmap-builder.js'
import type { PmapMap, PmapTown } from '../../src/types.js'

export type PlainTile = {
  x: number
  y: number
  z: number
  flags: number
  items: [sid: number, amount: number][]
}

export const PROPERTIES = {
  lineage: { otbMajor: 1, otbMinor: 3 },
  width: 2048,
  height: 1024,
  language: 'en'
}

export function mapOf(tiles: readonly PlainTile[], towns: readonly PmapTown[] = []): PmapMap {
  const builder = createPmapBuilder()
  for (const { x, y, z, flags, items } of tiles) {
    builder.tile(x, y, z, flags)
    for (const [sid, amount] of items) builder.item(sid, amount)
  }
  for (const town of towns) builder.town(town)
  return builder.build(PROPERTIES)
}

/** The tiles of a map as objects, in its order. */
export function plainTiles({ tiles, items }: PmapMap): PlainTile[] {
  return Array.from({ length: tiles.count }, (_, t) => {
    const slots = Array.from(
      { length: tiles.itemStart[t + 1]! - tiles.itemStart[t]! },
      (_unused, n) => tiles.itemStart[t]! + n
    )
    return {
      x: tiles.x[t]!,
      y: tiles.y[t]!,
      z: tiles.z[t]!,
      flags: tiles.flags[t]!,
      items: slots.map((i) => [items.sid[i]!, items.amount[i]!])
    }
  })
}

/** The order of the format, said the plain way: floor, chunk row, chunk column, row, column. */
export function inOrder(tiles: readonly PlainTile[]): PlainTile[] {
  const key = ({ x, y, z }: PlainTile) => [z, y >> 5, x >> 5, y, x]
  return [...tiles].sort((a, b) => {
    const [one, other] = [key(a), key(b)]
    const at = one.findIndex((value, n) => value !== other[n])
    return at < 0 ? 0 : one[at]! - other[at]!
  })
}

const u8 = fc.integer({ min: 0, max: 0xff })
const u16 = fc.integer({ min: 0, max: 0xffff })
const u32 = fc.integer({ min: 0, max: 0xffff_ffff })
/** Mostly close together, so chunks share tiles, and now and then at the far corner. */
const position = fc.oneof(
  { weight: 9, arbitrary: fc.integer({ min: 1000, max: 1100 }) },
  { weight: 1, arbitrary: fc.constantFrom(0, 0xffff) }
)

export const tilesArbitrary: fc.Arbitrary<PlainTile[]> = fc.uniqueArray(
  fc.record({
    x: position,
    y: position,
    z: fc.integer({ min: 0, max: 15 }),
    flags: fc.oneof(fc.constant(0), u32),
    items: fc.array(fc.tuple(u16, fc.oneof(fc.constant(0), u8)), { maxLength: 4 })
  }),
  { selector: ({ x, y, z }) => `${x},${y},${z}`, maxLength: 60 }
)

export const townsArbitrary: fc.Arbitrary<PmapTown[]> = fc.array(
  fc.record({
    id: u32,
    name: fc.string({ unit: 'grapheme', maxLength: 12 }),
    x: u16,
    y: u16,
    z: fc.integer({ min: 0, max: 15 })
  }),
  { maxLength: 4 }
)

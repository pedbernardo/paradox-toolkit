import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES } from '../tests/support/maps.js'
import { read, write } from '../tests/support/read-write.js'
import { createPmapBuilder } from './pmap-builder.js'
import type { PmapHouse, PmapHouseProperties, PmapMap } from './types.js'

const bare = (id: number): PmapHouseProperties => ({ id, name: '', rent: 0, guildhall: false })

type Placed = readonly [x: number, y: number, z: number, house: number | undefined]

function mapWith(houses: readonly PmapHouseProperties[], tiles: readonly Placed[]): PmapMap {
  const builder = createPmapBuilder()
  for (const [x, y, z, house] of tiles) builder.tile(x, y, z, 0, house)
  for (const house of houses) builder.house(house)
  return builder.build(PROPERTIES)
}

const u16 = fc.integer({ min: 0, max: 0xffff })
const u32 = fc.integer({ min: 0, max: 0xffff_ffff })
const floor = fc.integer({ min: 0, max: 15 })
const IDS = [1, 2, 9, 0xffff_ffff]
const housesArbitrary = fc.tuple(
  ...IDS.map((id) =>
    fc.record(
      {
        id: fc.constant(id),
        name: fc.string({ unit: 'grapheme', maxLength: 9 }),
        entry: fc.record({ x: u16, y: u16, z: floor }),
        town: u32,
        rent: u32,
        guildhall: fc.boolean()
      },
      { requiredKeys: ['id', 'name', 'rent', 'guildhall'] }
    )
  )
)
const near = fc.integer({ min: 0, max: 70 })
const tilesArbitrary: fc.Arbitrary<Placed[]> = fc.uniqueArray(
  fc.tuple(near, near, floor, fc.constantFrom(undefined, ...IDS)),
  { selector: ([x, y, z]) => `${x},${y},${z}`, maxLength: 40 }
)

describe('houses of a .pmap', () => {
  it('come back with their tiles, whatever order all came in', async () => {
    await fc.assert(
      fc.asyncProperty(housesArbitrary, tilesArbitrary, async (houses, tiles) => {
        const map = mapWith(houses, tiles)
        const bytes = await write(map)
        expect(await read(bytes)).toEqual(map)
        expect(await write(mapWith([...houses].reverse(), [...tiles].reverse()))).toEqual(bytes)
        for (const house of map.houses) {
          const { x, y, z } = map.tiles
          const own = Array.from(house.tiles, (t) => `${x[t]},${y[t]},${z[t]}`)
          const given = tiles.filter(([, , , of]) => of === house.id)
          expect(new Set(own)).toEqual(new Set(given.map((tile) => tile.slice(0, 3).join())))
        }
      })
    )
  })

  it('may lack all but an id, tiles too', () => {
    expect(mapWith([bare(4)], []).houses).toEqual([{ ...bare(4), tiles: new Uint32Array() }])
  })

  it.each<[string, readonly PmapHouseProperties[]]>([
    ['house 1, never declared', []],
    ['House 1 was given twice', [bare(1), bare(1)]],
    ['id of a house', [bare(0)]],
    ['x of the entry of house 2', [{ ...bare(2), entry: { x: -1, y: 0, z: 0 } }]],
    ['town of house 2', [{ ...bare(2), town: 0.5 }]],
    ['rent of house 2', [{ ...bare(2), rent: -1 }]],
    ['name of house 2', [{ ...bare(2), name: 'a'.repeat(0x1_0000) }]]
  ])('are refused: %s', (problem, houses) => {
    expect(() => mapWith(houses, [[1, 1, 7, 1]])).toThrow(problem)
  })

  const plain = mapWith(
    [],
    [
      [1, 1, 7, undefined],
      [2, 1, 7, undefined]
    ]
  )
  const house = (id: number, ...tiles: number[]): PmapHouse => ({
    ...bare(id),
    tiles: Uint32Array.from(tiles)
  })
  function section(houses: readonly PmapHouse[], has = 0): Uint8Array {
    const out = createBinaryWriter({ text: utf8 })
    out.u32(houses.length)
    for (const { id, tiles } of houses) {
      out.u32(id)
      out.str('')
      out.u32(0)
      out.u8(has)
      out.u32(tiles.length)
      for (const tile of tiles) out.u32(tile)
    }
    return out.finish()
  }

  it.each([
    ['out of order or given twice', [house(2), house(1)]],
    ['out of order or given twice', [house(2), house(2)]],
    ['out of order or not of the map', [house(1, 2)]],
    ['out of order or not of the map', [house(1, 1, 0)]],
    ['is of two houses', [house(1, 0), house(2, 0)]]
  ])('are refused, written or read: %s', async (problem, houses) => {
    await expect(write({ ...plain, houses })).rejects.toThrow(problem)
    const file = withSection(await write(plain), 'HOUS', section(houses))
    await expect(read(file)).rejects.toThrow(problem)
  })

  it('are refused in a file that says what no version does', async () => {
    const file = withSection(await write(plain), 'HOUS', section([house(1)], 8))
    await expect(read(file)).rejects.toThrow('what house 1 has')
  })
})

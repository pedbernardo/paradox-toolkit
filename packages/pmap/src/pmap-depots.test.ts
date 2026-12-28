import { deflateSync, inflateSync } from 'node:zlib'
import { createBinaryWriter } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES } from '../tests/support/maps.js'
import { createPmapBuilder } from './pmap-builder.js'
import { readPmap } from './pmap-reader.js'
import { writePmap } from './pmap-writer.js'
import type { PmapDepot, PmapMap } from './types.js'

const LOCKER = 2589
const write = (map: PmapMap) => writePmap(map, { deflate: (data) => deflateSync(data) })
const read = (bytes: Uint8Array) =>
  readPmap(bytes, {
    inflate: (data, size) => inflateSync(data, { maxOutputLength: Math.max(size, 1) })
  })

type Placed = readonly [x: number, y: number, z: number, ...towns: (number | null)[]]

/** Tiles of lockers, each of a town or of none. */
function mapWith(...tiles: Placed[]): PmapMap {
  const builder = createPmapBuilder()
  for (const [x, y, z, ...towns] of tiles) {
    builder.tile(x, y, z)
    for (const town of towns) builder.item(LOCKER, 0, town === null ? undefined : { depot: town })
  }
  return builder.build(PROPERTIES)
}

/** Every depot of a map as where its item is, its place on the tile and its town. */
function placesOf({ depots, tiles }: PmapMap) {
  return depots.map(({ item, town }) => {
    const tile = tiles.itemStart.findIndex(
      (start, t) => start <= item && item < tiles.itemStart[t + 1]!
    )
    return [tiles.x[tile], tiles.y[tile], tiles.z[tile], item - tiles.itemStart[tile]!, town]
  })
}

function section(...fields: number[]): Uint8Array {
  const out = createBinaryWriter()
  for (const field of fields) out.u32(field)
  return out.finish()
}

const position = fc.integer({ min: 0, max: 100 })
const tilesArbitrary = fc.uniqueArray(
  fc.tuple(
    position,
    position,
    fc.integer({ min: 0, max: 15 }),
    fc.array(fc.option(fc.integer({ min: 0, max: 0xffff_ffff })), { maxLength: 4 })
  ),
  { selector: ([x, y, z]) => `${x},${y},${z}`, maxLength: 30 }
)

describe('depots of a .pmap', () => {
  it('stay with their items, whatever order the tiles were given in', async () => {
    await fc.assert(
      fc.asyncProperty(tilesArbitrary, async (given) => {
        const tiles = given.map(([x, y, z, towns]): Placed => [x, y, z, ...towns])
        const map = mapWith(...tiles)
        const bytes = await write(map)
        expect(await read(bytes)).toEqual({ map, skippedSections: [] })
        expect(await write(mapWith(...[...tiles].reverse()))).toEqual(bytes)
        const expected = tiles.flatMap(([x, y, z, ...towns]) =>
          towns.flatMap((town, at) => (town === null ? [] : [[x, y, z, at, town]]))
        )
        expect(new Set(placesOf(map).map(String))).toEqual(new Set(expected.map(String)))
        expect(map.depots).toHaveLength(expected.length)
      })
    )
  })

  it('may be two on a tile, each of its town', () => {
    expect(placesOf(mapWith([9, 9, 7, 3], [5, 5, 7, null, 1, 2]))).toEqual([
      [5, 5, 7, 1, 1],
      [5, 5, 7, 2, 2],
      [9, 9, 7, 0, 3]
    ])
  })

  it('take no byte in a map without any, which any version reads', async () => {
    const plain = await write(mapWith([5, 5, 7, null]))
    expect(new TextDecoder('latin1').decode(plain)).not.toContain('DEPO')
    expect((await read(plain)).map.depots).toEqual([])
    expect(new TextDecoder('latin1').decode(await write(mapWith([5, 5, 7, 1])))).toContain('DEPO')
  })

  it('refuse a town that is no number of a town', () => {
    expect(() => mapWith([5, 5, 7, -1])).toThrow('town of a depot')
    expect(() => mapWith([5, 5, 7, 1.5])).toThrow('town of a depot')
  })

  it.each<[string, PmapDepot[]]>([
    ['of no item of the map', [{ item: 2, town: 1 }]],
    [
      'out of order',
      [
        { item: 1, town: 1 },
        { item: 0, town: 1 }
      ]
    ],
    [
      'out of order',
      [
        { item: 1, town: 1 },
        { item: 1, town: 2 }
      ]
    ]
  ])('refuse one that is %s', async (problem, depots) => {
    const map = { ...mapWith([5, 5, 7, null, null]), depots }
    await expect(write(map)).rejects.toThrow(problem)
    const fields = depots.flatMap(({ item, town }) => [item, town])
    const plain = await write(mapWith([5, 5, 7, null, null]))
    const bytes = withSection(plain, 'DEPO', section(depots.length, ...fields))
    await expect(read(bytes)).rejects.toThrow(problem)
  })

  it('refuse a file that announces more than it holds', async () => {
    const plain = await write(mapWith([5, 5, 7, null]))
    await expect(read(withSection(plain, 'DEPO', section(9, 0, 1)))).rejects.toThrow('ends early')
  })
})

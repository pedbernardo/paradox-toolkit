import { deflateSync, inflateSync } from 'node:zlib'
import { createBinaryWriter } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES } from '../tests/support/maps.js'
import { createPmapBuilder } from './pmap-builder.js'
import { readPmap } from './pmap-reader.js'
import { writePmap } from './pmap-writer.js'
import type { PmapMap, PmapPosition, PmapTeleport } from './types.js'

const PORTAL = 1387
const HOME = { x: 5, y: 6, z: 7 }
const write = (map: PmapMap) => writePmap(map, { deflate: (data) => deflateSync(data) })
const read = (bytes: Uint8Array) =>
  readPmap(bytes, {
    inflate: (data, size) => inflateSync(data, { maxOutputLength: Math.max(size, 1) })
  })

type Placed = readonly [x: number, y: number, z: number, ...to: (PmapPosition | null)[]]

/** Tiles of items, each taking somewhere or nowhere. */
function mapWith(...tiles: Placed[]): PmapMap {
  const builder = createPmapBuilder()
  for (const [x, y, z, ...portals] of tiles) {
    builder.tile(x, y, z)
    for (const teleport of portals) builder.item(PORTAL, 0, teleport ? { teleport } : undefined)
  }
  return builder.build(PROPERTIES)
}

function section(...teleports: PmapTeleport[]): Uint8Array {
  const out = createBinaryWriter()
  out.u32(teleports.length)
  for (const { item, to } of teleports) {
    out.u32(item)
    out.u16(to.x)
    out.u16(to.y)
    out.u8(to.z)
  }
  return out.finish()
}

const position = fc.integer({ min: 0, max: 100 })
const floor = fc.integer({ min: 0, max: 15 })
const destination = fc.record({
  x: fc.integer({ min: 0, max: 0xffff }),
  y: fc.integer({ min: 0, max: 0xffff }),
  z: floor
})
const tilesArbitrary = fc.uniqueArray(
  fc.tuple(position, position, floor, fc.array(fc.option(destination), { maxLength: 4 })),
  { selector: ([x, y, z]) => `${x},${y},${z}`, maxLength: 30 }
)

describe('teleports of a .pmap', () => {
  it('stay on their items, whatever order the tiles were given in', async () => {
    await fc.assert(
      fc.asyncProperty(tilesArbitrary, async (given) => {
        const tiles = given.map(([x, y, z, portals]): Placed => [x, y, z, ...portals])
        const map = mapWith(...tiles)
        const bytes = await write(map)
        expect(await read(bytes)).toEqual({ map, skippedSections: [] })
        expect(await write(mapWith(...[...tiles].reverse()))).toEqual(bytes)
        const found = new Map(map.teleports.map(({ item, to }) => [item, to]))
        for (const [x, y, z, ...portals] of tiles) {
          const tile = map.tiles.x.findIndex(
            (at, t) => at === x && map.tiles.y[t] === y && map.tiles.z[t] === z
          )
          for (const [at, to] of portals.entries())
            expect(found.get(map.tiles.itemStart[tile]! + at) ?? null).toEqual(to)
        }
      })
    )
  })

  it('take no byte in a map without any, which any version reads', async () => {
    const plain = await write(mapWith([5, 5, 7, null]))
    expect(new TextDecoder('latin1').decode(plain)).not.toContain('TELE')
    expect((await read(plain)).map.teleports).toEqual([])
  })

  it('refuse a place no map has', () => {
    expect(() => mapWith([5, 5, 7, { ...HOME, x: 0x1_0000 }])).toThrow('x of a destination')
    expect(() => mapWith([5, 5, 7, { ...HOME, z: 16 }])).toThrow('z of a destination')
  })

  it.each<[string, PmapTeleport[]]>([
    ['of no item of the map', [{ item: 2, to: HOME }]],
    ['z of a destination', [{ item: 0, to: { ...HOME, z: 16 } }]],
    [
      'out of order',
      [
        { item: 1, to: HOME },
        { item: 0, to: HOME }
      ]
    ],
    [
      'out of order',
      [
        { item: 1, to: HOME },
        { item: 1, to: HOME }
      ]
    ]
  ])('refuse one that is wrong: %s', async (problem, teleports) => {
    const map = { ...mapWith([5, 5, 7, null, null]), teleports }
    await expect(write(map)).rejects.toThrow(problem)
    const plain = await write(mapWith([5, 5, 7, null, null]))
    await expect(read(withSection(plain, 'TELE', section(...teleports)))).rejects.toThrow(problem)
  })

  it('refuse a file that announces more than it holds', async () => {
    const plain = await write(mapWith([5, 5, 7, null]))
    const cut = section({ item: 0, to: HOME }).subarray(0, 9)
    await expect(read(withSection(plain, 'TELE', cut))).rejects.toThrow('ends early')
  })
})

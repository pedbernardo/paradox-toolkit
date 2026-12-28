import { deflateSync, inflateSync } from 'node:zlib'
import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES } from '../tests/support/maps.js'
import { createPmapBuilder } from './pmap-builder.js'
import { readPmap } from './pmap-reader.js'
import { writePmap } from './pmap-writer.js'
import type { PmapMap, PmapText } from './types.js'

const SIGN = 1429
const write = (map: PmapMap) => writePmap(map, { deflate: (data) => deflateSync(data) })
const read = (bytes: Uint8Array) =>
  readPmap(bytes, {
    inflate: (data, size) => inflateSync(data, { maxOutputLength: Math.max(size, 1) })
  })

type Words = { readonly text: string; readonly author?: string }
type Placed = readonly [x: number, y: number, z: number, ...signs: (Words | null)[]]

/** Tiles of signs, each with something written on it or blank. */
function mapWith(...tiles: Placed[]): PmapMap {
  const builder = createPmapBuilder()
  for (const [x, y, z, ...signs] of tiles) {
    builder.tile(x, y, z)
    for (const words of signs) builder.item(SIGN, 0, words ?? undefined)
  }
  return builder.build(PROPERTIES)
}

function section(...texts: PmapText[]): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.u32(texts.length)
  for (const { item, text, author } of texts) {
    out.u32(item)
    out.str(text)
    out.str(author)
  }
  return out.finish()
}

const position = fc.integer({ min: 0, max: 100 })
const words = fc.record({
  text: fc.string({ minLength: 1, unit: 'grapheme' }),
  author: fc.string({ unit: 'grapheme' })
})
const tilesArbitrary = fc.uniqueArray(
  fc.tuple(
    position,
    position,
    fc.integer({ min: 0, max: 15 }),
    fc.array(fc.option(words), { maxLength: 4 })
  ),
  { selector: ([x, y, z]) => `${x},${y},${z}`, maxLength: 30 }
)

describe('texts of a .pmap', () => {
  it('stay on their items, whatever order the tiles were given in', async () => {
    await fc.assert(
      fc.asyncProperty(tilesArbitrary, async (given) => {
        const tiles = given.map(([x, y, z, signs]): Placed => [x, y, z, ...signs])
        const map = mapWith(...tiles)
        const bytes = await write(map)
        expect(await read(bytes)).toEqual({ map, skippedSections: [] })
        expect(await write(mapWith(...[...tiles].reverse()))).toEqual(bytes)
        const found = new Map(map.texts.map(({ item, text, author }) => [item, { text, author }]))
        for (const [x, y, z, ...signs] of tiles) {
          const tile = map.tiles.x.findIndex(
            (at, t) => at === x && map.tiles.y[t] === y && map.tiles.z[t] === z
          )
          for (const [at, sign] of signs.entries())
            expect(found.get(map.tiles.itemStart[tile]! + at) ?? null).toEqual(sign)
        }
      })
    )
  })

  it('have nobody for an author when none is told', () => {
    expect(mapWith([5, 5, 7, null, { text: 'Depot' }]).texts).toEqual([
      { item: 1, text: 'Depot', author: '' }
    ])
  })

  it('take no byte in a map without any, which any version reads', async () => {
    const plain = await write(mapWith([5, 5, 7, null]))
    expect(new TextDecoder('latin1').decode(plain)).not.toContain('TEXT')
    expect((await read(plain)).map.texts).toEqual([])
  })

  it('refuse what has no letter or too many bytes', () => {
    expect(() => mapWith([5, 5, 7, { text: '' }])).toThrow('without a letter')
    expect(() => mapWith([5, 5, 7, { text: 'ç'.repeat(0x8000) }])).toThrow('over the 65535')
    const author = 'a'.repeat(0x1_0000)
    expect(() => mapWith([5, 5, 7, { text: 'a', author }])).toThrow('author of a text')
  })

  it.each<[string, PmapText[]]>([
    ['of no item of the map', [{ item: 2, text: 'a', author: '' }]],
    ['without a letter', [{ item: 0, text: '', author: '' }]],
    [
      'out of order',
      [
        { item: 1, text: 'a', author: '' },
        { item: 0, text: 'b', author: '' }
      ]
    ],
    [
      'out of order',
      [
        { item: 1, text: 'a', author: '' },
        { item: 1, text: 'b', author: '' }
      ]
    ]
  ])('refuse one that is %s', async (problem, texts) => {
    const map = { ...mapWith([5, 5, 7, null, null]), texts }
    await expect(write(map)).rejects.toThrow(problem)
    const plain = await write(mapWith([5, 5, 7, null, null]))
    await expect(read(withSection(plain, 'TEXT', section(...texts)))).rejects.toThrow(problem)
  })

  it('refuse a file that announces more than it holds', async () => {
    const plain = await write(mapWith([5, 5, 7, null]))
    const cut = section({ item: 0, text: 'Depot', author: '' }).subarray(0, 9)
    await expect(read(withSection(plain, 'TEXT', cut))).rejects.toThrow('ends early')
  })
})

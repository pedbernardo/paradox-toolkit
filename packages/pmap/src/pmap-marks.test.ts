import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import type { BinaryWriter } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES } from '../tests/support/maps.js'
import { read, write } from '../tests/support/read-write.js'
import { createPmapBuilder } from './pmap-builder.js'
import { MARKS, marksOf } from './pmap-marks.js'
import type { PmapItemMarks, PmapMap, PmapMarkLists } from './types.js'

const HOME = { x: 5, y: 6, z: 7 }

type Placed = readonly [x: number, y: number, z: number, ...items: (PmapItemMarks | null)[]]

/** Tiles of items, each with something to tell or nothing. */
function mapWith(...tiles: readonly Placed[]): PmapMap {
  const builder = createPmapBuilder()
  for (const [x, y, z, ...items] of tiles) {
    builder.tile(x, y, z)
    for (const marks of items) builder.item(100, 0, marks ?? undefined)
  }
  return builder.build(PROPERTIES)
}

const upTo = (max: number, min = 0) => fc.integer({ min, max })
const letters = fc.string({ minLength: 1, maxLength: 8, unit: 'grapheme' })
const position = fc.record({ x: upTo(0xffff), y: upTo(0xffff), z: upTo(15) })
const marksArbitrary: fc.Arbitrary<PmapItemMarks> = fc.record(
  {
    depot: upTo(0xffff_ffff),
    text: fc.record({ text: letters, author: fc.string({ unit: 'grapheme', maxLength: 8 }) }),
    description: fc.record({ text: letters }),
    teleport: position,
    actionId: upTo(0xffff, 1),
    uniqueId: upTo(0xffff, 1),
    charges: upTo(0xffff),
    door: upTo(0xff, 1),
    mobility: fc.constantFrom('fixed', 'movable', 'takeable')
  },
  { requiredKeys: [] }
)
const tilesArbitrary = fc.uniqueArray(
  fc.tuple(upTo(100), upTo(100), upTo(15), fc.array(fc.option(marksArbitrary), { maxLength: 4 })),
  { selector: ([x, y, z]) => `${x},${y},${z}`, maxLength: 30 }
)

describe('what items of a .pmap have', () => {
  it('stays on them, whatever order the tiles were given in', async () => {
    await fc.assert(
      fc.asyncProperty(tilesArbitrary, async (given) => {
        const tiles = given.map(([x, y, z, items]): Placed => [x, y, z, ...items])
        const map = mapWith(...tiles)
        const bytes = await write(map)
        expect(await read(bytes)).toEqual(map)
        expect(await write(mapWith(...[...tiles].reverse()))).toEqual(bytes)
        for (const [x, y, z, ...items] of tiles) {
          const tile = map.tiles.x.findIndex(
            (at, t) => at === x && map.tiles.y[t] === y && map.tiles.z[t] === z
          )
          for (const [at, marks] of items.entries())
            expect(marksOf(map, map.tiles.itemStart[tile]! + at)).toEqual(marks ?? {})
        }
      })
    )
  })

  it('has nobody for an author when none is told', () => {
    expect(mapWith([5, 5, 7, null, { text: { text: 'Depot' } }]).texts).toEqual([
      { item: 1, text: 'Depot', author: '' }
    ])
  })

  it('takes no byte in a map without any', async () => {
    const plain = new TextDecoder('latin1').decode(await write(mapWith([5, 5, 7, null])))
    for (const { tag } of MARKS) expect(plain).not.toContain(tag)
  })

  it.each<[string, PmapItemMarks]>([
    ['town of a depot', { depot: -1 }],
    ['town of a depot', { depot: 1.5 }],
    ['A text without a letter', { text: { text: '' } }],
    ['over the 65535', { text: { text: 'ç'.repeat(0x8000) } }],
    ['author of a text', { text: { text: 'a', author: 'a'.repeat(0x1_0000) } }],
    ['A description without a letter', { description: { text: '' } }],
    ['x of a destination', { teleport: { ...HOME, x: 0x1_0000 } }],
    ['z of a destination', { teleport: { ...HOME, z: 16 } }],
    ['action id must be an integer from 1', { actionId: 0 }],
    ['unique id must be an integer from 1', { uniqueId: 0x1_0000 }],
    ['charges must be', { charges: -1 }],
    ['door must be an integer from 1 to 255', { door: 256 }],
    ['No mobility is "glued"', { mobility: 'glued' as 'fixed' }]
  ])('is refused: %s', (problem, marks) => {
    expect(() => mapWith([5, 5, 7, marks])).toThrow(problem)
  })
})

/** The bytes of a list of one tag, each entry by what writes it. */
function section(...entries: [item: number, rest: (out: BinaryWriter) => void][]): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.u32(entries.length)
  for (const [item, rest] of entries) {
    out.u32(item)
    rest(out)
  }
  return out.finish()
}

const SAMPLES: { [L in keyof PmapMarkLists]: Omit<PmapMarkLists[L][number], 'item'> } = {
  depots: { town: 1 },
  texts: { text: 'a', author: '' },
  descriptions: { text: 'a' },
  teleports: { to: HOME },
  actionIds: { value: 1 },
  uniqueIds: { value: 1 },
  charges: { value: 1 },
  doors: { value: 1 },
  mobilities: { mobility: 'fixed' }
}

describe.each(MARKS.map((spec) => [spec.list, spec] as const))('the list of %s', (list, spec) => {
  const sample = SAMPLES[list]
  const plain = mapWith([5, 5, 7, null, null])

  it.each([
    ['of no item of the map', [2]],
    ['out of order', [1, 0]],
    ['out of order', [1, 1]]
  ])('is refused when one is %s', async (problem, items) => {
    const entries = items.map((item) => ({ item, ...sample }))
    await expect(write({ ...plain, [list]: entries })).rejects.toThrow(problem)
    const bytes = section(
      ...items.map((item): [number, (out: BinaryWriter) => void] => [
        item,
        (out) => spec.write(out, sample)
      ])
    )
    const file = withSection(await write(plain), spec.tag, bytes)
    await expect(read(file)).rejects.toThrow(problem)
  })

  it('is refused when it announces more than it holds', async () => {
    const cut = section([0, (out) => spec.write(out, sample)]).subarray(0, -1)
    await expect(read(withSection(await write(plain), spec.tag, cut))).rejects.toThrow('ends early')
  })
})

describe('a file with a list', () => {
  it.each<[string, string, (out: BinaryWriter) => void]>([
    ['no mobility has the number 3', 'MOBI', (out) => out.u8(3)],
    ['action id must be', 'ACTN', (out) => out.u16(0)],
    ['without a letter', 'DESC', (out) => out.str('')]
  ])('is refused: %s', async (problem, tag, rest) => {
    const file = withSection(await write(mapWith([5, 5, 7, null])), tag, section([0, rest]))
    await expect(read(file)).rejects.toThrow(problem)
  })
})

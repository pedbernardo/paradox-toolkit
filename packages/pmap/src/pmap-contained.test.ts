import { createBinaryWriter } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES } from '../tests/support/maps.js'
import { read, write } from '../tests/support/read-write.js'
import { createPmapBuilder } from './pmap-builder.js'
import { contentsOf, tileOf } from './pmap-contained.js'
import { marksOf } from './pmap-marks.js'
import type { PmapContained, PmapMap } from './types.js'

type Thing = { readonly sid: number; readonly actionId?: number; readonly holds: readonly Thing[] }
type Placed = { readonly x: number; readonly y: number; readonly items: readonly Thing[] }

function mapWith(tiles: readonly Placed[]): PmapMap {
  const builder = createPmapBuilder()
  const marksFor = ({ actionId }: Thing) => (actionId === undefined ? {} : { actionId })
  const fill = (container: number, things: readonly Thing[]): void => {
    for (const thing of things)
      fill(builder.contained(container, thing.sid, 1, marksFor(thing)), thing.holds)
  }
  for (const { x, y, items } of tiles) {
    builder.tile(x, y, 7)
    for (const thing of items) fill(builder.item(thing.sid, 0, marksFor(thing)), thing.holds)
  }
  return builder.build(PROPERTIES)
}

/** An item of a map and all it holds, as the objects it was made of. */
function thingOf(map: PmapMap, item: number): Thing {
  const inside = item - map.items.count
  const { first, end } = contentsOf(map, item)
  return {
    sid: inside < 0 ? map.items.sid[item]! : map.contained.sid[inside]!,
    ...marksOf(map, item),
    holds: Array.from({ length: end - first }, (_, n) => thingOf(map, first + n))
  }
}

const { thing } = fc.letrec<{ thing: Thing }>((tie) => ({
  thing: fc.record(
    {
      sid: fc.integer({ min: 0, max: 0xffff }),
      actionId: fc.integer({ min: 1, max: 0xffff }),
      holds: fc.oneof(
        { maxDepth: 4, depthSize: 'small' },
        fc.constant([]),
        fc.array(tie('thing'), { maxLength: 3 })
      )
    },
    { requiredKeys: ['sid', 'holds'] }
  )
}))
const tilesArbitrary = fc.uniqueArray(
  fc.record({
    x: fc.integer({ min: 0, max: 100 }),
    y: fc.integer({ min: 0, max: 100 }),
    items: fc.array(thing, { maxLength: 3 })
  }),
  { selector: ({ x, y }) => `${x},${y}`, maxLength: 20 }
)

describe('contained items of a .pmap', () => {
  it('stay where they were put, in their order, with all they have', async () => {
    await fc.assert(
      fc.asyncProperty(tilesArbitrary, async (tiles) => {
        const map = mapWith(tiles)
        const bytes = await write(map)
        expect(await read(bytes)).toEqual(map)
        expect(await write(mapWith([...tiles].reverse()))).toEqual(bytes)
        for (const { x, y, items } of tiles) {
          const tile = map.tiles.x.findIndex((at, t) => at === x && map.tiles.y[t] === y)
          const first = map.tiles.itemStart[tile]!
          expect(items.map((_, n) => thingOf(map, first + n))).toEqual(items)
        }
      })
    )
  })

  it('are numbered after the items of tiles, every container before what it holds', () => {
    const coin = { sid: 2148, holds: [] }
    const bag = { sid: 1987, holds: [coin, coin] }
    const map = mapWith([
      { x: 1, y: 1, items: [coin, { sid: 1740, holds: [bag, coin] }] },
      { x: 2, y: 1, items: [] },
      { x: 3, y: 1, items: [{ sid: 1740, holds: [coin] }] }
    ])
    expect(map.items.count).toBe(3)
    expect([...map.contained.within]).toEqual([1, 1, 2, 3, 3])
    expect([...map.contained.sid]).toEqual([1987, 2148, 2148, 2148, 2148])
    expect(contentsOf(map, 1)).toEqual({ first: 3, end: 5 })
    expect(contentsOf(map, 3)).toEqual({ first: 6, end: 8 })
    const { first, end } = contentsOf(map, 0)
    expect(end - first).toBe(0)
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((item) => tileOf(map, item))).toEqual([
      0, 0, 2, 0, 0, 2, 0, 0
    ])
  })

  it('go 32 deep at most, and only in what there is', () => {
    const builder = createPmapBuilder()
    expect(() => builder.contained(0, 100)).toThrow('No item is known as 0')
    builder.tile(1, 1, 7)
    let known = builder.item(1987)
    for (let depth = 2; depth <= 32; depth++) known = builder.contained(known, 1987)
    expect(() => builder.contained(known, 1987)).toThrow('more than 32 deep')
    expect(() => builder.contained(known - 1, 1987)).toThrow('No item is known as')
    expect(() => builder.contained(known, 0x1_0000)).toThrow('sid must be')
    expect(() => builder.contained(known, 1, 256)).toThrow('amount must be')
    expect(builder.build(PROPERTIES).contained.count).toBe(31)
  })
})

describe('a map whose contained items are wrong', () => {
  const plain = mapWith([
    {
      x: 1,
      y: 1,
      items: [
        { sid: 1, holds: [] },
        { sid: 2, holds: [] }
      ]
    }
  ])
  const within = (...containers: number[]): PmapContained => ({
    count: containers.length,
    within: Uint32Array.from(containers),
    sid: new Uint16Array(containers.length),
    amount: new Uint8Array(containers.length)
  })
  const section = ({ count, within: containers }: PmapContained): Uint8Array => {
    const out = createBinaryWriter()
    out.u32(count)
    for (const container of containers) out.u32(container)
    out.bytes(new Uint8Array(count * 3))
    return out.finish()
  }

  it.each([
    ['in no item before it', within(2)],
    ['in no item before it', within(0, 9)],
    ['out of order', within(1, 0)],
    ['more than 32 deep', within(0, ...Array.from({ length: 31 }, (_, n) => n + 2))]
  ])('is refused: %s', async (problem, contained) => {
    await expect(write({ ...plain, contained })).rejects.toThrow(problem)
    const file = withSection(await write(plain), 'CONT', section(contained))
    await expect(read(file)).rejects.toThrow(problem)
  })

  it('is refused when its columns are not of a length', async () => {
    const contained = { ...within(0), sid: new Uint16Array(2) }
    await expect(write({ ...plain, contained })).rejects.toThrow('do not add up')
    const file = withSection(await write(plain), 'CONT', section(within(0)).subarray(0, -1))
    await expect(read(file)).rejects.toThrow('does not hold the 1 contained')
  })
})

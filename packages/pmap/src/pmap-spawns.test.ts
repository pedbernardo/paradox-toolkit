import { deflateSync, inflateSync } from 'node:zlib'
import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PROPERTIES } from '../tests/support/maps.js'
import { createPmapBuilder } from './pmap-builder.js'
import { crc32 } from './pmap-checksum.js'
import { readPmap } from './pmap-reader.js'
import { withSpawns } from './pmap-spawns.js'
import { writePmap } from './pmap-writer.js'
import type { PmapMap, PmapSpawn } from './types.js'

const write = (map: PmapMap) => writePmap(map, { deflate: (data) => deflateSync(data) })
const read = (bytes: Uint8Array) =>
  readPmap(bytes, {
    inflate: (data, size) => inflateSync(data, { maxOutputLength: Math.max(size, 1) })
  })

const RAT: PmapSpawn = { monster: 'rat', x: 10, y: 20, z: 7 }
const DRAGON: PmapSpawn = {
  monster: 'dragon',
  x: 9,
  y: 21,
  z: 7,
  respawnSeconds: { from: 450, to: 900 }
}

function mapWith(...spawns: PmapSpawn[]): PmapMap {
  const builder = createPmapBuilder()
  builder.tile(10, 20, 7)
  for (const spawn of spawns) builder.spawn(spawn)
  return builder.build(PROPERTIES)
}

const u16 = fc.integer({ min: 0, max: 0xffff })
const spawnsArbitrary = fc.uniqueArray(
  fc.record(
    {
      monster: fc.string({ unit: 'grapheme', minLength: 1, maxLength: 8 }),
      x: u16,
      y: u16,
      z: fc.integer({ min: 0, max: 15 }),
      respawnSeconds: fc
        .tuple(fc.integer({ min: 1, max: 9000 }), fc.integer({ min: 0, max: 9000 }))
        .map(([from, more]) => ({ from, to: from + more }))
    },
    { requiredKeys: ['monster', 'x', 'y', 'z'] }
  ),
  { selector: ({ x, y, z }) => `${x},${y},${z}`, maxLength: 40 }
)

/** The bytes of a map whose section of spawns is this one. */
async function fileWith(spawns: Uint8Array): Promise<Uint8Array> {
  const plain = await write(mapWith())
  const count = new DataView(plain.buffer, plain.byteOffset).getUint32(20, true)
  const tableEnd = 24 + count * 12
  const stored = deflateSync(spawns)
  const table = createBinaryWriter()
  table.bytes(plain.subarray(0, 20))
  table.u32(count + 1)
  table.bytes(plain.subarray(24, tableEnd))
  table.bytes(utf8.encode('SPWN'))
  table.u32(stored.length)
  table.u32(spawns.length)
  const head = table.finish()
  const out = createBinaryWriter()
  out.bytes(head)
  out.u32(crc32(head))
  out.bytes(plain.subarray(tableEnd + 4))
  out.bytes(stored)
  return out.finish()
}

type Field = [value: number, size: 1 | 2 | 4]

/** One kind called `a`, then these fields. */
function section(...fields: Field[]): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.u16(1)
  out.str('a')
  for (const [value, size] of fields) {
    if (size === 1) out.u8(value)
    else if (size === 2) out.u16(value)
    else out.u32(value)
  }
  return out.finish()
}

const at = (kind: number, x: number, z = 7): Field[] => [
  [kind, 2],
  [x, 2],
  [5, 2],
  [z, 1]
]

describe('spawns of a .pmap', () => {
  it('come back as they were written, whatever order they were given in', async () => {
    await fc.assert(
      fc.asyncProperty(spawnsArbitrary, async (spawns) => {
        const map = mapWith(...spawns)
        const bytes = await write(map)
        expect(await read(bytes)).toEqual({ map, skippedSections: [] })
        expect(await write(mapWith(...[...spawns].reverse()))).toEqual(bytes)
      })
    )
  })

  it('go by floor, row and column', () => {
    const above = { ...RAT, z: 6 }
    expect(mapWith(DRAGON, RAT, above).spawns).toEqual([above, RAT, DRAGON])
  })

  it('take no byte in a map without any, which any version reads', async () => {
    const plain = await write(mapWith())
    expect(new TextDecoder('latin1').decode(plain)).not.toContain('SPWN')
    expect((await read(plain)).map.spawns).toEqual([])
    expect(new TextDecoder('latin1').decode(await write(mapWith(RAT)))).toContain('SPWN')
  })

  it('take the place of those of a map, which is left as it was', () => {
    const map = mapWith(RAT)
    expect(withSpawns(map, [DRAGON]).spawns).toEqual([DRAGON])
    expect(withSpawns(map, [DRAGON]).tiles).toBe(map.tiles)
    expect(map.spawns).toEqual([RAT])
  })

  it.each<[string, PmapSpawn]>([
    ['given twice', { ...RAT, monster: 'bat' }],
    ['has no monster', { ...DRAGON, monster: '' }],
    ['x of a spawn', { ...DRAGON, x: 70_000 }],
    ['z of a spawn', { ...DRAGON, z: 16 }],
    ['is no range', { ...DRAGON, respawnSeconds: { from: 9, to: 8 } }],
    ['is no range', { ...DRAGON, respawnSeconds: { from: 0, to: 8 } }],
    ['respawnSeconds.to', { ...DRAGON, respawnSeconds: { from: 1, to: 1.5 } }]
  ])('refuse one that: %s', async (problem, spawn) => {
    expect(() => mapWith(RAT, spawn)).toThrow(problem)
    await expect(write({ ...mapWith(), spawns: [RAT, spawn] })).rejects.toThrow(RangeError)
  })

  it.each<[string, Uint8Array]>([
    ['no known monster', section([1, 4], ...at(1, 3), [0, 4])],
    ['out of order or given twice', section([2, 4], ...at(0, 3), ...at(0, 3), [0, 4])],
    ['z of a spawn', section([1, 4], ...at(0, 3, 16), [0, 4])],
    ['of no spawn', section([1, 4], ...at(0, 3), [1, 4], [1, 4], [5, 4], [6, 4])],
    ['is no range', section([1, 4], ...at(0, 3), [1, 4], [0, 4], [6, 4], [5, 4])],
    ['ends early', section([1, 4])],
    ['left over', section([0, 4], [0, 4], [0, 1])]
  ])('refuse a file: %s', async (problem, bytes) => {
    await expect(read(await fileWith(bytes))).rejects.toThrow(problem)
  })
})

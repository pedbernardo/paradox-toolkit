import { deflateSync, inflateSync } from 'node:zlib'
import { ParseError, createBinaryWriter, utf8 } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES, mapOf, tilesArbitrary, townsArbitrary } from '../tests/support/maps.js'
import { createPmapBuilder } from './pmap-builder.js'
import { crc32 } from './pmap-checksum.js'
import { deflateWeb, inflateWeb } from './pmap-compression.js'
import { PmapTileFlag, Section } from './pmap-config.js'
import { readPmap } from './pmap-reader.js'
import { writePmap } from './pmap-writer.js'
import type { Inflate, PmapMap } from './types.js'

const deflate = (data: Uint8Array): Uint8Array => deflateSync(data)
const inflate: Inflate = (data, size) => inflateSync(data, { maxOutputLength: Math.max(size, 1) })
const read = (bytes: Uint8Array) => readPmap(bytes, { inflate })

/** Three chunks on two floors, with flags, amounts and an accented town. */
const SAMPLE = mapOf(
  [
    {
      x: 100,
      y: 100,
      z: 7,
      flags: PmapTileFlag.ProtectionZone,
      items: [
        [106, 0],
        [2148, 60]
      ]
    },
    { x: 101, y: 100, z: 7, flags: 0, items: [[2016, 2]] },
    { x: 101, y: 140, z: 7, flags: 0, items: [] },
    { x: 101, y: 140, z: 6, flags: 0x8000_0000, items: [[405, 0]] }
  ],
  [{ id: 1, name: 'São Thaís', x: 100, y: 100, z: 7 }]
)

/** A map with something in every section there is. */
function wholeMap(): PmapMap {
  const builder = createPmapBuilder()
  builder.tile(100, 100, 7, 0, 3)
  const chest = builder.item(1740, 0, { mobility: 'fixed', actionId: 1000, uniqueId: 2000 })
  const bag = builder.contained(chest, 1987, 0, { description: { text: 'Worn.' } })
  builder.contained(bag, 1950, 0, { text: { text: 'Day one.', translations: { es: 'Día uno.' } } })
  builder.tile(140, 100, 6)
  builder.item(2589, 0, { depot: 1, charges: 0 })
  builder.item(1387, 0, { teleport: { x: 1, y: 2, z: 3 }, door: 4 })
  builder.town({ id: 1, name: 'Port', translations: { es: 'Puerto' }, x: 100, y: 100, z: 7 })
  builder.house({
    id: 3,
    name: 'Inn',
    entry: { x: 1, y: 1, z: 7 },
    town: 1,
    rent: 5,
    guildhall: true
  })
  builder.spawn({ monster: 'rat', x: 140, y: 100, z: 6, respawnSeconds: { from: 1, to: 2 } })
  builder.npc({ npc: 'alice', x: 100, y: 100, z: 7, direction: 'west' })
  return builder.build({ ...PROPERTIES, description: 'A test.' })
}
const WHOLE = wholeMap()
/** The tiles take two blocks. */
const SECTIONS_OF_WHOLE = Object.keys(Section).length + 1

type Part = { tag: string; bytes: Uint8Array; size?: number }

/** A file with these sections, whole and with a right checksum. */
function fileOf(parts: readonly Part[], change: { magic?: string; version?: number } = {}) {
  const stored = parts.map(({ bytes }) => deflate(bytes))
  const head = createBinaryWriter()
  head.bytes(utf8.encode(change.magic ?? 'PMAP'))
  head.u16(change.version ?? 1)
  for (const value of [0, 1, 0, 3, 0, 64, 64]) head.u16(value)
  head.u32(parts.length)
  parts.forEach(({ tag, bytes, size }, n) => {
    head.bytes(utf8.encode(tag))
    head.u32(stored[n]!.length)
    head.u32(size ?? bytes.length)
  })
  const table = head.finish()
  const out = createBinaryWriter()
  out.bytes(table)
  out.u32(crc32(table))
  for (const bytes of stored) out.bytes(bytes)
  return out.finish()
}

/** Bytes from numbers: `[value, size]` pairs, little-endian. */
function pack(...fields: [value: number, size: 1 | 2 | 4][]): Uint8Array {
  const out = createBinaryWriter()
  for (const [value, size] of fields) {
    if (size === 1) out.u8(value)
    else if (size === 2) out.u16(value)
    else out.u32(value)
  }
  return out.finish()
}

const INFO = { tag: 'INFO', bytes: pack([2, 2], [0x6e65, 2], [0, 2]) }
const NO_TOWNS = { tag: 'TOWN', bytes: pack([0, 4]) }
const chunkEntry = (x: number, tiles: number, items: number): [number, 1 | 2 | 4][] => [
  [x, 2],
  [0, 2],
  [7, 1],
  [tiles, 2],
  [items, 4]
]
const directory = (...entries: [number, 1 | 2 | 4][][]) => ({
  tag: 'CHNK',
  bytes: pack([entries.length, 4], [4096, 4], ...entries.flat())
})
/** The first cells of one chunk have a tile, then whatever follows. */
const tiles = (present: number, ...rest: [number, 1 | 2 | 4][]) => ({
  tag: 'TILE',
  bytes: Uint8Array.from([present, ...Array<number>(127).fill(0), ...pack(...rest)])
})

describe('.pmap', () => {
  it('reads back the map that was written, whatever the size of its blocks', async () => {
    await fc.assert(
      fc.asyncProperty(
        tilesArbitrary,
        townsArbitrary,
        fc.integer({ min: 1, max: 9 }),
        async (plain, towns, chunksPerBlock) => {
          const map = mapOf(plain, towns)
          const bytes = await writePmap(map, { deflate, chunksPerBlock })
          expect(await read(bytes)).toEqual(map)
        }
      )
    )
  })

  it('writes the same bytes for the same map, whatever order its tiles came in', async () => {
    await fc.assert(
      fc.asyncProperty(tilesArbitrary, async (plain) => {
        const one = await writePmap(mapOf(plain), { deflate })
        expect(await writePmap(mapOf([...plain].reverse()), { deflate })).toEqual(one)
      })
    )
  })

  it('compresses and reads with what every browser has', async () => {
    const bytes = await writePmap(SAMPLE, { deflate: deflateWeb })
    expect(await readPmap(bytes, { inflate: inflateWeb })).toEqual(SAMPLE)
    expect(await read(bytes)).toEqual(SAMPLE)
    await expect(inflateWeb(deflate(new Uint8Array(1000)), 999)).rejects.toThrow('999 bytes')
  })

  it('refuses the file cut anywhere, with a byte more, or with a byte changed', async () => {
    const bytes = await writePmap(WHOLE, { deflate, chunksPerBlock: 2 })
    for (let length = 0; length < bytes.length; length++)
      await expect(read(bytes.subarray(0, length)), `cut at ${length}`).rejects.toThrow('pmap')
    await expect(read(Uint8Array.from([...bytes, 0]))).rejects.toThrow('were announced')
    const unnoticed: number[] = []
    for (let at = 0; at < bytes.length; at++) {
      const changed = Uint8Array.from(bytes)
      changed[at]! ^= 0x55
      const result = await read(changed).catch((error: Error) => error)
      if (result instanceof ParseError) continue
      // Deflate pads its last byte with bits that mean nothing: the map is still the same one.
      expect(result, `byte ${at}`).toEqual(WHOLE)
      unnoticed.push(at)
    }
    expect(unnoticed.length).toBeLessThanOrEqual(SECTIONS_OF_WHOLE) // at most one each
  })

  it('refuses a section it does not know, and one of the others given twice', async () => {
    const bytes = await writePmap(WHOLE, { deflate })
    const future = withSection(bytes, 'ATTR', pack([7, 4]))
    await expect(read(future)).rejects.toThrow('no section is called ATTR')
    const twice = withSection(bytes, 'DOOR', pack([0, 4]))
    await expect(read(twice)).rejects.toThrow('more than one DOOR section')
  })

  it('refuses before inflating what would take more than allowed', async () => {
    const inflating = vi.fn(inflate)
    const bytes = await writePmap(SAMPLE, { deflate })
    const reading = readPmap(bytes, { inflate: inflating, maxBytes: 100 })
    await expect(reading).rejects.toThrow('over the 100 allowed')
    expect(inflating).not.toHaveBeenCalled()
  })

  const oneChunk = directory(chunkEntry(0, 2, 1))
  const goodTiles = tiles(3, [1, 2], [0, 2], [106, 2], [0, 4], [0, 4])

  it('accepts the hand-made file that the ones below break', async () => {
    const map = await read(fileOf([INFO, oneChunk, goodTiles, NO_TOWNS]))
    expect([map.language, map.description]).toEqual(['en', ''])
    expect([...map.tiles.itemStart]).toEqual([0, 1, 1])
    expect([...map.items.sid]).toEqual([106])
  })

  it.each<[string, readonly Part[]]>([
    ['needs a CHNK', [goodTiles, NO_TOWNS]],
    ['needs a TOWN', [oneChunk, goodTiles]],
    ['more than one TOWN', [oneChunk, goodTiles, NO_TOWNS, NO_TOWNS]],
    ['0 tile blocks for 1 chunks', [oneChunk, NO_TOWNS]],
    ['blocks without chunks', [{ tag: 'CHNK', bytes: pack([0, 4], [0, 4]) }, NO_TOWNS]],
    ['does not list the 9 chunks', [{ tag: 'CHNK', bytes: pack([9, 4], [1, 4]) }, NO_TOWNS]],
    ['out of order', [directory(chunkEntry(1, 1, 0), chunkEntry(1, 1, 0)), goodTiles, NO_TOWNS]],
    ['off the map', [directory(chunkEntry(2048, 1, 0)), goodTiles, NO_TOWNS]],
    ['announces 0 tiles', [directory(chunkEntry(0, 0, 0)), goodTiles, NO_TOWNS]],
    ['announces 1025 tiles', [directory(chunkEntry(0, 1025, 0)), goodTiles, NO_TOWNS]],
    ['more tiles and items', [directory(chunkEntry(0, 1, 4e9)), goodTiles, NO_TOWNS]],
    ['the tiles it announces', [directory(chunkEntry(0, 1, 1)), goodTiles, NO_TOWNS]],
    ['the tiles it announces', [directory(chunkEntry(0, 3, 1)), goodTiles, NO_TOWNS]],
    ['the items it announces', [directory(chunkEntry(0, 2, 2)), goodTiles, NO_TOWNS]],
    ['TILE ends early', [oneChunk, tiles(3, [1, 2], [0, 2], [106, 2], [0, 4]), NO_TOWNS]],
    ['left over', [oneChunk, tiles(3, [1, 2], [0, 2], [9, 2], [0, 4], [0, 4], [0, 1]), NO_TOWNS]],
    ['3 values for 2', [oneChunk, tiles(3, [1, 2], [0, 2], [9, 2], [3, 4], [0, 4]), NO_TOWNS]],
    [
      'index 2 is out of order',
      [oneChunk, tiles(3, [1, 2], [0, 2], [9, 2], [1, 4], [2, 4], [1, 4], [0, 4]), NO_TOWNS]
    ],
    ['has 0 bytes, not 5', [oneChunk, goodTiles, { ...NO_TOWNS, bytes: pack(), size: 5 }]],
    [
      'on floor 16',
      [
        oneChunk,
        goodTiles,
        { tag: 'TOWN', bytes: pack([1, 4], [1, 4], [1, 2], [1, 2], [16, 1], [0, 2]) }
      ]
    ]
  ])('refuses a file that %s', async (message, parts) => {
    await expect(read(fileOf([INFO, ...parts]))).rejects.toThrow(message)
  })

  it('refuses a file that does not say its language', async () => {
    const parts = [oneChunk, goodTiles, NO_TOWNS]
    await expect(read(fileOf(parts))).rejects.toThrow('needs a INFO')
    const english = { tag: 'INFO', bytes: pack([2, 2], [0x4e45, 2], [0, 2]) }
    await expect(read(fileOf([english, ...parts]))).rejects.toThrow('"EN" is no language tag')
  })

  it('refuses another kind of file and another version', async () => {
    await expect(read(fileOf([NO_TOWNS], { magic: 'PMAX' }))).rejects.toThrow('Not a .pmap')
    await expect(read(fileOf([NO_TOWNS], { version: 2 }))).rejects.toThrow('version 2')
  })
})

describe('writePmap', () => {
  const broken = (change: (map: PmapMap) => Partial<PmapMap>) =>
    writePmap({ ...SAMPLE, ...change(SAMPLE) }, { deflate })

  it('refuses columns out of the order of the format', async () => {
    const { tiles: t, chunks: c, items: i } = SAMPLE
    await expect(
      broken(() => ({ tiles: { ...t, x: Uint16Array.from(t.x).reverse() } }))
    ).rejects.toThrow('order')
    await expect(broken(() => ({ tiles: { ...t, count: 3 } }))).rejects.toThrow('add up')
    await expect(broken(() => ({ items: { ...i, count: 1 } }))).rejects.toThrow('add up')
    const tileStart = Uint32Array.of(0, 0, 3, 4)
    await expect(broken(() => ({ chunks: { ...c, tileStart } }))).rejects.toThrow('has 0 tiles')
    const itemStart = Uint32Array.of(0, 3, 1, 4, 4)
    await expect(broken(() => ({ tiles: { ...t, itemStart } }))).rejects.toThrow('has -2 items')
  })

  it('refuses numbers that would be cut to fit', async () => {
    await expect(broken(() => ({ width: 0x1_0000 }))).rejects.toThrow('width')
    await expect(broken(() => ({ lineage: { otbMajor: -1, otbMinor: 0 } }))).rejects.toThrow('otb')
    const town = { id: 5, name: 'x'.repeat(0x1_0000), x: 0, y: 0, z: 0 }
    await expect(broken(() => ({ towns: [town] }))).rejects.toThrow('name of town 5')
    await expect(writePmap(SAMPLE, { deflate, chunksPerBlock: 0 })).rejects.toThrow('positive')
  })
})

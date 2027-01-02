import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PROPERTIES, inOrder, mapOf, plainTiles, tilesArbitrary } from '../tests/support/maps.js'
import { createPmapBuilder } from './pmap-builder.js'

const tile = (x: number, y: number, z = 7) => ({ x, y, z, flags: 0, items: [] })

describe('createPmapBuilder', () => {
  it('puts tiles by floor, chunk row, chunk column, row and column, whatever order they come in', () => {
    const tiles = [tile(40, 0), tile(1, 33), tile(3, 1), tile(2, 1), tile(9, 0), tile(500, 500, 6)]
    const map = mapOf(tiles)
    expect(plainTiles(map).map(({ x, y, z }) => [x, y, z])).toEqual([
      [500, 500, 6],
      [9, 0, 7],
      [2, 1, 7],
      [3, 1, 7],
      [40, 0, 7],
      [1, 33, 7]
    ])
    expect([...map.chunks.tileStart]).toEqual([0, 1, 4, 5, 6])
    expect([...map.chunks.x]).toEqual([15, 0, 1, 0])
    expect([...map.chunks.y]).toEqual([15, 0, 0, 1])
  })

  it('builds the same map as sorting the tiles as objects', () => {
    fc.assert(
      fc.property(tilesArbitrary, (tiles) => {
        expect(plainTiles(mapOf(tiles))).toEqual(inOrder(tiles))
      })
    )
  })

  it('grows past its first capacity', () => {
    const builder = createPmapBuilder()
    for (let n = 0; n < 3000; n++) {
      builder.tile(n % 100, Math.floor(n / 100), 0, n)
      builder.item(n, n % 256)
      builder.item(1)
    }
    const { tiles, items } = builder.build(PROPERTIES)
    expect([tiles.count, items.count]).toEqual([3000, 6000])
    for (let t = 0; t < tiles.count; t++) {
      const n = tiles.y[t]! * 100 + tiles.x[t]!
      const first = tiles.itemStart[t]!
      expect([tiles.flags[t], items.sid[first], items.amount[first]]).toEqual([n, n, n % 256])
    }
  })

  it('builds an empty map', () => {
    const { chunks, tiles, items, towns } = createPmapBuilder().build(PROPERTIES)
    expect([chunks.count, tiles.count, items.count, towns.length]).toEqual([0, 0, 0, 0])
    expect([chunks.tileStart.length, tiles.itemStart.length]).toEqual([1, 1])
  })

  it('builds the same map whatever order the things of its tiles came in', () => {
    const builder = createPmapBuilder()
    builder.tile(5, 5, 7)
    builder.tile(1, 1, 7)
    // In an item of a tile that came before others, one without items among them.
    const chest = builder.item(1740)
    builder.tile(2, 1, 7)
    builder.tile(3, 1, 7)
    builder.item(100, 0, { actionId: 7 })
    builder.contained(chest, 2148, 3, { actionId: 8 })
    const map = builder.build(PROPERTIES)
    expect([...map.contained.within]).toEqual([0])
    expect(map.actionIds).toEqual([
      { item: 1, value: 7 },
      { item: 2, value: 8 }
    ])
  })

  it('refuses a tile given twice, positions off the map and values that do not fit', () => {
    const builder = createPmapBuilder()
    expect(() => builder.item(100)).toThrow('needs a tile')
    builder.tile(1, 2, 3)
    expect(() => builder.tile(1, 2, 3)).toThrow('1,2,3 was given twice')
    expect(() => builder.tile(0x1_0000, 0, 0)).toThrow('x must be')
    expect(() => builder.tile(0, -1, 0)).toThrow('y must be')
    expect(() => builder.tile(0, 0, 16)).toThrow('z must be')
    expect(() => builder.tile(0, 0, 0, 1.5)).toThrow('flags must be')
    expect(() => builder.item(0x1_0000)).toThrow('sid must be')
    expect(() => builder.item(100, 256)).toThrow('amount must be')
  })
})

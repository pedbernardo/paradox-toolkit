import { Otbm, readHouseXml, readSpawnXml } from '@paradoxlab/otbm'
import type { OtbmDocumentItem, OtbmDocumentTile } from '@paradoxlab/otbm'
import { utf8, windows1252 } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PROPERTIES, mapOf, tilesArbitrary, townsArbitrary } from '../tests/support/maps.js'
import { createPmapBuilder } from './pmap-builder.js'
import { fromOtbm } from './pmap-otbm-import.js'
import { toOtbm } from './pmap-otbm-export.js'
import type { PmapBuilder, PmapItemMarks, PmapMap } from './types.js'

function build(body: (builder: PmapBuilder) => void, properties = {}): PmapMap {
  const builder = createPmapBuilder()
  body(builder)
  return builder.build({ ...PROPERTIES, ...properties })
}

const itemWith = (marks: PmapItemMarks, properties = {}): PmapMap =>
  build((builder) => {
    builder.tile(5, 5, 7)
    builder.item(100, 0, marks)
  }, properties)

const tileIn = (otbm: Uint8Array): OtbmDocumentTile => Otbm().load(otbm).getTile(5, 5, 7)!
const itemIn = (otbm: Uint8Array): OtbmDocumentItem => tileIn(otbm).items[0] as OtbmDocumentItem

/** All that an OTBM and the files beside it can say. */
const FULL = build(
  (builder) => {
    builder.tile(5, 5, 7, 0x01, 3)
    builder.item(4526)
    const chest = builder.item(1740, 0, { actionId: 1, uniqueId: 2, description: { text: 'Old.' } })
    const bag = builder.contained(chest, 1987, 0, { depot: 4 })
    builder.contained(bag, 2148, 50)
    builder.contained(bag, 1950, 0, { text: { text: 'Olá', author: 'Mago' } })
    builder.contained(chest, 2268, 0, { charges: 7 })
    builder.item(4526)
    builder.tile(600, 5, 6)
    builder.item(1387, 0, { teleport: { x: 1, y: 2, z: 3 } })
    builder.item(1209, 0, { door: 9 })
    builder.town({ id: 1, name: 'Port', x: 5, y: 5, z: 7 })
    builder.house({
      id: 3,
      name: 'Inn',
      rent: 5,
      guildhall: true,
      town: 1,
      entry: { x: 5, y: 6, z: 7 }
    })
    builder.house({ id: 4, name: '', rent: 0, guildhall: false })
    builder.spawn({ monster: 'rat', x: 600, y: 5, z: 6, respawnSeconds: { from: 9, to: 9 } })
    builder.spawn({ monster: 'bat', x: 5, y: 5, z: 7 })
    builder.npc({ npc: 'alice', x: 5, y: 5, z: 7, direction: 'west' })
    builder.npc({ npc: 'constructor', x: 6, y: 5, z: 7 })
  },
  { description: 'A test.' }
)

describe('toOtbm', () => {
  it.each([1, 3])('writes a map that comes back the same, for an OTB of major %i', (otbMajor) => {
    const map = { ...FULL, lineage: { otbMajor, otbMinor: 1 } }
    const names = { rat: 'Rat', alice: 'Alice of the Inn' }
    const { otbm, spawns, houses, omissions } = toOtbm(map, { names })
    expect(omissions).toEqual([])
    const back = fromOtbm(otbm, {
      language: 'en',
      spawns: spawns!,
      houses: houses!,
      names,
      defaultSpawnSeconds: 60
    })
    expect(back).toEqual({ map, omissions: [], repeatedUniqueIds: [] })
  })

  it('writes any tiles and towns that come back the same', () => {
    fc.assert(
      fc.property(tilesArbitrary, townsArbitrary, (tiles, towns) => {
        const map = mapOf(tiles, towns)
        const text = utf8
        const { otbm } = toOtbm(map, { text })
        expect(fromOtbm(otbm, { language: 'en', text }).map).toEqual(map)
      })
    )
  })

  it('names the files beside it, and only those there are', () => {
    const { spawns, houses, ...rest } = toOtbm(FULL, { spawnFile: 'a.xml', houseFile: 'b.xml' })
    expect(Otbm().load(rest.otbm).mapData.attributes).toEqual([
      { kind: 'description', value: 'A test.' },
      { kind: 'spawnFile', value: 'a.xml' },
      { kind: 'houseFile', value: 'b.xml' }
    ])
    expect(readSpawnXml(spawns!)).toHaveLength(4)
    expect(readHouseXml(houses!)).toHaveLength(2)
    expect(utf8.decode(houses!)).toContain('size="1"')

    const plain = toOtbm(itemWith({}))
    expect(Object.keys(plain)).toEqual(['otbm', 'omissions'])
    expect(Otbm().load(plain.otbm).mapData.attributes).toEqual([])
  })

  it('writes the version asked', () => {
    expect(Otbm().load(toOtbm(FULL).otbm).header.version).toBe(1)
    expect(Otbm().load(toOtbm(FULL, { version: 3 }).otbm).header.version).toBe(2)
  })

  it('writes one language, and tells of the others', () => {
    const map = build((builder) => {
      builder.tile(5, 5, 7)
      const translations = { es: 'Almacén', pt: 'Depósito' }
      builder.item(100, 0, { text: { text: 'Depot', translations } })
      builder.town({ id: 1, name: 'Port', translations: { es: 'Puerto' }, x: 1, y: 1, z: 7 })
      builder.house({ id: 1, name: 'Inn', rent: 0, guildhall: false })
    })
    const main = toOtbm(map)
    expect(itemIn(main.otbm).attributes).toEqual([{ kind: 'text', value: 'Depot' }])
    expect(main.omissions).toEqual([{ kind: 'translation', count: 3 }])
    const spanish = toOtbm(map, { language: 'es' })
    expect(itemIn(spanish.otbm).attributes).toEqual([{ kind: 'text', value: 'Almacén' }])
    expect(fromOtbm(spanish.otbm, { language: 'es' }).map.towns[0]!.name).toBe('Puerto')
    expect(readHouseXml(spanish.houses!)[0]!.name).toBe('Inn')
    expect(spanish.omissions).toEqual([{ kind: 'translation', count: 1 }])
    expect(() => toOtbm(map, { language: 'ES' })).toThrow('no language tag')
  })

  it('tells of what an OTBM has no place for', () => {
    const old = { lineage: { otbMajor: 1, otbMinor: 3 } }
    const { otbm, omissions } = toOtbm(
      itemWith({ mobility: 'fixed', charges: 256, depot: 0x1_0000 }, old)
    )
    expect(itemIn(otbm).attributes).toBeNull()
    expect(omissions).toEqual([
      { kind: 'charges', count: 1 },
      { kind: 'depot', count: 1 },
      { kind: 'mobility', count: 1 }
    ])
  })

  it('writes the middle of a range of time, and tells', () => {
    const map = build((builder) => {
      builder.spawn({ monster: 'rat', x: 1, y: 1, z: 7, respawnSeconds: { from: 10, to: 20 } })
      builder.spawn({ monster: 'bat', x: 2, y: 1, z: 7 })
    })
    const { spawns, omissions } = toOtbm(map, { defaultSpawnSeconds: 30 })
    const creatures = readSpawnXml(spawns!).flatMap((area) => area.creatures)
    expect(creatures.map(({ seconds }) => seconds)).toEqual([15, 30])
    expect(omissions).toEqual([{ kind: 'spawn:time-range', count: 1 }])
  })

  it('refuses a letter the codec has not, and a container no OTBM is read with', () => {
    const polish = itemWith({ text: { text: 'Łódź' } })
    expect(() => toOtbm(polish)).toThrow()
    expect(
      Otbm({ text: utf8 })
        .load(toOtbm(polish, { text: utf8 }).otbm)
        .stats().items
    ).toBe(1)
    expect(() => toOtbm(polish, { text: windows1252 })).toThrow()
    const full = build((builder) => {
      builder.tile(5, 5, 7)
      const chest = builder.item(1740)
      for (let n = 0; n < 1025; n++) builder.contained(chest, 100)
    })
    expect(() => toOtbm(full)).toThrow('holds 1025 items')
  })
})

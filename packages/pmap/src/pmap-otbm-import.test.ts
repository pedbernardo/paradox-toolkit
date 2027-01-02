import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { OtbmItemAttribute } from '@paradoxlab/otbm'
import { utf8 } from '@paradoxlab/utils'
import { describe, expect, it } from 'vitest'
import { plainTiles } from '../tests/support/maps.js'
import { emitTile, otbmOf, tileOtbm } from '../tests/support/otbm.js'
import { marksOf } from './pmap-marks.js'
import { fromOtbm } from './pmap-otbm-import.js'
import type { FromOtbmOptions } from './types.js'

const ENGLISH = { language: 'en' }

/** A tile of items with these attributes each. */
const withItems = (...items: readonly (readonly OtbmItemAttribute[])[]): Uint8Array =>
  tileOtbm((v) => {
    for (const attributes of items) {
      v.item(100, 'node', attributes)
      v.itemEnd()
    }
  })

describe('fromOtbm', () => {
  it('keeps tiles, flags, items in their order, amounts and towns', () => {
    const { map, omissions } = fromOtbm(
      otbmOf((v) => {
        v.area(256, 256, 7, null)
        emitTile(v, 300, 260, () => {
          v.item(4526, 'inline', null)
          v.itemEnd()
          v.item(2148, 'node', [{ kind: 'count', value: 60 }])
          v.itemEnd()
        })
        emitTile(v, 256, 256, () => {}, 0x09)
        v.areaEnd()
        v.list('towns')
        v.town({ id: 1, name: 'São Thaís', x: 300, y: 260, z: 7, tail: null })
        v.listEnd()
      }),
      ENGLISH
    )
    expect(map.lineage).toEqual({ otbMajor: 3, otbMinor: 57 })
    expect([map.width, map.height]).toEqual([1024, 512])
    expect([map.language, map.description]).toEqual(['en', 'Test'])
    expect(plainTiles(map)).toEqual([
      { x: 256, y: 256, z: 7, flags: 0x09, items: [] },
      {
        x: 300,
        y: 260,
        z: 7,
        flags: 0,
        items: [
          [4526, 0],
          [2148, 60]
        ]
      }
    ])
    expect(map.towns).toEqual([{ id: 1, name: 'São Thaís', x: 300, y: 260, z: 7 }])
    expect(omissions).toEqual([])
  })

  it('keeps all an item has', () => {
    const { map, omissions } = fromOtbm(
      withItems(
        [
          { kind: 'actionId', value: 1 },
          { kind: 'uniqueId', value: 2 },
          { kind: 'depotId', value: 0 },
          { kind: 'houseDoorId', value: 4 },
          { kind: 'teleport', x: 1, y: 2, z: 3 }
        ],
        [
          { kind: 'writtenBy', value: 'Mago' },
          { kind: 'text', value: 'once' },
          { kind: 'description', value: 'Worn.' },
          { kind: 'runeCharges', value: 5 }
        ],
        [{ kind: 'charges', value: 0 }]
      ),
      ENGLISH
    )
    expect([0, 1, 2].map((item) => marksOf(map, item))).toEqual([
      { actionId: 1, uniqueId: 2, depot: 0, door: 4, teleport: { x: 1, y: 2, z: 3 } },
      { text: { text: 'once', author: 'Mago' }, description: { text: 'Worn.' }, charges: 5 },
      { charges: 0 }
    ])
    expect(omissions).toEqual([])
  })

  it('takes an id of 0 and a text without a letter for none', () => {
    const { map, omissions } = fromOtbm(
      withItems([
        { kind: 'actionId', value: 0 },
        { kind: 'uniqueId', value: 0 },
        { kind: 'houseDoorId', value: 0 },
        { kind: 'text', value: '' },
        { kind: 'description', value: '' }
      ]),
      ENGLISH
    )
    expect(marksOf(map, 0)).toEqual({})
    expect(omissions).toEqual([])
  })

  it('keeps what lies in other items, with what it has', () => {
    const { map } = fromOtbm(
      tileOtbm((v) => {
        v.item(1740, 'node', null)
        v.item(1987, 'node', null)
        v.item(2148, 'node', [
          { kind: 'count', value: 9 },
          { kind: 'actionId', value: 7 }
        ])
        for (let open = 0; open < 3; open++) v.itemEnd()
        v.item(100, 'node', null)
        v.itemEnd()
      }),
      ENGLISH
    )
    expect(plainTiles(map)[0]!.items).toEqual([
      [1740, 0],
      [100, 0]
    ])
    expect([...map.contained.sid]).toEqual([1987, 2148])
    expect([...map.contained.within]).toEqual([0, 2])
    expect([...map.contained.amount]).toEqual([0, 9])
    expect(map.actionIds).toEqual([{ item: 3, value: 7 }])
  })

  it('tells of unique ids of more than one item, and keeps them', () => {
    const ids = [9, 5, 9, 9, 7, 5]
    const { map, repeatedUniqueIds } = fromOtbm(
      withItems(...ids.map((value) => [{ kind: 'uniqueId', value } as const])),
      ENGLISH
    )
    expect(map.uniqueIds.map(({ value }) => value)).toEqual(ids)
    expect(repeatedUniqueIds).toEqual([5, 9])
  })

  it('tells of what it has no place for', () => {
    const bytes = otbmOf(
      (v) => {
        v.area(256, 256, 7, null)
        v.tile(256, 256, 7, null, null, Uint8Array.of(200, 1))
        v.item(100, 'node', [
          { kind: 'duration', value: 1 },
          { kind: 'writtenBy', value: 'nobody' }
        ])
        v.itemEnd()
        v.tileEnd()
        v.tile(257, 256, 7, null, 0, null)
        v.tileEnd()
        v.areaEnd()
        v.list('waypoints')
        v.waypoint({ name: 'depot', x: 300, y: 261, z: 7, tail: null })
        v.listEnd()
        v.unknownNode(0x30, Uint8Array.of(0xfe, 0x30, 0xff))
      },
      2,
      [
        { kind: 'description', value: 'Made with an editor' },
        { kind: 'description', value: 'Mine' },
        { kind: 'spawnFile', value: 'a.xml' },
        { kind: 'houseFile', value: 'b.xml' },
        { kind: 'unknown', bytes: Uint8Array.of(99) }
      ]
    )
    const { map, omissions } = fromOtbm(bytes, ENGLISH)
    expect(map.description).toBe('Mine')
    expect(omissions.map(({ kind, count }) => `${kind} ${count}`)).toEqual([
      'attribute:duration 1',
      'attribute:writtenBy 1',
      'map:description 1',
      'map:houseFile 1',
      'map:spawnFile 1',
      'tile-of-house-0 1',
      'unknown-bytes:map 1',
      'unknown-bytes:tile 1',
      'unknown-node 1',
      'waypoint 1'
    ])
  })

  it('tells of counts of 0 where they say something', () => {
    const bytes = withItems([{ kind: 'count', value: 0 }])
    const told = [{ kind: 'attribute:count-of-0', count: 1 }]
    expect(fromOtbm(bytes, ENGLISH).omissions).toEqual(told)
    expect(fromOtbm(bytes, { ...ENGLISH, isStackable: () => true }).omissions).toEqual(told)
    expect(fromOtbm(bytes, { ...ENGLISH, isStackable: () => false }).omissions).toEqual([])
  })

  it('reads the inline counts of an OTBM v1 with the rule it is given', () => {
    const old = otbmOf((v) => {
      v.area(0, 0, 7, null)
      emitTile(v, 5, 5, () => {
        v.item(2148, 'node+inlineCount', [{ kind: 'count', value: 33 }])
        v.itemEnd()
      })
      v.areaEnd()
    }, 0)
    const { map } = fromOtbm(old, { ...ENGLISH, hasInlineCount: () => true })
    expect(plainTiles(map)[0]!.items).toEqual([[2148, 33]])
    expect(() => fromOtbm(old, ENGLISH)).toThrow()
  })

  it('refuses a map with the same tile twice, and what is no OTBM', () => {
    const twice = otbmOf((v) => {
      v.area(0, 0, 7, null)
      emitTile(v, 5, 5, () => {})
      emitTile(v, 5, 5, () => {})
      v.areaEnd()
    })
    expect(() => fromOtbm(twice, ENGLISH)).toThrow('5,5,7 was given twice')
    expect(() => fromOtbm(Uint8Array.of(1, 2, 3), ENGLISH)).toThrow('Not an OTBM')
  })
})

describe('the files beside an OTBM', () => {
  const empty = otbmOf(() => {})
  const convert = (xml: Partial<Record<'spawns' | 'houses', string>>, more = {}) => {
    const files = Object.entries(xml).map(([file, source]) => [file, utf8.encode(source)])
    const options: FromOtbmOptions = { ...ENGLISH, ...Object.fromEntries(files), ...more }
    return fromOtbm(empty, options)
  }

  it('put each creature on its tile, by its id', () => {
    const spawns = `<spawns>
      <spawn centerx="10" centery="10" centerz="7" radius="1">
        <monster name="Orc Warrior" x="0" y="0" spawntime="60"/>
      </spawn>
      <spawn centerx="20" centery="20" centerz="8" radius="5">
        <monster name="orc warrior" x="-1" y="1" spawntime="90" direction="1"/>
        <monster name="Bat" x="-1" y="1" spawntime="90"/>
        <monster name="Bat" x="0" y="0" spawntime="0"/>
        <npc name="Alice" x="-1" y="1" spawntime="60" direction="2" script="a.lua"/>
        <npc name="Bob" x="2" y="0" direction="9"/>
      </spawn>
    </spawns>`
    const names = { 'orc-warrior': 'Orc Warrior', alice: 'Alice' }
    const { map, omissions } = convert({ spawns }, { names, defaultSpawnSeconds: 60 })
    expect(map.spawns).toEqual([
      { monster: 'orc-warrior', x: 10, y: 10, z: 7 },
      { monster: 'Bat', x: 20, y: 20, z: 8 },
      { monster: 'orc-warrior', x: 19, y: 21, z: 8, respawnSeconds: { from: 90, to: 90 } }
    ])
    expect(map.npcs).toEqual([
      { npc: 'Bob', x: 22, y: 20, z: 8 },
      { npc: 'alice', x: 19, y: 21, z: 8, direction: 'south' }
    ])
    expect(omissions.map(({ kind, count }) => `${kind} ${count}`)).toEqual([
      'spawn:direction 2',
      'spawn:radius 1',
      'spawn:script 1',
      'spawn:second-monster-on-tile 1',
      'spawn:time-of-0 1'
    ])
  })

  it('refuse one name for two creatures', () => {
    const names = { orc: 'Orc', orc2: 'orc' }
    const spawns = '<spawns/>'
    expect(() => convert({ spawns }, { names })).toThrow('"orc" is the name of orc and orc2')
  })

  it('give the houses, with their tiles', () => {
    const houses = `<houses>
      <house name="Inn" houseid="42" entryx="1" entryy="2" entryz="7" rent="9" townid="3" guildhall="1" size="99"/>
      <house name="" houseid="7" entryx="0" entryy="0" entryz="0" rent="0" townid="0" beds="2"/>
    </houses>`
    const bytes = otbmOf((v) => {
      v.area(256, 256, 7, null)
      for (const [x, house] of [
        [257, 42],
        [256, 42],
        [258, 1]
      ] as const) {
        v.tile(x, 256, 7, null, house, null)
        v.tileEnd()
      }
      v.areaEnd()
    })
    const { map, omissions } = fromOtbm(bytes, { ...ENGLISH, houses: utf8.encode(houses) })
    expect(map.houses).toEqual([
      { id: 1, name: '', rent: 0, guildhall: false, tiles: Uint32Array.of(2) },
      { id: 7, name: '', rent: 0, guildhall: false, tiles: new Uint32Array() },
      {
        id: 42,
        name: 'Inn',
        entry: { x: 1, y: 2, z: 7 },
        town: 3,
        rent: 9,
        guildhall: true,
        tiles: Uint32Array.of(0, 1)
      }
    ])
    expect(omissions).toEqual([{ kind: 'house:beds', count: 1 }])
  })

  it('refuse a house given twice', () => {
    const houses = '<houses><house houseid="1"/><house houseid="1"/></houses>'
    expect(() => convert({ houses })).toThrow('house 1 twice')
  })
})

describe('the root entry', () => {
  it('reaches no OTServer parser and no Node module', () => {
    const packages = new Set<string>()
    const seen = new Set<string>()
    const visit = (file: string): void => {
      if (seen.has(file)) return
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      for (const [, from] of source.matchAll(/^(?:import|export)(?! type)[^'"]*from '([^']+)'/gm)) {
        if (from!.startsWith('./')) visit(join(dirname(file), from!.replace(/\.js$/, '.ts')))
        else packages.add(from!)
      }
    }
    visit(join(import.meta.dirname, 'index.ts'))
    expect([...packages]).toEqual(['@paradoxlab/utils'])
    expect(seen.size).toBeGreaterThan(4)
  })
})

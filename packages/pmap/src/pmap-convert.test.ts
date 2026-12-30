import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Otbm } from '@paradoxlab/otbm'
import type { OtbmSource, OtbmVisitor } from '@paradoxlab/otbm'
import { describe, expect, it } from 'vitest'
import { plainTiles } from '../tests/support/maps.js'
import { convertOtbm } from './pmap-convert.js'

const HEADER = {
  identifier: 0,
  version: 2,
  width: 1024,
  height: 512,
  otbMajor: 3,
  otbMinor: 57,
  rootType: 0,
  tail: null
}

/** An OTBM whose map data holds what `body` emits. */
function otbmOf(body: (visitor: Required<OtbmVisitor>) => void, version = 2): Uint8Array {
  const source: OtbmSource = {
    *emit(visitor) {
      const all = visitor as Required<OtbmVisitor>
      all.header({ ...HEADER, version })
      all.mapData({ attributes: [{ kind: 'description', value: 'Test' }] })
      body(all)
      all.mapDataEnd()
      all.end(null)
      yield
    }
  }
  return Otbm({ hasInlineCount: () => true }).write(source)
}

/** One tile with some items, the simplest way through the events. */
function tile(v: Required<OtbmVisitor>, x: number, y: number, body: () => void, flags = 0): void {
  v.tile(x, y, 7, flags === 0 ? null : flags, null, null)
  body()
  v.tileEnd()
}

const RICH = otbmOf((v) => {
  v.area(256, 256, 7, null)
  tile(v, 300, 260, () => {
    v.item(4526, 'inline', null)
    v.itemEnd()
    v.item(1988, 'node', [{ kind: 'actionId', value: 1001 }])
    v.item(2148, 'node', [{ kind: 'count', value: 100 }])
    v.itemEnd()
    v.item(1987, 'node', null)
    v.item(2148, 'node', null)
    v.itemEnd()
    v.itemEnd()
    v.itemEnd()
    v.item(2148, 'node', [
      { kind: 'count', value: 60 },
      { kind: 'text', value: 'mine' }
    ])
    v.itemEnd()
  })
  tile(
    v,
    256,
    256,
    () => {
      v.item(1387, 'node', [{ kind: 'teleport', x: 1, y: 2, z: 3 }])
      v.itemEnd()
    },
    0x09
  )
  v.tile(257, 256, 7, 0x01, 42, null)
  v.tileEnd()
  v.areaEnd()
  v.list('towns')
  v.town({ id: 1, name: 'São Thaís', x: 300, y: 260, z: 7, tail: null })
  v.listEnd()
  v.list('waypoints')
  v.waypoint({ name: 'depot', x: 300, y: 261, z: 7, tail: null })
  v.listEnd()
})

describe('convertOtbm', () => {
  it('keeps the town each depot is of, with the item that opens it', () => {
    const { map, omissions } = convertOtbm(
      otbmOf((v) => {
        v.area(256, 256, 7, null)
        tile(v, 300, 260, () => {
          v.item(4526, 'inline', null)
          v.itemEnd()
          v.item(2589, 'node', [
            { kind: 'depotId', value: 3 },
            { kind: 'actionId', value: 7 }
          ])
          v.itemEnd()
        })
        tile(v, 256, 256, () => {
          v.item(2589, 'node', [{ kind: 'depotId', value: 1 }])
          v.itemEnd()
        })
        v.areaEnd()
      })
    )
    expect(map.depots).toEqual([
      { item: 0, town: 1 },
      { item: 2, town: 3 }
    ])
    expect(omissions).not.toContainEqual(expect.objectContaining({ kind: 'attribute:depotId' }))
  })

  it('keeps where a teleport takes to', () => {
    const { map, omissions } = convertOtbm(RICH)
    expect(map.teleports).toEqual([{ item: 0, to: { x: 1, y: 2, z: 3 } }])
    expect(omissions).not.toContainEqual(expect.objectContaining({ kind: 'attribute:teleport' }))
  })

  it('keeps what is written on an item and who wrote it, and tells of who wrote nothing', () => {
    const { map, omissions } = convertOtbm(
      otbmOf((v) => {
        v.area(256, 256, 7, null)
        tile(v, 256, 256, () => {
          v.item(4526, 'inline', null)
          v.itemEnd()
          v.item(1429, 'node', [{ kind: 'text', value: 'São Thaís' }])
          v.itemEnd()
          v.item(1950, 'node', [
            { kind: 'writtenBy', value: 'Mago' },
            { kind: 'text', value: 'once' }
          ])
          v.itemEnd()
          v.item(1950, 'node', [
            { kind: 'writtenBy', value: 'Mago' },
            { kind: 'text', value: '' }
          ])
          v.itemEnd()
        })
        v.areaEnd()
      })
    )
    expect(map.texts).toEqual([
      { item: 1, text: 'São Thaís', author: '' },
      { item: 2, text: 'once', author: 'Mago' }
    ])
    const ofItems = omissions.filter(({ kind }) => kind.startsWith('attribute:'))
    expect(ofItems).toEqual([{ kind: 'attribute:writtenBy', count: 1 }])
  })

  it('keeps tiles, flags, items in their order, amounts and towns', () => {
    const { map } = convertOtbm(RICH)
    expect(map.lineage).toEqual({ otbMajor: 3, otbMinor: 57 })
    expect([map.width, map.height]).toEqual([1024, 512])
    expect(plainTiles(map)).toEqual([
      { x: 256, y: 256, z: 7, flags: 0x09, items: [[1387, 0]] },
      { x: 257, y: 256, z: 7, flags: 0x01, items: [] },
      {
        x: 300,
        y: 260,
        z: 7,
        flags: 0,
        items: [
          [4526, 0],
          [1988, 0],
          [2148, 60]
        ]
      }
    ])
    expect(map.towns).toEqual([{ id: 1, name: 'São Thaís', x: 300, y: 260, z: 7 }])
  })

  it('tells everything it leaves out', () => {
    expect(convertOtbm(RICH).omissions).toEqual([
      { kind: 'attribute:actionId', count: 1 },
      { kind: 'contained-item', count: 3 },
      { kind: 'house-tile', count: 1 },
      { kind: 'map:description', count: 1 },
      { kind: 'waypoint', count: 1 }
    ])
  })

  it('tells of bytes and nodes the OTBM reader does not know', () => {
    const strange = otbmOf((v) => {
      v.area(256, 256, 7, null)
      v.tile(256, 256, 7, null, null, Uint8Array.of(200, 1))
      v.tileEnd()
      v.areaEnd()
      v.unknownNode(0x30, Uint8Array.of(0xfe, 0x30, 0xff))
    })
    expect(convertOtbm(strange).omissions).toEqual([
      { kind: 'map:description', count: 1 },
      { kind: 'unknown-bytes:tile', count: 1 },
      { kind: 'unknown-node', count: 1 }
    ])
  })

  it('reads the inline counts of an OTBM v1 with the rule it is given', () => {
    const old = otbmOf((v) => {
      v.area(0, 0, 7, null)
      tile(v, 5, 5, () => {
        v.item(2148, 'node+inlineCount', [{ kind: 'count', value: 33 }])
        v.itemEnd()
      })
      v.areaEnd()
    }, 0)
    const { map } = convertOtbm(old, { hasInlineCount: () => true })
    expect(plainTiles(map)[0]!.items).toEqual([[2148, 33]])
    expect(() => convertOtbm(old)).toThrow()
  })

  it('refuses a map with the same tile twice, and what is no OTBM', () => {
    const twice = otbmOf((v) => {
      v.area(0, 0, 7, null)
      tile(v, 5, 5, () => {})
      tile(v, 5, 5, () => {})
      v.areaEnd()
    })
    expect(() => convertOtbm(twice)).toThrow('5,5,7 was given twice')
    expect(() => convertOtbm(Uint8Array.of(1, 2, 3))).toThrow('Not an OTBM')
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

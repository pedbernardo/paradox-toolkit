import { deflateSync, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fixtures, readFixture } from '@paradoxlab/fixtures'
import { Otb, inlineCountOf } from '@paradoxlab/otb'
import { Otbm, compareOtbm, readHouseXml, readSpawnXml } from '@paradoxlab/otbm'
import type {
  OtbmDocument,
  OtbmDocumentEntry,
  OtbmDocumentItem,
  OtbmDocumentTile,
  OtbmItemAttribute,
  OtbmMapDataAttribute,
  OtbmSource,
  OtbmSpawnArea,
  OtbmVisitor
} from '@paradoxlab/otbm'
import { fromOtbm } from '../src/pmap-otbm-import.js'
import { readPmap } from '../src/pmap-reader.js'
import { toOtbm } from '../src/pmap-otbm-export.js'
import { writePmap } from '../src/pmap-writer.js'

const NOT_KEPT = new Set([
  'duration',
  'decayState',
  'writtenDate',
  'sleeperGuid',
  'sleepStart',
  'unknown'
])
/** Kinds for which a 0 or an empty string is the same as not having it. */
const NOTHING_WHEN_EMPTY = new Set(['actionId', 'uniqueId', 'houseDoorId', 'text', 'description'])

/** Tiles compared at once: two documents of the largest maps do not fit in memory. */
const TILES_PER_PART = 1_500_000

/** One part of the tiles of an OTBM, by their place; the first has all that is not a tile too. */
function partOf(bytes: Uint8Array, otbm: ReturnType<typeof Otbm>, part: number, parts: number) {
  const source: OtbmSource = {
    *emit(visitor) {
      const to = visitor as Required<OtbmVisitor>
      const isFirst = part === 0
      let isIn = false
      let isOnTile = false
      yield* otbm.source(bytes).emit({
        ...to,
        mapData: (data) => to.mapData(isFirst ? data : { attributes: [] }),
        area: (x, y, z, tail) => to.area(x, y, z, isFirst ? tail : null),
        tile(x, y, ...rest) {
          isOnTile = true
          isIn = ((x >> 5) + (y >> 5)) % parts === part
          if (isIn) to.tile(x, y, ...rest)
        },
        tileEnd() {
          if (isIn) to.tileEnd()
          isOnTile = false
        },
        item: (...item) => void (isIn && to.item(...item)),
        itemEnd: () => void (isIn && to.itemEnd()),
        list: (kind) => void (isFirst && to.list(kind)),
        listEnd: () => void (isFirst && to.listEnd()),
        town: (town) => void (isFirst && to.town(town)),
        waypoint: (waypoint) => void (isFirst && to.waypoint(waypoint)),
        end: (trailing) => to.end(isFirst ? trailing : null),
        unknownNode: (type, raw) => void ((isOnTile ? isIn : isFirst) && to.unknownNode(type, raw))
      })
    }
  }
  return otbm.load(otbm.write(source))
}

/** Takes out of an OTBM all that is known not to come back, and counts it as the converter must. */
function dropLosses(
  document: OtbmDocument,
  files: { spawns: boolean; houses: boolean },
  lost = new Map<string, number>()
): void {
  const lose = (kind: string, times = 1): void => {
    if (times > 0) lost.set(kind, (lost.get(kind) ?? 0) + times)
  }

  const keptOf = (attributes: readonly OtbmItemAttribute[]): OtbmItemAttribute[] => {
    const hasText = attributes.some(
      (attribute) => attribute.kind === 'text' && attribute.value !== ''
    )
    return attributes.flatMap((attribute): OtbmItemAttribute[] => {
      const { kind } = attribute
      const value = 'value' in attribute ? attribute.value : undefined
      if (NOT_KEPT.has(kind)) return (lose(`attribute:${kind}`), [])
      if (kind === 'count' && value === 0) return (lose('attribute:count-of-0'), [])
      const isOfNobody = kind === 'writtenBy' && value === ''
      if (isOfNobody) return []
      if (kind === 'writtenBy' && !hasText) return (lose('attribute:writtenBy'), [])
      if (NOTHING_WHEN_EMPTY.has(kind) && (value === 0 || value === '')) return []
      if (kind === 'runeCharges' || kind === 'charges')
        return [{ kind: 'charges', value: attribute.value }]
      return [attribute]
    })
  }
  const clean = (item: OtbmDocumentItem): void => {
    if (item.attributes !== null) item.attributes = keptOf(item.attributes)
    for (const child of item.children ?? []) if (child.kind === 'item') clean(child)
  }

  const cleanTile = (tile: OtbmDocumentTile): void => {
    if (tile.houseId === 0) {
      lose('tile-of-house-0')
      tile.houseId = null
    }
    if (tile.tail !== null) {
      lose('unknown-bytes:tile')
      tile.tail = null
    }
    for (const item of tile.items) if (item.kind === 'item') clean(item)
  }

  const descriptions = document.mapData.attributes.filter(({ kind }) => kind === 'description')
  lose('map:description', descriptions.length - 1)
  const attributes: OtbmMapDataAttribute[] = descriptions.slice(-1)
  for (const { kind } of document.mapData.attributes) {
    const isGiven = kind === 'spawnFile' ? files.spawns : files.houses
    if ((kind === 'spawnFile' || kind === 'houseFile') && !isGiven) lose(`map:${kind}`)
  }
  document.mapData = { attributes }
  if (document.trailing !== null) lose('unknown-bytes:end')
  const isKept = (entry: OtbmDocumentEntry): boolean => {
    if (entry.kind === 'unknown') lose('unknown-node')
    const isWaypoints = entry.kind === 'list' && entry.list === 'waypoints'
    if (isWaypoints) lose('waypoint', entry.children.length)
    return entry.kind !== 'unknown' && !isWaypoints
  }
  for (const group of ['beforeMapData', 'entries', 'afterMapData'] as const) {
    document[group] = document[group].filter(isKept)
    for (const entry of document[group]) {
      if (entry.kind !== 'area') continue
      if (entry.tail !== null) lose('unknown-bytes:area')
      entry.tiles = entry.tiles.filter((tile) => {
        if (tile.kind === 'unknown') {
          lose('unknown-node')
          return false
        }
        cleanTile(tile)
        return true
      })
    }
  }
}

/** A spawn without a time takes the one the export is given, which is this by default. */
const DEFAULT_SECONDS = 60

/** What a server makes of a spawn file: who stands where, whatever spawn it is in. */
const creaturesIn = (areas: readonly OtbmSpawnArea[]): string[] =>
  areas.flatMap(({ z, creatures }) =>
    creatures.map(({ kind, name, x, y, seconds }) => {
      const time = kind === 'monster' ? seconds || DEFAULT_SECONDS : 'any time'
      return `${kind} ${name} at ${x},${y},${z} after ${time}`
    })
  )

describe('real maps to .pmap and back', () => {
  for (const { id } of fixtures().manifest.maps) {
    const fixture = fixtures().mapFixture(id)
    it.skipIf(fixture === undefined)(
      `${id}: all but what is told`,
      async () => {
        const { map: file, itemsFile, otbm, spawn, house } = fixture!
        const bytes = readFixture(file)
        const reading =
          otbm === 1 && itemsFile !== undefined
            ? { hasInlineCount: inlineCountOf(Otb().load(readFixture(itemsFile))) }
            : {}
        const files = {
          ...(spawn === undefined ? {} : { spawns: readFixture(spawn) }),
          ...(house === undefined ? {} : { houses: readFixture(house) })
        }
        const imported = fromOtbm(bytes, { ...reading, ...files, language: 'en' })
        const stored = await writePmap(imported.map, { deflate: (data) => deflateSync(data) })
        const map = await readPmap(stored, {
          inflate: (data, size) => inflateSync(data, { maxOutputLength: size })
        })
        const exported = toOtbm(map)
        expect(exported.omissions).toEqual([])

        const lost = new Map<string, number>()
        const parts = Math.ceil(map.tiles.count / TILES_PER_PART)
        for (let part = 0; part < parts; part++) {
          const before = partOf(bytes, Otbm(reading), part, parts)
          const after = partOf(exported.otbm, Otbm(), part, parts)
          dropLosses(before, { spawns: spawn !== undefined, houses: house !== undefined }, lost)
          dropLosses(after, { spawns: true, houses: true })
          before.header = { ...before.header, version: after.header.version }
          expect(compareOtbm(before, after, { limit: 5 })).toEqual([])
        }
        const told = imported.omissions.filter(({ kind }) => !/^(spawn|house):/.test(kind))
        expect(told).toEqual(
          [...lost]
            .map(([kind, count]) => ({ kind, count }))
            .sort((a, b) => (a.kind < b.kind ? -1 : 1))
        )

        if (house !== undefined) {
          const houses = readHouseXml(readFixture(house)).map((one) => ({ ...one, extra: {} }))
          const ids = new Set(houses.map((one) => one.id))
          const back = readHouseXml(exported.houses ?? Buffer.from('<houses/>')).filter((one) =>
            ids.has(one.id)
          )
          expect(back).toEqual(houses.sort((one, other) => one.id - other.id))
        }
        if (spawn !== undefined) {
          const areas = readSpawnXml(readFixture(spawn))
          const creatures = creaturesIn(areas)
          const written = exported.spawns ?? Buffer.from('<spawns/>')
          const back = new Set(creaturesIn(readSpawnXml(written)))
          const timeless = areas
            .flatMap((area) => area.creatures)
            .filter(({ kind, seconds }) => kind === 'monster' && seconds === 0).length
          const toldTimeless = imported.omissions.find(({ kind }) => kind === 'spawn:time-of-0')
          expect(toldTimeless?.count ?? 0).toBe(timeless)
          const second = imported.omissions
            .filter(({ kind }) => kind.startsWith('spawn:second-'))
            .reduce((sum, { count }) => sum + count, 0)
          const missing = creatures.filter((creature) => !back.has(creature))
          expect(missing.length).toBeLessThanOrEqual(second)
          expect(creatures.length - map.spawns.length - map.npcs.length).toBe(second)
        }
      },
      600_000
    )
  }
})

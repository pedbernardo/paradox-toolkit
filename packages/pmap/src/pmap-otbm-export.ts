import { DEFAULT_OTBM_LIMITS, Otbm, writeHouseXml, writeSpawnXml } from '@paradoxlab/otbm'
import type {
  OtbmItemAttribute,
  OtbmMapDataAttribute,
  OtbmSource,
  OtbmSpawnArea,
  OtbmSpawnCreature,
  OtbmVisitor
} from '@paradoxlab/otbm'
import { U16_MAX } from './pmap-config.js'
import { contentsOf } from './pmap-contained.js'
import { checkLanguage, nameIn, textIn } from './pmap-languages.js'
import { MARKS, marksOf } from './pmap-marks.js'
import { DIRECTIONS } from './pmap-places.js'
import { createOmissions } from './pmap-otbm-omissions.js'
import type { Omissions } from './pmap-otbm-omissions.js'
import type { PmapItemMarks, PmapMap, ToOtbmOptions, ToOtbmResult } from './types.js'

/** Chunks on each side of a tile area of an OTBM, as a shift. */
const AREA_SHIFT = 3
const AREA_MASK = 0xff00
/** The first OTB major whose servers keep charges apart from the ones of runes. */
const CHARGES_OTB_MAJOR = 3
const RUNE_CHARGES_MAX = 0xff
const DEFAULT_SPAWN_SECONDS = 60

/**
 * Writes a map as an OTBM and the files beside it. Whatever they do not hold is counted by kind. It
 * throws `UnencodableTextError` for a letter the codec of the strings does not have.
 */
export function toOtbm(map: PmapMap, options: ToOtbmOptions = {}): ToOtbmResult {
  const { text, language = map.language } = options
  checkLanguage(language)
  const omissions = createOmissions()
  omissions.add('mobility', map.mobilities.length)
  omissions.add('translation', translationsLeftOut(map, language))

  const hasCreatures = map.spawns.length + map.npcs.length > 0
  const hasHouses = map.houses.length > 0
  const attributes: OtbmMapDataAttribute[] = []
  if (map.description !== '') attributes.push({ kind: 'description', value: map.description })
  if (hasCreatures)
    attributes.push({ kind: 'spawnFile', value: options.spawnFile ?? 'map-spawn.xml' })
  if (hasHouses) attributes.push({ kind: 'houseFile', value: options.houseFile ?? 'map-house.xml' })

  const version = (options.version ?? 2) - 1
  const source = sourceOf(map, { attributes, version, language, omissions })
  const otbm = Otbm(text === undefined ? {} : { text }).write(source)
  return {
    otbm,
    ...(hasCreatures ? { spawns: writeSpawnXml(creaturesOf(map, options, omissions)) } : {}),
    ...(hasHouses ? { houses: housesOf(map, language) } : {}),
    omissions: omissions.list()
  }
}

/** Counts what is said in languages other than the one written. */
function translationsLeftOut(map: PmapMap, language: string): number {
  let count = 0
  for (const { translations = {} } of [
    ...map.texts,
    ...map.descriptions,
    ...map.towns,
    ...map.houses
  ])
    count += Object.keys(translations).filter((tag) => tag !== language).length
  return count
}

type Writing = {
  readonly attributes: readonly OtbmMapDataAttribute[]
  readonly version: number
  readonly language: string
  readonly omissions: Omissions
}

function sourceOf(map: PmapMap, { attributes, version, language, omissions }: Writing): OtbmSource {
  const { tiles, items, contained, lineage, width, height } = map
  // Nearly no item has anything to look up.
  const isPlain = new Uint8Array(items.count + contained.count).fill(1)
  for (const { list } of MARKS) for (const { item } of map[list]) isPlain[item] = 0
  for (const container of contained.within) isPlain[container] = 0
  const houseOf = new Map<number, number>()
  for (const { id, tiles: ofHouse } of map.houses) for (const tile of ofHouse) houseOf.set(tile, id)

  return { emit }

  function* emit(visitor: OtbmVisitor): Generator<void, void, undefined> {
    const to = visitor as Required<OtbmVisitor>
    to.header({ identifier: 0, version, width, height, ...lineage, rootType: 0, tail: null })
    to.mapData({ attributes })
    for (const chunks of areasOf(map)) {
      const first = map.chunks.tileStart[chunks[0]!]!
      to.area(tiles.x[first]! & AREA_MASK, tiles.y[first]! & AREA_MASK, tiles.z[first]!, null)
      for (const chunk of chunks) {
        const end = map.chunks.tileStart[chunk + 1]!
        for (let tile = map.chunks.tileStart[chunk]!; tile < end; tile++) emitTile(to, tile)
      }
      to.areaEnd()
      yield
    }
    to.list('towns')
    for (const { id, x, y, z, ...town } of map.towns)
      to.town({ id, name: nameIn(town, language), x, y, z, tail: null })
    to.listEnd()
    to.mapDataEnd()
    to.end(null)
  }

  function emitTile(to: Required<OtbmVisitor>, tile: number): void {
    const flags = tiles.flags[tile]!
    const house = houseOf.get(tile) ?? null
    to.tile(tiles.x[tile]!, tiles.y[tile]!, tiles.z[tile]!, flags === 0 ? null : flags, house, null)
    const first = tiles.itemStart[tile]!
    const end = tiles.itemStart[tile + 1]!
    for (let item = first; item < end; item++) {
      const amount = items.amount[item]!
      const isBare = isPlain[item] === 1 && amount === 0
      if (!isBare) {
        emitItem(to, item, items.sid[item]!, amount)
        continue
      }
      // The ground goes inside the tile, as editors write it, in half the bytes.
      to.item(items.sid[item]!, item === first ? 'inline' : 'node', null)
      to.itemEnd()
    }
    to.tileEnd()
  }

  function emitItem(to: Required<OtbmVisitor>, item: number, sid: number, amount: number): void {
    const marks = isPlain[item] === 1 ? {} : marksOf(map, item)
    const written = attributesOf(marks, amount)
    to.item(sid, 'node', written.length === 0 ? null : written)
    if (isPlain[item] === 0) {
      const contents = contentsOf(map, item)
      const count = contents.end - contents.first
      if (count > DEFAULT_OTBM_LIMITS.containerChildren)
        throw new RangeError(`Item ${item} holds ${count} items, more than an OTBM is read with`)
      for (let inner = contents.first; inner < contents.end; inner++) {
        const entry = inner - items.count
        emitItem(to, inner, contained.sid[entry]!, contained.amount[entry]!)
      }
    }
    to.itemEnd()
  }

  function attributesOf(marks: PmapItemMarks, amount: number): OtbmItemAttribute[] {
    const { depot, text, description, teleport, actionId, uniqueId, charges, door } = marks
    const written: OtbmItemAttribute[] = []
    if (amount !== 0) written.push({ kind: 'count', value: amount })
    if (charges !== undefined) {
      const kind = lineage.otbMajor < CHARGES_OTB_MAJOR ? 'runeCharges' : 'charges'
      if (kind === 'runeCharges' && charges > RUNE_CHARGES_MAX) omissions.add('charges')
      else written.push({ kind, value: charges })
    }
    if (actionId !== undefined) written.push({ kind: 'actionId', value: actionId })
    if (uniqueId !== undefined) written.push({ kind: 'uniqueId', value: uniqueId })
    if (text !== undefined) {
      written.push({ kind: 'text', value: textIn(text, language) })
      if (text.author) written.push({ kind: 'writtenBy', value: text.author })
    }
    if (description !== undefined)
      written.push({ kind: 'description', value: textIn(description, language) })
    if (teleport !== undefined) written.push({ kind: 'teleport', ...teleport })
    if (depot !== undefined) {
      if (depot > U16_MAX) omissions.add('depot')
      else written.push({ kind: 'depotId', value: depot })
    }
    if (door !== undefined) written.push({ kind: 'houseDoorId', value: door })
    return written
  }
}

/** The chunks of each tile area of an OTBM, which is 8 by 8 of them. */
function areasOf({ chunks }: PmapMap): number[][] {
  const areas = new Map<string, number[]>()
  for (let c = 0; c < chunks.count; c++) {
    const key = `${chunks.x[c]! >> AREA_SHIFT},${chunks.y[c]! >> AREA_SHIFT},${chunks.z[c]!}`
    const area = areas.get(key)
    if (area === undefined) areas.set(key, [c])
    else area.push(c)
  }
  return [...areas.values()]
}

/** Every creature in a spawn of its own, by the name the files have for it. */
function creaturesOf(
  { spawns, npcs }: PmapMap,
  { names = {}, defaultSpawnSeconds = DEFAULT_SPAWN_SECONDS }: ToOtbmOptions,
  omissions: Omissions
): OtbmSpawnArea[] {
  const nameOf = (id: string): string => (Object.hasOwn(names, id) ? names[id]! : id)
  const areaOf = (
    { x, y, z }: { readonly x: number; readonly y: number; readonly z: number },
    creature: Omit<OtbmSpawnCreature, 'x' | 'y' | 'extra'>
  ): OtbmSpawnArea => ({ x, y, z, radius: 1, creatures: [{ ...creature, x, y, extra: {} }] })

  return [
    ...spawns.map((spawn) => {
      const { from, to } = spawn.respawnSeconds ?? {
        from: defaultSpawnSeconds,
        to: defaultSpawnSeconds
      }
      if (from !== to) omissions.add('spawn:time-range')
      const seconds = Math.round((from + to) / 2)
      const name = nameOf(spawn.monster)
      return areaOf(spawn, { kind: 'monster', name, seconds, direction: null })
    }),
    ...npcs.map((placed) => {
      const { npc, direction: facing } = placed
      const direction = facing === undefined ? null : DIRECTIONS.indexOf(facing)
      const name = nameOf(npc)
      return areaOf(placed, { kind: 'npc', name, seconds: defaultSpawnSeconds, direction })
    })
  ]
}

function housesOf({ houses }: PmapMap, language: string): Uint8Array {
  const sizes = new Map(houses.map(({ id, tiles }) => [id, tiles.length]))
  const written = houses.map(({ id, entry, town, rent, guildhall, ...house }) => ({
    id,
    name: nameIn(house, language),
    entry: entry ?? { x: 0, y: 0, z: 0 },
    rent,
    townId: town ?? 0,
    guildhall,
    extra: {}
  }))
  return writeHouseXml(written, (id) => sizes.get(id)!)
}

import { Otbm, readHouseXml, readSpawnXml } from '@paradoxlab/otbm'
import type { OtbmHeader, OtbmItemAttribute, OtbmSpawnArea } from '@paradoxlab/otbm'
import { ParseError } from '@paradoxlab/utils'
import { placeOf } from './pmap-check.js'
import { createPmapBuilder } from './pmap-builder.js'
import { DIRECTIONS } from './pmap-places.js'
import { createOmissions, creatureIds } from './pmap-otbm-omissions.js'
import type { Omissions } from './pmap-otbm-omissions.js'
import type {
  FromOtbmOptions,
  FromOtbmResult,
  PmapBuilder,
  PmapHouseProperties,
  PmapItemMarks
} from './types.js'

/** House tiles of a map that says so without saying of which house. */
const NO_HOUSE = 0

/**
 * Reads an OTBM, and the files beside it when given, into a map, straight from its events, with no
 * object per tile. Whatever a `.pmap` does not hold is counted by kind.
 */
export function fromOtbm(bytes: Uint8Array, options: FromOtbmOptions): FromOtbmResult {
  const builder = createPmapBuilder()
  const omissions = createOmissions()
  const omitTail = (where: string, tail: Uint8Array | null): void => {
    if (tail !== null) omissions.add(`unknown-bytes:${where}`)
  }
  const isPile = options.isStackable ?? (() => true)
  const houses = housesIn(options, omissions)
  let header: OtbmHeader | undefined
  let description = ''
  // What the builder knows each open item by, the one on the tile first.
  const open: number[] = []

  const addItem = (sid: number, attributes: readonly OtbmItemAttribute[] | null): number => {
    const { amount, marks } = attributes === null ? BARE : readAttributes(sid, attributes)
    const container = open.at(-1)
    return container === undefined
      ? builder.item(sid, amount, marks)
      : builder.contained(container, sid, amount, marks)
  }

  const readAttributes = (sid: number, attributes: readonly OtbmItemAttribute[]) => {
    const { amount, marks, author, others } = sorted(attributes)
    for (const kind of others) omissions.add(`attribute:${kind}`)
    const isEmptyPile = amount === 0 && isPile(sid)
    if (isEmptyPile) omissions.add('attribute:count-of-0')
    const isAuthorOfNothing = author !== '' && marks.text === undefined
    if (isAuthorOfNothing) omissions.add('attribute:writtenBy')
    return { amount: amount ?? 0, marks }
  }

  Otbm(options).read(bytes, {
    header(read) {
      header = read
      omitTail('header', read.tail)
    },
    mapData({ attributes }) {
      // Editors sign the map with a description of their own before the one of its author.
      const descriptions = attributes.filter(({ kind }) => kind === 'description')
      omissions.add('map:description', descriptions.length - 1)
      for (const attribute of attributes) {
        if (attribute.kind === 'description') description = attribute.value
        else if (attribute.kind === 'unknown') omissions.add('unknown-bytes:map')
        else if (attribute.kind === 'spawnFile' && options.spawns === undefined)
          omissions.add('map:spawnFile')
        else if (attribute.kind === 'houseFile' && options.houses === undefined)
          omissions.add('map:houseFile')
      }
    },
    area: (_x, _y, _z, tail) => omitTail('area', tail),
    tile(x, y, z, flags, houseId, tail) {
      const house = houseId === null || houseId === NO_HOUSE ? undefined : houseId
      if (houseId === NO_HOUSE) omissions.add('tile-of-house-0')
      if (house !== undefined && !houses.has(house)) houses.set(house, houseWithoutFile(house))
      builder.tile(x, y, z, flags ?? 0, house)
      omitTail('tile', tail)
    },
    item(sid, _form, attributes) {
      open.push(addItem(sid, attributes))
    },
    itemEnd: () => void open.pop(),
    town({ tail, ...town }) {
      builder.town(town)
      omitTail('town', tail)
    },
    waypoint: () => omissions.add('waypoint'),
    unknownNode: () => omissions.add('unknown-node'),
    end: (trailing) => omitTail('end', trailing)
  })

  if (header === undefined) throw new ParseError('This OTBM has no header')
  for (const house of houses.values()) builder.house(house)
  if (options.spawns !== undefined)
    addCreatures(builder, readSpawnXml(options.spawns), options, omissions)
  const { otbMajor, otbMinor, width, height } = header
  const { language } = options
  const lineage = { otbMajor, otbMinor }
  const map = builder.build({ lineage, width, height, language, description })
  return { map, omissions: omissions.list(), repeatedUniqueIds: repeated(map.uniqueIds) }
}

const BARE = { amount: 0, marks: undefined } as const

type Sorted = {
  /** `undefined` without a count, which is not the same as a count of 0. */
  readonly amount: number | undefined
  readonly marks: PmapItemMarks
  readonly author: string
  /** Kinds a `.pmap` has no place for. */
  readonly others: readonly string[]
}

/** Tells apart what each attribute says; an id or a door of 0, or a text of no letter, says nothing. */
function sorted(attributes: readonly OtbmItemAttribute[]): Sorted {
  let amount: number | undefined
  let text = ''
  let author = ''
  const marks: { -readonly [K in keyof PmapItemMarks]: PmapItemMarks[K] } = {}
  const others: string[] = []
  for (const attribute of attributes) {
    switch (attribute.kind) {
      case 'count':
        amount = attribute.value
        break
      case 'depotId':
        marks.depot = attribute.value
        break
      case 'teleport':
        marks.teleport = attribute
        break
      case 'text':
        text = attribute.value
        break
      case 'writtenBy':
        author = attribute.value
        break
      case 'description':
        if (attribute.value !== '') marks.description = { text: attribute.value }
        break
      case 'actionId':
        if (attribute.value !== 0) marks.actionId = attribute.value
        break
      case 'uniqueId':
        if (attribute.value !== 0) marks.uniqueId = attribute.value
        break
      case 'charges':
      case 'runeCharges':
        marks.charges = attribute.value
        break
      case 'houseDoorId':
        if (attribute.value !== 0) marks.door = attribute.value
        break
      default:
        others.push(attribute.kind)
    }
  }
  if (text !== '') marks.text = { text, author }
  return { amount, marks, author, others }
}

const houseWithoutFile = (id: number): PmapHouseProperties => ({
  id,
  name: '',
  rent: 0,
  guildhall: false
})

function housesIn(
  { houses }: FromOtbmOptions,
  omissions: Omissions
): Map<number, PmapHouseProperties> {
  const found = new Map<number, PmapHouseProperties>()
  for (const house of houses === undefined ? [] : readHouseXml(houses)) {
    const { id, name, entry, rent, townId, guildhall, extra } = house
    if (found.has(id)) throw new ParseError(`The house file has house ${id} twice`)
    for (const attribute of Object.keys(extra)) omissions.add(`house:${attribute}`)
    const hasEntry = entry.x !== 0 || entry.y !== 0 || entry.z !== 0
    found.set(id, {
      id,
      name,
      ...(hasEntry ? { entry } : {}),
      ...(townId === 0 ? {} : { town: townId }),
      rent,
      guildhall
    })
  }
  return found
}

function addCreatures(
  builder: PmapBuilder,
  areas: readonly OtbmSpawnArea[],
  { names = {}, defaultSpawnSeconds }: FromOtbmOptions,
  omissions: Omissions
): void {
  const idOf = creatureIds(names)
  const taken = { monster: new Set<number>(), npc: new Set<number>() }
  for (const { z, radius, creatures, ...center } of areas) {
    const [only] = creatures
    const isOfOne = creatures.length === 1 && only!.x === center.x && only!.y === center.y
    if (!isOfOne || radius !== 1) omissions.add('spawn:radius')
    for (const { kind, name, x, y, seconds, direction, extra } of creatures) {
      for (const attribute of Object.keys(extra)) omissions.add(`spawn:${attribute}`)
      const place = { x, y, z }
      if (taken[kind].has(placeOf(place))) {
        omissions.add(`spawn:second-${kind}-on-tile`)
        continue
      }
      taken[kind].add(placeOf(place))
      if (kind === 'npc') {
        const facing = direction === null ? undefined : DIRECTIONS[direction]
        if (direction !== null && facing === undefined) omissions.add('spawn:direction')
        builder.npc({
          npc: idOf(name),
          ...place,
          ...(facing === undefined ? {} : { direction: facing })
        })
        continue
      }
      if (direction !== null) omissions.add('spawn:direction')
      const isTimeless = seconds === null || seconds < 1
      if (seconds !== null && isTimeless) omissions.add('spawn:time-of-0')
      const isOfMonster = isTimeless || seconds === defaultSpawnSeconds
      const respawn = isOfMonster ? {} : { respawnSeconds: { from: seconds, to: seconds } }
      builder.spawn({ monster: idOf(name), ...place, ...respawn })
    }
  }
}

function repeated(ids: readonly { readonly value: number }[]): number[] {
  const seen = new Set<number>()
  const twice = new Set<number>()
  for (const { value } of ids) (seen.has(value) ? twice : seen).add(value)
  return [...twice].sort((one, other) => one - other)
}

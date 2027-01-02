import {
  ParseError,
  otherXmlAttributes,
  readXml,
  requiredXmlInteger,
  writeXml,
  xmlElement,
  xmlInteger
} from '@paradoxlab/utils'
import type { TextOptions, XmlElement } from '@paradoxlab/utils'
import type { OtbmHouse, OtbmSpawnArea, OtbmSpawnCreature } from './types.js'

// The floor of a creature is the one of its spawn: servers ignore the `z` editors write on it.
const CREATURE_ATTRIBUTES = new Set(['name', 'x', 'y', 'z', 'spawntime', 'direction'])

/** Reads the spawn file of a map (`<spawns>`), with each creature at its place on the map. */
export function readSpawnXml(bytes: Uint8Array, options: TextOptions = {}): OtbmSpawnArea[] {
  return readXml(bytes, 'spawns', options.text).children.map((element) => {
    if (element.name !== 'spawn') throw new ParseError(`<spawns> has a <${element.name}>`)
    const x = requiredXmlInteger(element, 'centerx')
    const y = requiredXmlInteger(element, 'centery')
    const z = requiredXmlInteger(element, 'centerz')
    const radius = xmlInteger(element, 'radius') ?? -1
    return { x, y, z, radius, creatures: element.children.map((child) => creatureOf(child, x, y)) }
  })
}

function creatureOf(element: XmlElement, centerX: number, centerY: number): OtbmSpawnCreature {
  const { name: kind, attributes } = element
  if (kind !== 'monster' && kind !== 'npc') throw new ParseError(`<spawn> has a <${kind}>`)
  const name = attributes.get('name')
  if (name === undefined) throw new ParseError(`<${kind}> has no name`)
  return {
    kind,
    name,
    x: centerX + requiredXmlInteger(element, 'x'),
    y: centerY + requiredXmlInteger(element, 'y'),
    seconds: xmlInteger(element, 'spawntime') ?? null,
    direction: xmlInteger(element, 'direction') ?? null,
    extra: otherXmlAttributes(element, CREATURE_ATTRIBUTES)
  }
}

export function writeSpawnXml(
  spawns: readonly OtbmSpawnArea[],
  options: TextOptions = {}
): Uint8Array {
  const elements = spawns.map(({ x, y, z, radius, creatures }) =>
    xmlElement(
      'spawn',
      { centerx: x, centery: y, centerz: z, radius },
      creatures.map((creature) =>
        xmlElement(creature.kind, {
          name: creature.name,
          x: creature.x - x,
          y: creature.y - y,
          z,
          ...(creature.seconds === null ? {} : { spawntime: creature.seconds }),
          ...(creature.direction === null ? {} : { direction: creature.direction }),
          ...creature.extra
        })
      )
    )
  )
  return writeXml(xmlElement('spawns', {}, elements), options.text)
}

// `size` is left out: editors write it wrong, and the map has the tiles to count.
const HOUSE_ATTRIBUTES = new Set([
  'name',
  'houseid',
  'entryx',
  'entryy',
  'entryz',
  'rent',
  'townid',
  'guildhall',
  'size'
])
const TRUE = new Set(['1', 'true', 'yes'])

/** Reads the house file of a map (`<houses>`). */
export function readHouseXml(bytes: Uint8Array, options: TextOptions = {}): OtbmHouse[] {
  return readXml(bytes, 'houses', options.text).children.map((element) => {
    if (element.name !== 'house') throw new ParseError(`<houses> has a <${element.name}>`)
    return {
      id: requiredXmlInteger(element, 'houseid'),
      name: element.attributes.get('name') ?? '',
      entry: {
        x: xmlInteger(element, 'entryx') ?? 0,
        y: xmlInteger(element, 'entryy') ?? 0,
        z: xmlInteger(element, 'entryz') ?? 0
      },
      rent: xmlInteger(element, 'rent') ?? 0,
      townId: xmlInteger(element, 'townid') ?? 0,
      guildhall: TRUE.has((element.attributes.get('guildhall') ?? '').toLowerCase()),
      extra: otherXmlAttributes(element, HOUSE_ATTRIBUTES)
    }
  })
}

/** `sizeOf` says how many tiles the map has of each house, by its id. */
export function writeHouseXml(
  houses: readonly OtbmHouse[],
  sizeOf: (id: number) => number,
  options: TextOptions = {}
): Uint8Array {
  const elements = houses.map(({ id, name, entry, rent, townId, guildhall, extra }) =>
    xmlElement('house', {
      name,
      houseid: id,
      entryx: entry.x,
      entryy: entry.y,
      entryz: entry.z,
      rent,
      ...(guildhall ? { guildhall: 'true' } : {}),
      townid: townId,
      size: sizeOf(id),
      ...extra
    })
  )
  return writeXml(xmlElement('houses', {}, elements), options.text)
}

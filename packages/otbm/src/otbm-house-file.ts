import { ParseError } from '@paradoxlab/utils'
import type { TextOptions } from '@paradoxlab/utils'
import { extraOf, integerOf, readXml, requiredInteger, writeXml, xmlElement } from './otbm-xml.js'
import type { OtbmHouse } from './types.js'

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
      id: requiredInteger(element, 'houseid'),
      name: element.attributes.get('name') ?? '',
      entry: {
        x: integerOf(element, 'entryx') ?? 0,
        y: integerOf(element, 'entryy') ?? 0,
        z: integerOf(element, 'entryz') ?? 0
      },
      rent: integerOf(element, 'rent') ?? 0,
      townId: integerOf(element, 'townid') ?? 0,
      guildhall: TRUE.has((element.attributes.get('guildhall') ?? '').toLowerCase()),
      extra: extraOf(element, HOUSE_ATTRIBUTES)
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

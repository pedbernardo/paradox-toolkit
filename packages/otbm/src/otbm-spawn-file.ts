import { ParseError } from '@paradoxlab/utils'
import type { TextOptions } from '@paradoxlab/utils'
import { extraOf, integerOf, readXml, requiredInteger, writeXml, xmlElement } from './otbm-xml.js'
import type { XmlElement } from './otbm-xml.js'
import type { OtbmSpawnArea, OtbmSpawnCreature } from './types.js'

// The floor of a creature is the one of its spawn: servers ignore the `z` editors write on it.
const CREATURE_ATTRIBUTES = new Set(['name', 'x', 'y', 'z', 'spawntime', 'direction'])

/** Reads the spawn file of a map (`<spawns>`), with each creature at its place on the map. */
export function readSpawnXml(bytes: Uint8Array, options: TextOptions = {}): OtbmSpawnArea[] {
  return readXml(bytes, 'spawns', options.text).children.map((element) => {
    if (element.name !== 'spawn') throw new ParseError(`<spawns> has a <${element.name}>`)
    const x = requiredInteger(element, 'centerx')
    const y = requiredInteger(element, 'centery')
    const z = requiredInteger(element, 'centerz')
    const radius = integerOf(element, 'radius') ?? -1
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
    x: centerX + requiredInteger(element, 'x'),
    y: centerY + requiredInteger(element, 'y'),
    seconds: integerOf(element, 'spawntime') ?? null,
    direction: integerOf(element, 'direction') ?? null,
    extra: extraOf(element, CREATURE_ATTRIBUTES)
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

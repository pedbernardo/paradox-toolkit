import type { BinaryReader } from '@paradoxlab/utils'
import { ParseError, createBinaryWriter, utf8 } from '@paradoxlab/utils'
import { checkPosition, checkRead, checkString, placeOf } from './pmap-check.js'
import type { PmapDirection, PmapNpc } from './types.js'

/** As OTServer numbers them. */
export const DIRECTIONS: readonly PmapDirection[] = ['north', 'east', 'south', 'west']
/** In the place of a direction, which are numbered from 1. */
const NO_DIRECTION = 0

/** NPCs in the order of the format; throws `RangeError` for one off the map or two on a tile. */
export function orderedNpcs(npcs: readonly PmapNpc[]): PmapNpc[] {
  const ordered = [...npcs].sort((one, other) => placeOf(one) - placeOf(other))
  checkNpcs(ordered)
  return ordered
}

export function checkNpcs(npcs: readonly PmapNpc[]): void {
  let last = -1
  for (const at of npcs) {
    const { npc, x, y, z, direction } = at
    checkPosition(at, 'an NPC')
    if (npc === '') throw new RangeError(`The NPC at ${x},${y},${z} has no id`)
    checkString(npc, 'id of an NPC')
    if (direction !== undefined && !DIRECTIONS.includes(direction))
      throw new RangeError(`No direction is "${direction}"`)
    const place = placeOf(at)
    if (place <= last) throw new RangeError(`NPC ${x},${y},${z} is out of order or given twice`)
    last = place
  }
}

export function encodeNpcs(npcs: readonly PmapNpc[]): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.u32(npcs.length)
  for (const { npc, x, y, z, direction } of npcs) {
    out.str(npc)
    out.u16(x)
    out.u16(y)
    out.u8(z)
    out.u8(direction === undefined ? NO_DIRECTION : DIRECTIONS.indexOf(direction) + 1)
  }
  return out.finish()
}

export function readNpcs(reader: BinaryReader): PmapNpc[] {
  const count = reader.u32()
  const npcs: PmapNpc[] = []
  for (let n = 0; n < count; n++) {
    const npc = reader.str(reader.u16())
    const place = { x: reader.u16(), y: reader.u16(), z: reader.u8() }
    const number = reader.u8()
    const direction = DIRECTIONS[number - 1]
    if (direction === undefined && number !== NO_DIRECTION)
      throw new ParseError(`Invalid .pmap: no direction has the number ${number}`)
    npcs.push({ npc, ...place, ...(direction === undefined ? {} : { direction }) })
  }
  checkRead(() => checkNpcs(npcs))
  return npcs
}

import type { BinaryReader } from '@paradoxlab/utils'
import { ParseError, createBinaryWriter } from '@paradoxlab/utils'
import { checkInteger } from './pmap-check.js'
import { FLOOR_MAX, POSITION_MAX } from './pmap-config.js'
import type { PmapPosition, PmapTeleport } from './types.js'

export function checkDestination({ x, y, z }: PmapPosition): void {
  checkInteger(x, POSITION_MAX, 'x of a destination')
  checkInteger(y, POSITION_MAX, 'y of a destination')
  checkInteger(z, FLOOR_MAX, 'z of a destination')
}

/** Refuses a teleport of no item of the map, or not in the order of the items. */
export function checkTeleports(teleports: readonly PmapTeleport[], itemCount: number): void {
  let last = -1
  for (const { item, to } of teleports) {
    checkDestination(to)
    if (!Number.isInteger(item) || item <= last || item >= itemCount)
      throw new RangeError(`Teleport of item ${item} is out of order or of no item of the map`)
    last = item
  }
}

export function encodeTeleports(teleports: readonly PmapTeleport[]): Uint8Array {
  const out = createBinaryWriter()
  out.u32(teleports.length)
  for (const { item, to } of teleports) {
    out.u32(item)
    out.u16(to.x)
    out.u16(to.y)
    out.u8(to.z)
  }
  return out.finish()
}

export function readTeleports(reader: BinaryReader, itemCount: number): PmapTeleport[] {
  const count = reader.u32()
  const teleports: PmapTeleport[] = []
  for (let n = 0; n < count; n++)
    teleports.push({
      item: reader.u32(),
      to: { x: reader.u16(), y: reader.u16(), z: reader.u8() }
    })
  try {
    checkTeleports(teleports, itemCount)
  } catch (error) {
    throw new ParseError(`Invalid .pmap: ${error instanceof Error ? error.message : String(error)}`)
  }
  return teleports
}

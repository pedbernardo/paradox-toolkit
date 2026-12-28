import type { BinaryReader } from '@paradoxlab/utils'
import { ParseError, createBinaryWriter } from '@paradoxlab/utils'
import { checkInteger } from './pmap-check.js'
import type { PmapDepot } from './types.js'

export const DEPOT_TOWN_MAX = 0xffff_ffff

/** Refuses a depot of no item of the map, or not in the order of the items. */
export function checkDepots(depots: readonly PmapDepot[], itemCount: number): void {
  let last = -1
  for (const { item, town } of depots) {
    checkInteger(town, DEPOT_TOWN_MAX, 'town of a depot')
    if (!Number.isInteger(item) || item <= last || item >= itemCount)
      throw new RangeError(`Depot of item ${item} is out of order or of no item of the map`)
    last = item
  }
}

export function encodeDepots(depots: readonly PmapDepot[]): Uint8Array {
  const out = createBinaryWriter()
  out.u32(depots.length)
  for (const { item, town } of depots) {
    out.u32(item)
    out.u32(town)
  }
  return out.finish()
}

export function readDepots(reader: BinaryReader, itemCount: number): PmapDepot[] {
  const count = reader.u32()
  const depots: PmapDepot[] = []
  for (let n = 0; n < count; n++) depots.push({ item: reader.u32(), town: reader.u32() })
  try {
    checkDepots(depots, itemCount)
  } catch (error) {
    throw new ParseError(`Invalid .pmap: ${error instanceof Error ? error.message : String(error)}`)
  }
  return depots
}

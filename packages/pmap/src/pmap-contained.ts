import type { BinaryReader } from '@paradoxlab/utils'
import { createBinaryWriter } from '@paradoxlab/utils'
import { checkRead, lowerBound } from './pmap-check.js'
import { NESTING_MAX } from './pmap-config.js'
import type { PmapContained, PmapMap } from './types.js'

const BYTES_PER_ITEM = 7

/** Refuses items in no item before them, out of the order of their containers, or too deep. */
export function checkContained({ count, within, sid, amount }: PmapContained, items: number): void {
  if (within.length !== count || sid.length !== count || amount.length !== count)
    throw new RangeError('Invalid map: its contained items do not add up')
  const depths = new Uint8Array(count)
  let last = 0
  for (let n = 0; n < count; n++) {
    const container = within[n]!
    if (container < last || container >= items + n)
      throw new RangeError(`Item ${items + n} is out of order or in no item before it`)
    const depth = container < items ? 2 : depths[container - items]! + 1
    if (depth > NESTING_MAX)
      throw new RangeError(`Item ${items + n} is nested more than ${NESTING_MAX} deep`)
    depths[n] = depth
    last = container
  }
}

export function encodeContained({ count, within, sid, amount }: PmapContained): Uint8Array {
  const out = createBinaryWriter()
  out.u32(count)
  for (let n = 0; n < count; n++) out.u32(within[n]!)
  for (let n = 0; n < count; n++) out.u16(sid[n]!)
  out.bytes(amount)
  return out.finish()
}

export const noneContained = (): PmapContained => ({
  count: 0,
  within: new Uint32Array(0),
  sid: new Uint16Array(0),
  amount: new Uint8Array(0)
})

export function readContained(reader: BinaryReader, items: number): PmapContained {
  const count = reader.u32()
  // Before the columns take memory for what the section could not hold.
  checkRead(() => {
    if (reader.byteLength - reader.offset !== count * BYTES_PER_ITEM)
      throw new RangeError(`it does not hold the ${count} contained items it announces`)
  })
  const contained = {
    count,
    within: Uint32Array.from({ length: count }, () => reader.u32()),
    sid: Uint16Array.from({ length: count }, () => reader.u16()),
    amount: Uint8Array.from(reader.bytes(count))
  }
  checkRead(() => checkContained(contained, items))
  return contained
}

/** The item numbers of what is right inside an item, from the first to the one before `end`. */
export function contentsOf(
  { items, contained }: PmapMap,
  item: number
): { first: number; end: number } {
  const { within, count } = contained
  const containerAt = (at: number): number => within[at]!
  const first = lowerBound(containerAt, item, 0, count)
  const end = lowerBound(containerAt, item + 1, first, count)
  return { first: items.count + first, end: items.count + end }
}

/** The index of the tile an item is on, or whose containers hold it, by its item number. */
export function tileOf({ tiles, items, contained }: PmapMap, item: number): number {
  let outermost = item
  while (outermost >= items.count) outermost = contained.within[outermost - items.count]!
  // The first tile that starts past it, and the one before.
  return lowerBound((t) => tiles.itemStart[t]!, outermost + 1, 0, tiles.count + 1) - 1
}

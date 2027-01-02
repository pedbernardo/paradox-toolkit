import { ParseError, utf8 } from '@paradoxlab/utils'
import { FLOOR_MAX, POSITION_MAX, STRING_BYTES_MAX } from './pmap-config.js'
import type { PmapPosition } from './types.js'

/** Throws `RangeError` unless `value` is an integer from `min` to `max`. */
export function checkInteger(value: number, max: number, what: string, min = 0): void {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new RangeError(`${what} must be an integer from ${min} to ${max}, got ${value}`)
}

export function checkPosition({ x, y, z }: PmapPosition, what: string): void {
  checkInteger(x, POSITION_MAX, `x of ${what}`)
  checkInteger(y, POSITION_MAX, `y of ${what}`)
  checkInteger(z, FLOOR_MAX, `z of ${what}`)
}

/** Refuses a string that does not fit in the length the format gives it. */
export function checkString(value: string, what: string): void {
  const { length } = utf8.encode(value)
  if (length > STRING_BYTES_MAX)
    throw new RangeError(`The ${what} takes ${length} bytes, over the ${STRING_BYTES_MAX} allowed`)
}

/** A number that grows with floor, row and column, in that order. */
export const placeOf = ({ x, y, z }: PmapPosition): number =>
  (z * (POSITION_MAX + 1) + y) * (POSITION_MAX + 1) + x

/** Runs the checks a map to be written goes through on one just read, where they mean a bad file. */
export function checkRead(check: () => void): void {
  try {
    check()
  } catch (error) {
    throw new ParseError(`Invalid .pmap: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** The first index from `from` to `to` whose value in a rising column is `least` or more. */
export function lowerBound(
  valueAt: (index: number) => number,
  least: number,
  from: number,
  to: number
): number {
  let [low, high] = [from, to]
  while (low < high) {
    const middle = (low + high) >>> 1
    if (valueAt(middle) < least) low = middle + 1
    else high = middle
  }
  return low
}

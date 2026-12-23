/** Throws `RangeError` unless `value` is an integer from 0 to `max`. */
export function checkInteger(value: number, max: number, what: string): void {
  if (!Number.isInteger(value) || value < 0 || value > max)
    throw new RangeError(`${what} must be an integer from 0 to ${max}, got ${value}`)
}

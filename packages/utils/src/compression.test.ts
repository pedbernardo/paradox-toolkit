import { deflateSync, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { deflateWeb, inflateWeb } from './compression.js'

const BYTES = Uint8Array.from({ length: 200_000 }, (_, n) => (n * n) >> 7)

describe('compression over web streams', () => {
  it('is the deflate of zlib, both ways', async () => {
    expect(new Uint8Array(inflateSync(await deflateWeb(BYTES)))).toEqual(BYTES)
    expect(await inflateWeb(deflateSync(BYTES), BYTES.length)).toEqual(BYTES)
  })

  it('stops at the size announced, and gives what there is under it', async () => {
    const few = BYTES.subarray(0, 1000)
    await expect(inflateWeb(deflateSync(BYTES), 999)).rejects.toThrow('More than 999 bytes')
    expect(await inflateWeb(deflateSync(few), 2000)).toEqual(few)
  })
})

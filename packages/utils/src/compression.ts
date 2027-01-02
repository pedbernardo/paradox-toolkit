import type { Deflate, Inflate } from './types.js'

const streamOf = (data: Uint8Array): ReadableStream =>
  new Blob([data as Uint8Array<ArrayBuffer>]).stream()

/** `Deflate` over `CompressionStream`, for browsers and workers (also in Node). */
export const deflateWeb: Deflate = async (data) => {
  const stream = streamOf(data).pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** `Inflate` over `DecompressionStream`; it stops as soon as more than `size` bytes come out. */
export const inflateWeb: Inflate = async (data, size) => {
  const out = new Uint8Array(size)
  let length = 0
  const reader = streamOf(data).pipeThrough(new DecompressionStream('deflate')).getReader()
  for (;;) {
    const { done, value } = (await reader.read()) as { done: boolean; value: Uint8Array }
    if (done) return out.subarray(0, length)
    if (length + value.length > size) {
      await reader.cancel()
      throw new RangeError(`More than ${size} bytes came out`)
    }
    out.set(value, length)
    length += value.length
  }
}

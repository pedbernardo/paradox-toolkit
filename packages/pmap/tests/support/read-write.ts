import { deflateSync, inflateSync } from 'node:zlib'
import { readPmap } from '../../src/pmap-reader.js'
import { writePmap } from '../../src/pmap-writer.js'
import type { PmapMap } from '../../src/types.js'

export const write = (map: PmapMap): Promise<Uint8Array> =>
  writePmap(map, { deflate: (data) => deflateSync(data) })

export const read = (bytes: Uint8Array): Promise<PmapMap> =>
  readPmap(bytes, {
    inflate: (data, size) => inflateSync(data, { maxOutputLength: Math.max(size, 1) })
  })

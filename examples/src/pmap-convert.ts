import { deflateSync, inflateSync } from 'node:zlib'
import { readPmap, writePmap } from '@paradoxlab/pmap'
import type { PmapMap } from '@paradoxlab/pmap'
import { fromOtbm, toOtbm } from '@paradoxlab/pmap/convert'

/** Turns an OTBM into the bytes of a `.pmap`, and says what the format has no place for. */
export async function toPmap(otbm: Uint8Array): Promise<{ bytes: Uint8Array; leftOut: string[] }> {
  const { map, omissions } = fromOtbm(otbm, { language: 'en' })
  const bytes = await writePmap(map, { deflate: (data) => deflateSync(data) })
  return { bytes, leftOut: omissions.map(({ kind, count }) => `${kind}: ${count}`) }
}

export function fromPmap(bytes: Uint8Array): Promise<PmapMap> {
  const inflate = (data: Uint8Array, size: number) => inflateSync(data, { maxOutputLength: size })
  return readPmap(bytes, { inflate })
}

/** Turns the bytes of a `.pmap` back into an OTBM, for the tools that read only those. */
export async function backToOtbm(bytes: Uint8Array): Promise<Uint8Array> {
  return toOtbm(await fromPmap(bytes)).otbm
}

/** How many of each item lie on the tiles of a map, read from the columns alone. */
export function countItems({ items }: PmapMap): Map<number, number> {
  const counts = new Map<number, number>()
  for (const sid of items.sid) counts.set(sid, (counts.get(sid) ?? 0) + 1)
  return counts
}

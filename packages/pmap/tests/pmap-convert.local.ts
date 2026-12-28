import { deflateSync, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fixtures, readFixture } from '@paradoxlab/fixtures'
import { Otb, inlineCountOf } from '@paradoxlab/otb'
import { Otbm } from '@paradoxlab/otbm'
import { convertOtbm } from '../src/pmap-convert.js'
import { readPmap } from '../src/pmap-reader.js'
import { writePmap } from '../src/pmap-writer.js'
import type { PmapMap } from '../src/types.js'

const deflate = (data: Uint8Array): Uint8Array => deflateSync(data)
const inflate = (data: Uint8Array, size: number): Uint8Array =>
  inflateSync(data, { maxOutputLength: size })

/** Finds the tile at a position by halving its chunk's tiles, reading nothing but the columns. */
function tileFinder({ chunks, tiles }: PmapMap) {
  const chunkAt = new Map<number, number>()
  for (let c = 0; c < chunks.count; c++)
    chunkAt.set((chunks.z[c]! * 2048 + chunks.y[c]!) * 2048 + chunks.x[c]!, c)
  return (x: number, y: number, z: number): number => {
    const chunk = chunkAt.get((z * 2048 + (y >> 5)) * 2048 + (x >> 5))
    if (chunk === undefined) return -1
    let low = chunks.tileStart[chunk]!
    let high = chunks.tileStart[chunk + 1]! - 1
    while (low <= high) {
      const middle = (low + high) >> 1
      const order = tiles.y[middle]! - y || tiles.x[middle]! - x
      if (order === 0) return middle
      if (order < 0) low = middle + 1
      else high = middle - 1
    }
    return -1
  }
}

describe('real maps through .pmap', () => {
  for (const { id } of fixtures().manifest.maps) {
    const fixture = fixtures().mapFixture(id)
    it.skipIf(fixture === undefined)(
      `${id}: every tile, flag, item, amount, depot and town of the OTBM, in the same order`,
      async () => {
        const { map: file, itemsFile, otbm } = fixture!
        const bytes = readFixture(file)
        const options =
          otbm === 1 && itemsFile !== undefined
            ? { hasInlineCount: inlineCountOf(Otb().load(readFixture(itemsFile))) }
            : {}
        const converted = convertOtbm(bytes, options)
        const written = await writePmap(converted.map, { deflate })
        const { map, skippedSections } = await readPmap(written, { inflate })
        expect(skippedSections).toEqual([])

        const find = tileFinder(map)
        const townOf = new Map(map.depots.map(({ item, town }) => [item, town]))
        const wrong: string[] = []
        let tiles = 0
        let items = 0
        let contained = 0
        let towns = 0
        let at = -1
        let slot = 0
        let depth = 0
        Otbm(options).read(bytes, {
          tile(x, y, z, flags) {
            tiles++
            at = find(x, y, z)
            slot = at < 0 ? -1 : map.tiles.itemStart[at]!
            if (at < 0 || map.tiles.flags[at] !== (flags ?? 0)) wrong.push(`tile ${x},${y},${z}`)
          },
          item(sid, _form, attributes) {
            if (depth++ > 0) {
              contained++
              return
            }
            items++
            const count = attributes?.find((attribute) => attribute.kind === 'count')?.value ?? 0
            const isSame = map.items.sid[slot] === sid && map.items.amount[slot] === count
            if (!isSame) wrong.push(`item ${sid} of tile ${at}`)
            const town = attributes?.find((attribute) => attribute.kind === 'depotId')?.value
            if (townOf.get(slot) !== town) wrong.push(`depot ${sid} of tile ${at}`)
            slot++
          },
          itemEnd: () => void depth--,
          tileEnd() {
            if (slot !== map.tiles.itemStart[at + 1]) wrong.push(`item count of tile ${at}`)
          },
          town({ tail: _, ...town }) {
            expect(map.towns[towns++]).toEqual(town)
          }
        })
        expect(wrong.slice(0, 5)).toEqual([])
        expect([map.tiles.count, map.items.count, map.towns.length]).toEqual([tiles, items, towns])
        const left = converted.omissions.find(({ kind }) => kind === 'contained-item')?.count ?? 0
        expect(left).toBe(contained)
      },
      600_000
    )
  }
})

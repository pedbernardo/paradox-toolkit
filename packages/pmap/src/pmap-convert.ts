import { Otbm } from '@paradoxlab/otbm'
import type { OtbmHeader, OtbmItemAttribute } from '@paradoxlab/otbm'
import { ParseError } from '@paradoxlab/utils'
import { createPmapBuilder } from './pmap-builder.js'
import type { ConvertOptions, ConvertResult, PmapItemMarks, PmapPosition } from './types.js'

/**
 * Reads an OTBM into a map, straight from its events, with no object per tile. Whatever a `.pmap`
 * does not hold is counted by kind, so nothing is lost in silence.
 */
export function convertOtbm(bytes: Uint8Array, options: ConvertOptions = {}): ConvertResult {
  const builder = createPmapBuilder()
  const omitted = new Map<string, number>()
  const omit = (kind: string): void => void omitted.set(kind, (omitted.get(kind) ?? 0) + 1)
  const omitTail = (where: string, tail: Uint8Array | null): void => {
    if (tail !== null) omit(`unknown-bytes:${where}`)
  }
  let header: OtbmHeader | undefined
  let depth = 0

  /**
   * Adds an item with its amount, its depot, where it takes to and what is written on it, counting its
   * other attributes as left out.
   */
  const addItem = (sid: number, attributes: readonly OtbmItemAttribute[]): void => {
    let amount = 0
    let depot: number | undefined
    let teleport: PmapPosition | undefined
    let text = ''
    let author = ''
    for (const attribute of attributes) {
      if (attribute.kind === 'count') amount = attribute.value
      else if (attribute.kind === 'depotId') depot = attribute.value
      else if (attribute.kind === 'teleport') {
        const { x, y, z } = attribute
        teleport = { x, y, z }
      } else if (attribute.kind === 'text') text = attribute.value
      else if (attribute.kind === 'writtenBy') author = attribute.value
      else omit(`attribute:${attribute.kind}`)
    }
    // Who wrote nothing.
    if (text === '' && author !== '') omit('attribute:writtenBy')
    const marks: PmapItemMarks = {
      ...(depot === undefined ? {} : { depot }),
      ...(teleport === undefined ? {} : { teleport }),
      ...(text === '' ? {} : { text, author })
    }
    builder.item(sid, amount, marks)
  }

  Otbm(options).read(bytes, {
    header(read) {
      header = read
      omitTail('header', read.tail)
    },
    mapData({ attributes }) {
      for (const { kind } of attributes) omit(`map:${kind}`)
    },
    area: (_x, _y, _z, tail) => omitTail('area', tail),
    tile(x, y, z, flags, houseId, tail) {
      builder.tile(x, y, z, flags ?? 0)
      if (houseId !== null) omit('house-tile')
      omitTail('tile', tail)
    },
    item(sid, _form, attributes) {
      if (depth++ > 0) omit('contained-item')
      else if (attributes === null) builder.item(sid)
      else addItem(sid, attributes)
    },
    itemEnd: () => void depth--,
    town({ tail, ...town }) {
      builder.town(town)
      omitTail('town', tail)
    },
    waypoint: () => omit('waypoint'),
    unknownNode: () => omit('unknown-node'),
    end: (trailing) => omitTail('end', trailing)
  })

  if (header === undefined) throw new ParseError('This OTBM has no header')
  const { otbMajor, otbMinor, width, height } = header
  return {
    map: builder.build({ lineage: { otbMajor, otbMinor }, width, height }),
    omissions: [...omitted]
      .map(([kind, count]) => ({ kind, count }))
      .sort((a, b) => (a.kind < b.kind ? -1 : 1))
  }
}

import { Otbm } from '@paradoxlab/otbm'
import type { OtbmMapDataAttribute, OtbmSource, OtbmVisitor } from '@paradoxlab/otbm'

type Body = (visitor: Required<OtbmVisitor>) => void

const HEADER = {
  identifier: 0,
  version: 2,
  width: 1024,
  height: 512,
  otbMajor: 3,
  otbMinor: 57,
  rootType: 0,
  tail: null
}

/** An OTBM whose map data holds what `body` emits. */
export function otbmOf(
  body: Body,
  version = 2,
  attributes: readonly OtbmMapDataAttribute[] = [{ kind: 'description', value: 'Test' }]
): Uint8Array {
  const source: OtbmSource = {
    *emit(visitor) {
      const all = visitor as Required<OtbmVisitor>
      all.header({ ...HEADER, version })
      all.mapData({ attributes })
      body(all)
      all.mapDataEnd()
      all.end(null)
      yield
    }
  }
  return Otbm({ hasInlineCount: () => true }).write(source)
}

/** An OTBM of one tile, at 300,260,7, with the items that `body` emits. */
export const tileOtbm = (body: Body): Uint8Array =>
  otbmOf((v) => {
    v.area(256, 256, 7, null)
    emitTile(v, 300, 260, () => body(v))
    v.areaEnd()
  })

/** One tile with some items, the simplest way through the events. */
export function emitTile(
  v: Required<OtbmVisitor>,
  x: number,
  y: number,
  body: () => void,
  flags = 0
): void {
  v.tile(x, y, 7, flags === 0 ? null : flags, null, null)
  body()
  v.tileEnd()
}

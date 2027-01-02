/* oxlint-disable no-console */
// Importing, writing, reading and exporting real maps, best of 3 in this process.
// Usage: pnpm --filter @paradoxlab/pmap bench [fixture id ...]
import { deflateSync, inflateSync } from 'node:zlib'
import { fixtures, readFixture } from '@paradoxlab/fixtures'
import { Otb, inlineCountOf } from '@paradoxlab/otb'
import { fromOtbm } from '../src/pmap-otbm-import.js'
import { readPmap } from '../src/pmap-reader.js'
import { toOtbm } from '../src/pmap-otbm-export.js'
import { writePmap } from '../src/pmap-writer.js'

const asked = process.argv.slice(2)
const ids =
  asked.length > 0
    ? asked
    : [
        'small-acceptance-otbm1-otb1-3',
        'xlarge-stress-otbm2-otb3-15',
        'xlarge-stress-alt-otbm2-otb3-23'
      ]
const mb = (bytes: number): string => `${(bytes / 2 ** 20).toFixed(2)} MB`

async function best<T>(run: () => T | Promise<T>): Promise<{ value: T; ms: string }> {
  let least = Number.POSITIVE_INFINITY
  let value: T | undefined
  for (let round = 0; round < 3; round++) {
    const start = performance.now()
    value = await run()
    least = Math.min(least, performance.now() - start)
  }
  return { value: value!, ms: `${Math.round(least).toLocaleString('en-US')} ms` }
}

const rows: string[] = []
for (const id of ids) {
  const fixture = fixtures().mapFixture(id)
  if (fixture === undefined) continue
  const otbm = readFixture(fixture.map)
  const options =
    fixture.otbm === 1 && fixture.itemsFile !== undefined
      ? { hasInlineCount: inlineCountOf(Otb().load(readFixture(fixture.itemsFile))) }
      : {}
  const imported = await best(() => fromOtbm(otbm, { ...options, language: 'en' }).map)
  const written = await best(() =>
    writePmap(imported.value, { deflate: (data) => deflateSync(data) })
  )
  const read = await best(() =>
    readPmap(written.value, {
      inflate: (data, size) => inflateSync(data, { maxOutputLength: size })
    })
  )
  const exported = await best(() => toOtbm(read.value))
  const { tiles, items } = read.value
  rows.push(
    `| ${id} | ${tiles.count.toLocaleString('en-US')} | ${items.count.toLocaleString('en-US')} | ${mb(otbm.length)} | ${mb(written.value.length)} | ${imported.ms} | ${written.ms} | ${read.ms} | ${exported.ms} |`
  )
}
console.log(
  [
    '| Map | Tiles | Items | OTBM | .pmap | Import | Write | Read | Export |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows
  ].join('\n')
)

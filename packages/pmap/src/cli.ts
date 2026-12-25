#!/usr/bin/env node

/* oxlint-disable no-console */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'
import { Otb, inlineCountOf } from '@paradoxlab/otb'
import { TEXT_CODECS, windows1252 } from '@paradoxlab/utils'
import type { TextCodec } from '@paradoxlab/utils'
import { Command, InvalidArgumentError } from 'commander'
import { convertOtbm } from './pmap-convert.js'
import { readPmap } from './pmap-reader.js'
import { withSpawns } from './pmap-spawns.js'
import { writePmap } from './pmap-writer.js'
import type { PmapSpawn } from './types.js'

type Options = { otbm: string; otb?: string; out: string; text?: TextCodec }

const megabytes = (bytes: number): string => `${(bytes / 2 ** 20).toFixed(2)} MB`

function parseText(name: string): TextCodec {
  const codec = TEXT_CODECS.find((known) => known.name === name)
  if (codec !== undefined) return codec
  const names = TEXT_CODECS.map((known) => known.name).join(', ')
  throw new InvalidArgumentError(`Expected one of ${names}.`)
}

async function convert(options: Options): Promise<void> {
  const start = performance.now()
  const otb = options.otb === undefined ? undefined : Otb().load(readFileSync(resolve(options.otb)))
  const { map, omissions } = convertOtbm(readFileSync(resolve(options.otbm)), {
    text: options.text ?? windows1252,
    ...(otb === undefined ? {} : { hasInlineCount: inlineCountOf(otb) })
  })
  const { otbMajor, otbMinor } = map.lineage
  // A map read with the counts of another lineage would come out wrong without an error.
  if (otb !== undefined && Number(otb.schemaVersion.split('.')[0]) !== otbMajor)
    throw new Error(`the map is of OTB ${otbMajor}.${otbMinor}, the OTB is ${otb.schemaVersion}`)

  const bytes = await writePmap(map, { deflate: (data) => deflateSync(data) })
  const out = resolve(options.out)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, bytes)
  const seconds = ((performance.now() - start) / 1000).toFixed(1)
  console.log(
    `${out}: ${map.tiles.count} tiles, ${map.items.count} items, ${map.towns.length} towns, ` +
      `OTB ${otbMajor}.${otbMinor}, ${megabytes(bytes.length)} in ${seconds} s`
  )
  if (omissions.length === 0) return
  console.log('Left out, since a .pmap does not hold it:')
  for (const { kind, count } of omissions) console.log(`  ${kind}: ${count}`)
}

type SpawnOptions = { map: string; points: string; out: string }

/** Puts the spawns of a JSON file in a map, in place of the ones it has. */
async function placeSpawns({ map: path, points, out }: SpawnOptions): Promise<void> {
  const { map, skippedSections } = await readPmap(readFileSync(resolve(path)), {
    inflate: (data, size) => inflateSync(data, { maxOutputLength: size })
  })
  // Written again, they would be gone.
  if (skippedSections.length > 0)
    throw new Error(`the map has sections of a later version: ${skippedSections.join(', ')}`)
  const placed = withSpawns(map, spawnsIn(JSON.parse(readFileSync(resolve(points), 'utf8'))))
  const tiles = new Set(
    Array.from(map.tiles.x, (x, t) => `${x},${map.tiles.y[t]},${map.tiles.z[t]}`)
  )
  const lost = placed.spawns.filter(({ x, y, z }) => !tiles.has(`${x},${y},${z}`))
  if (lost.length > 0)
    throw new Error(`no tile at ${lost.map(({ x, y, z }) => `${x},${y},${z}`).join(' ')}`)
  const bytes = await writePmap(placed, { deflate: (data) => deflateSync(data) })
  writeFileSync(resolve(out), bytes)
  console.log(`${resolve(out)}: ${placed.spawns.length} spawns, ${megabytes(bytes.length)}`)
}

/** The spawns of `{ "spawns": [{ "monster": "rat", "x": 1, "y": 2, "z": 7 }] }`. */
function spawnsIn(value: unknown): PmapSpawn[] {
  const { spawns } = (value ?? {}) as { spawns?: unknown }
  if (!Array.isArray(spawns)) throw new Error('the file has no list of "spawns"')
  return spawns as PmapSpawn[]
}

const program = new Command()
program.name('pmap').description('Build .pmap maps from OTServer maps')
program
  .command('convert')
  .description('Convert an .otbm, telling what is left out')
  .requiredOption('--otbm <path>', '.otbm file')
  .option('--otb <path>', 'items.otb file, required for OTBM v1')
  .option('--text <codec>', 'encoding of the texts of the map (default: windows-1252)', parseText)
  .requiredOption('--out <path>', '.pmap file to write')
  .action(async (options: Options) => {
    try {
      await convert(options)
    } catch (error) {
      console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
      process.exit(1)
    }
  })

program
  .command('spawns')
  .description('Put the spawns of a JSON file in a .pmap, in place of the ones it has')
  .requiredOption('--map <path>', '.pmap file to read')
  .requiredOption('--points <path>', 'JSON file: { "spawns": [{ "monster", "x", "y", "z" }] }')
  .requiredOption('--out <path>', '.pmap file to write')
  .action(async (options: SpawnOptions) => {
    try {
      await placeSpawns(options)
    } catch (error) {
      console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
      process.exit(1)
    }
  })

await program.parseAsync()

#!/usr/bin/env node

/* oxlint-disable no-console */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'
import { Otb, inlineCountOf } from '@paradoxlab/otb'
import { TEXT_CODECS, windows1252 } from '@paradoxlab/utils'
import type { TextCodec } from '@paradoxlab/utils'
import { Command, InvalidArgumentError } from 'commander'
import { convertOtbm } from './pmap-convert.js'
import { writePmap } from './pmap-writer.js'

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

await program.parseAsync()

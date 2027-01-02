#!/usr/bin/env node

/* oxlint-disable no-console */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'
import { Otb, inlineCountOf } from '@paradoxlab/otb'
import type { OtbFile } from '@paradoxlab/otb'
import { TEXT_CODECS } from '@paradoxlab/utils'
import type { TextCodec } from '@paradoxlab/utils'
import { Command, InvalidArgumentError } from 'commander'
import { placeOf } from './pmap-check.js'
import { fromOtbm } from './pmap-from-otbm.js'
import { translationFileOf, withTranslations } from './pmap-languages.js'
import { readPmap } from './pmap-reader.js'
import { withSpawns } from './pmap-spawns.js'
import { toOtbm } from './pmap-to-otbm.js'
import { writePmap } from './pmap-writer.js'
import type {
  CreatureNames,
  PmapMap,
  PmapOmission,
  PmapSpawn,
  PmapTranslationEntry,
  PmapTranslationFile
} from './types.js'

const megabytes = (bytes: number): string => `${(bytes / 2 ** 20).toFixed(2)} MB`
const read = (path: string): Uint8Array => readFileSync(resolve(path))
const readJson = (path: string): unknown => JSON.parse(readFileSync(resolve(path), 'utf8'))

function write(path: string, content: Uint8Array | string): void {
  const out = resolve(path)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, content)
}

const readMap = (path: string): Promise<PmapMap> =>
  readPmap(read(path), {
    inflate: (data, size) => inflateSync(data, { maxOutputLength: size })
  })

async function writeMap(path: string, map: PmapMap): Promise<number> {
  const bytes = await writePmap(map, { deflate: (data) => deflateSync(data) })
  write(path, bytes)
  return bytes.length
}

function parseText(name: string): TextCodec {
  const codec = TEXT_CODECS.find((known) => known.name === name)
  if (codec !== undefined) return codec
  const names = TEXT_CODECS.map((known) => known.name).join(', ')
  throw new InvalidArgumentError(`Expected one of ${names}.`)
}

function parseSeconds(value: string): number {
  const seconds = Number(value)
  if (Number.isInteger(seconds) && seconds > 0) return seconds
  throw new InvalidArgumentError('Expected a whole number of seconds.')
}

function parseVersion(value: string): 2 | 3 {
  if (value === '2' || value === '3') return value === '2' ? 2 : 3
  throw new InvalidArgumentError('Expected 2 or 3.')
}

/** `{ "orc-berserker": "Orc Berserker" }`. */
function readNames(path: string): CreatureNames {
  const names = readJson(path)
  const isNames =
    typeof names === 'object' &&
    names !== null &&
    Object.values(names).every((name) => typeof name === 'string')
  if (!isNames) throw new Error('the file of names is no object of names by id')
  return names as CreatureNames
}

function tellOmissions(omissions: readonly PmapOmission[], format: string): void {
  if (omissions.length === 0) return
  console.log(`Left out, since ${format} does not hold it:`)
  for (const { kind, count } of omissions) console.log(`  ${kind}: ${count}`)
}

/** What the items of an OTB say of the counts of a map. */
function countsOf(otb: OtbFile) {
  const piles = new Set(otb.items.filter(({ flags }) => flags.stackable).map(({ sid }) => sid))
  return { hasInlineCount: inlineCountOf(otb), isStackable: (sid: number) => piles.has(sid) }
}

type ImportOptions = {
  otbm: string
  out: string
  language: string
  otb?: string
  spawns?: string
  houses?: string
  names?: string
  defaultSpawnTime?: number
  text?: TextCodec
}

async function importMap(options: ImportOptions): Promise<void> {
  const start = performance.now()
  const { language, text, defaultSpawnTime } = options
  const otb = options.otb === undefined ? undefined : Otb().load(read(options.otb))
  const { map, omissions, repeatedUniqueIds } = fromOtbm(read(options.otbm), {
    language,
    ...(text === undefined ? {} : { text }),
    ...(otb === undefined ? {} : countsOf(otb)),
    ...(options.spawns === undefined ? {} : { spawns: read(options.spawns) }),
    ...(options.houses === undefined ? {} : { houses: read(options.houses) }),
    ...(options.names === undefined ? {} : { names: readNames(options.names) }),
    ...(defaultSpawnTime === undefined ? {} : { defaultSpawnSeconds: defaultSpawnTime })
  })
  const { otbMajor, otbMinor } = map.lineage
  // A map read with the counts of another lineage would come out wrong without an error.
  if (otb !== undefined && Number(otb.schemaVersion.split('.')[0]) !== otbMajor)
    throw new Error(`the map is of OTB ${otbMajor}.${otbMinor}, the OTB is ${otb.schemaVersion}`)

  const size = await writeMap(options.out, map)
  const seconds = ((performance.now() - start) / 1000).toFixed(1)
  const counts = [
    `${map.tiles.count} tiles`,
    `${map.items.count + map.contained.count} items`,
    `${map.towns.length} towns`,
    `${map.houses.length} houses`,
    `${map.spawns.length} spawns`,
    `${map.npcs.length} NPCs`,
    `OTB ${otbMajor}.${otbMinor}`
  ]
  console.log(`${resolve(options.out)}: ${counts.join(', ')}, ${megabytes(size)} in ${seconds} s`)
  tellOmissions(omissions, 'a .pmap')
  if (repeatedUniqueIds.length > 0)
    console.log(`Unique ids of more than one item, all kept: ${repeatedUniqueIds.join(', ')}`)
}

type ExportOptions = {
  map: string
  out: string
  language?: string
  names?: string
  defaultSpawnTime?: number
  otbmVersion?: 2 | 3
  text?: TextCodec
}

/** Writes `name.otbm`, and `name-spawn.xml` and `name-house.xml` beside it. */
async function exportMap(options: ExportOptions): Promise<void> {
  const map = await readMap(options.map)
  const name = basename(options.out, '.otbm')
  const [spawnFile, houseFile] = [`${name}-spawn.xml`, `${name}-house.xml`]
  const { language, text, defaultSpawnTime, otbmVersion: version } = options
  const { otbm, spawns, houses, omissions } = toOtbm(map, {
    spawnFile,
    houseFile,
    ...(language === undefined ? {} : { language }),
    ...(text === undefined ? {} : { text }),
    ...(version === undefined ? {} : { version }),
    ...(options.names === undefined ? {} : { names: readNames(options.names) }),
    ...(defaultSpawnTime === undefined ? {} : { defaultSpawnSeconds: defaultSpawnTime })
  })
  write(options.out, otbm)
  console.log(`${resolve(options.out)}: ${megabytes(otbm.length)}`)
  for (const [file, content] of [
    [spawnFile, spawns],
    [houseFile, houses]
  ] as const) {
    if (content === undefined) continue
    const path = join(dirname(options.out), file)
    write(path, content)
    console.log(resolve(path))
  }
  tellOmissions(omissions, 'an OTBM')
}

type TextExportOptions = { map: string; language: string; out: string }

async function exportTexts({ map, language, out }: TextExportOptions): Promise<void> {
  const file = translationFileOf(await readMap(map), language)
  write(out, `${JSON.stringify(file, null, 2)}\n`)
  const left = file.entries.filter(({ translation }) => translation === '').length
  console.log(`${resolve(out)}: ${file.entries.length} texts, ${left} without a translation`)
}

type TextImportOptions = { map: string; texts: string; out: string }

async function importTexts({ map: path, texts, out }: TextImportOptions): Promise<void> {
  const { map, refused } = withTranslations(await readMap(path), translationsIn(readJson(texts)))
  const size = await writeMap(out, map)
  console.log(`${resolve(out)}: ${megabytes(size)}`)
  if (refused.length === 0) return
  console.log('Refused, since the map does not say this there any more:')
  for (const { of, at, id, original } of refused) {
    const where = at === undefined ? `${id}` : `${at.x},${at.y},${at.z}`
    console.log(`  ${of} ${where}: ${JSON.stringify(original)}`)
  }
}

function translationsIn(value: unknown): PmapTranslationFile {
  const { language, entries } = (value ?? {}) as Partial<PmapTranslationFile>
  const isEntry = (entry: Partial<PmapTranslationEntry> | null): boolean =>
    typeof entry?.original === 'string' && typeof entry.translation === 'string'
  if (typeof language !== 'string' || !Array.isArray(entries) || !entries.every(isEntry))
    throw new Error('the file has no "language" and "entries" with their translations')
  return { language, entries }
}

type SpawnOptions = { map: string; points: string; out: string }

/** Puts the spawns of a JSON file in a map, in place of the ones it has. */
async function placeSpawns({ map: path, points, out }: SpawnOptions): Promise<void> {
  const map = await readMap(path)
  const placed = withSpawns(map, spawnsIn(readJson(points)))
  const { x, y, z } = map.tiles
  const tiles = new Set(Array.from(x, (_, t) => placeOf({ x: x[t]!, y: y[t]!, z: z[t]! })))
  const lost = placed.spawns.filter((spawn) => !tiles.has(placeOf(spawn)))
  if (lost.length > 0)
    throw new Error(`no tile at ${lost.map((at) => `${at.x},${at.y},${at.z}`).join(' ')}`)
  const size = await writeMap(out, placed)
  console.log(`${resolve(out)}: ${placed.spawns.length} spawns, ${megabytes(size)}`)
}

/** The spawns of `{ "spawns": [{ "monster": "rat", "x": 1, "y": 2, "z": 7 }] }`. */
function spawnsIn(value: unknown): PmapSpawn[] {
  const { spawns } = (value ?? {}) as { spawns?: unknown }
  if (!Array.isArray(spawns)) throw new Error('the file has no list of "spawns"')
  return spawns as PmapSpawn[]
}

const orExit =
  <T>(run: (options: T) => Promise<void>) =>
  async (options: T): Promise<void> => {
    try {
      await run(options)
    } catch (error) {
      console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
      process.exit(1)
    }
  }

const TEXT_HELP = 'encoding of the texts of the OTBM (default: windows-1252)'
const NAMES_HELP = 'JSON file with the name of each monster and NPC by its id'

const program = new Command()
program.name('pmap').description('Import, export and change .pmap maps')
program
  .command('import')
  .description('Make a .pmap of an .otbm and the files beside it, telling what is left out')
  .requiredOption('--otbm <path>', '.otbm file')
  .requiredOption('--language <tag>', 'language of the texts of the map, such as en or pt-BR')
  .option('--otb <path>', 'items.otb file, required for OTBM v1')
  .option('--spawns <path>', 'spawn file of the map (.xml)')
  .option('--houses <path>', 'house file of the map (.xml)')
  .option('--names <path>', NAMES_HELP)
  .option(
    '--default-spawn-time <seconds>',
    'spawns with this time take the one of their monster',
    parseSeconds
  )
  .option('--text <codec>', TEXT_HELP, parseText)
  .requiredOption('--out <path>', '.pmap file to write')
  .action(orExit(importMap))

program
  .command('export')
  .description('Make an .otbm of a .pmap, with its spawn and house files, telling what is left out')
  .requiredOption('--map <path>', '.pmap file')
  .option('--language <tag>', 'language to write (default: the main one of the map)')
  .option('--names <path>', NAMES_HELP)
  .option(
    '--default-spawn-time <seconds>',
    'time of the spawns without one of their own (default: 60)',
    parseSeconds
  )
  .option('--otbm-version <version>', '2 or 3 (default: 2)', parseVersion)
  .option('--text <codec>', TEXT_HELP, parseText)
  .requiredOption('--out <path>', '.otbm file to write, and the other two beside it')
  .action(orExit(exportMap))

const texts = program.command('texts').description('Translate what a .pmap says')
texts
  .command('export')
  .description('Write all a map says to a JSON file, to be translated')
  .requiredOption('--map <path>', '.pmap file')
  .requiredOption('--language <tag>', 'language to translate to')
  .requiredOption('--out <path>', 'JSON file to write')
  .action(orExit(exportTexts))
texts
  .command('import')
  .description('Put the translations of a JSON file in a map')
  .requiredOption('--map <path>', '.pmap file to read')
  .requiredOption('--texts <path>', 'JSON file, as texts export writes it')
  .requiredOption('--out <path>', '.pmap file to write')
  .action(orExit(importTexts))

program
  .command('spawns')
  .description('Put the spawns of a JSON file in a .pmap, in place of the ones it has')
  .requiredOption('--map <path>', '.pmap file to read')
  .requiredOption('--points <path>', 'JSON file: { "spawns": [{ "monster", "x", "y", "z" }] }')
  .requiredOption('--out <path>', '.pmap file to write')
  .action(orExit(placeSpawns))

await program.parseAsync()

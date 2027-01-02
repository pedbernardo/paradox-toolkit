import {
  ItemRow,
  PackAppearanceRow,
  PackCreatureRow,
  groupLookup,
  rowsById
} from './backpack-views.js'
import type {
  ArrayColumns,
  AssetPack,
  Compatibility,
  CreaturesJson,
  ItemColumns,
  ItemTable,
  LoadPackOptions,
  PackAppearanceView,
  PackCreatureView,
  OtbLineage,
  PackGroup,
  PackGroupLookup,
  PackItemLookup,
  PackItemView,
  PackManifest,
  PackPage,
  PackPart,
  PackReader,
  RenderFrameTable,
  RenderJson
} from './types.js'

export const PACK_SCHEMA = '1.1.0'

const utf8 = new TextDecoder()

async function readJson<T>(read: PackReader, path: string): Promise<T> {
  return JSON.parse(utf8.decode(await read(path))) as T
}

/** A reader over HTTP(S), for browsers and workers; `base` is the pack directory URL. */
export function urlReader(base: string | URL): PackReader {
  const root = new URL(String(base).endsWith('/') ? String(base) : `${String(base)}/`)
  return async (path) => {
    const response = await fetch(new URL(path, root))
    if (!response.ok) throw new Error(`Asset pack: ${path} answered HTTP ${response.status}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

const TEXT_COLUMNS = new Set<keyof ItemColumns>(['name', 'description'])

function itemTable(items: ItemColumns): ItemTable {
  const table: Record<string, ArrayLike<number> | readonly string[]> = {}
  for (const [key, values] of Object.entries(items) as [keyof ItemColumns, number[] | string[]][]) {
    table[key] = TEXT_COLUMNS.has(key) ? values : Int32Array.from(values as number[])
  }
  return table as ItemTable
}

function int32Columns<T extends Record<keyof T, number[]>>(columns: T): ArrayColumns<T> {
  const out: Record<string, Int32Array> = {}
  for (const [key, values] of Object.entries<number[]>(columns)) out[key] = Int32Array.from(values)
  return out as unknown as ArrayColumns<T>
}

type FrameSource = {
  /** Undefined for a part that was not loaded. */
  readonly frames: RenderJson['frames'] | undefined
  /** The pages that `frames.page` counts. */
  readonly pages: readonly PackPage[] | undefined
}

type JoinedFrames = {
  readonly table: RenderFrameTable
  readonly pages: PackPage[]
  /** What to add to a frame number of each source, other than 0, to find it in the table. */
  readonly shifts: number[]
}

/** Puts the frame tables of several files in one, with a single empty frame and page list. */
function joinFrames(sources: readonly FrameSource[]): JoinedFrames {
  const size = sources.reduce((sum, { frames }) => sum + (frames?.page.length ?? 1) - 1, 1)
  const table: RenderFrameTable = {
    size,
    page: new Int16Array(size),
    x: new Uint16Array(size),
    y: new Uint16Array(size),
    w: new Uint16Array(size),
    h: new Uint16Array(size),
    offsetX: new Uint16Array(size),
    offsetY: new Uint16Array(size)
  }
  table.page[0] = -1
  const pages: PackPage[] = []
  const shifts: number[] = []
  let next = 1
  for (const { frames, pages: own = [] } of sources) {
    shifts.push(next - 1)
    if (frames === undefined) continue
    const used = new Set(frames.page)
    const pageOf = own.map((page, index) => {
      if (!used.has(index)) return -1
      const known = pages.indexOf(page)
      return known >= 0 ? known : pages.push(page) - 1
    })
    for (let row = 1; row < frames.page.length; row++, next++) {
      table.page[next] = pageOf[frames.page[row]!] ?? -1
      table.x[next] = frames.x[row]!
      table.y[next] = frames.y[row]!
      table.w[next] = frames.w[row]!
      table.h[next] = frames.h[row]!
      table.offsetX[next] = frames.offsetX[row]!
      table.offsetY[next] = frames.offsetY[row]!
    }
  }
  return { table, pages, shifts }
}

const GROUPS: readonly PackGroup[] = ['creatures', 'effects', 'missiles']

function appearancesOf(json: RenderJson, shift: number): PackGroupLookup<PackAppearanceView> {
  const frameIds = shifted(json.appearances.frameIds, shift)
  const columns = int32Columns({ ...json.appearances, frameIds })
  return groupLookup(columns.cid, (row) => new PackAppearanceRow(columns, row))
}

function creaturesOf(json: CreaturesJson, shift: number): PackGroupLookup<PackCreatureView> {
  const frameIds = shifted(json.appearances.frameIds, shift)
  const maskIds = shifted(json.appearances.maskIds, shift)
  const columns = int32Columns({ ...json.appearances, frameIds, maskIds })
  return groupLookup(columns.cid, (row) => new PackCreatureRow(columns, row))
}

/** Frame numbers of one file as rows of the joined table; the empty frame stays 0. */
function shifted(ids: readonly number[], shift: number): number[] {
  return ids.map((id) => (id === 0 ? 0 : id + shift))
}

/**
 * Loads an Asset Pack's data into typed arrays: `pack.json` first (handed to `check`, which can stop
 * the load), then the file of each part asked for. The frames of all of them come in one table.
 * Page images are left to the renderer, from `pages`.
 */
export async function loadPack(
  read: PackReader,
  options: LoadPackOptions = {}
): Promise<AssetPack> {
  const manifest = await readJson<PackManifest>(read, 'pack.json')
  const major = manifest.schema.split('.')[0]
  if (major !== PACK_SCHEMA.split('.')[0]) {
    throw new Error(
      `Asset pack schema ${manifest.schema} is not supported (expected ${PACK_SCHEMA})`
    )
  }
  options.check?.(manifest)
  const parts = options.parts ?? ['items', 'render']
  for (const group of GROUPS) {
    if (parts.includes(group) && manifest.groups?.[group] === undefined)
      throw new Error(`Asset pack: it has no ${group} (schema ${manifest.schema})`)
  }
  const readPart = <T>(part: PackPart): Promise<T> | null =>
    parts.includes(part) ? readJson<T>(read, `${part}.json`) : null
  const [itemsJson, renderJson, creaturesJson, effectsJson, missilesJson] = await Promise.all([
    readPart<ItemColumns>('items'),
    readPart<RenderJson>('render'),
    readPart<CreaturesJson>('creatures'),
    readPart<RenderJson>('effects'),
    readPart<RenderJson>('missiles')
  ])

  const { groupPages } = manifest
  const { table, pages, shifts } = joinFrames([
    { frames: renderJson?.frames, pages: manifest.pages },
    { frames: creaturesJson?.frames, pages: groupPages },
    { frames: effectsJson?.frames, pages: groupPages },
    { frames: missilesJson?.frames, pages: groupPages }
  ])
  const [, creatureShift = 0, effectShift = 0, missileShift = 0] = shifts

  const hasFrames = [renderJson, creaturesJson, effectsJson, missilesJson].some((j) => j !== null)
  let appearances: AssetPack['appearances'] = null
  let appearanceOf: (row: number) => PackAppearanceRow | null = () => null
  if (renderJson !== null) {
    const columns = int32Columns(renderJson.appearances)
    const size = renderJson.appearances.cid.length
    appearanceOf = (row) => new PackAppearanceRow(columns, row)
    appearances = {
      size,
      get: (row) => (row >= 0 && row < size ? new PackAppearanceRow(columns, row) : undefined)
    }
  }

  return {
    manifest,
    items: itemsJson === null ? null : itemLookup(itemTable(itemsJson), appearanceOf),
    appearances,
    creatures: creaturesJson === null ? null : creaturesOf(creaturesJson, creatureShift),
    effects: effectsJson === null ? null : appearancesOf(effectsJson, effectShift),
    missiles: missilesJson === null ? null : appearancesOf(missilesJson, missileShift),
    frames: hasFrames ? table : null,
    pages
  }
}

function itemLookup(
  columns: ItemTable,
  appearanceOf: (row: number) => PackAppearanceRow | null
): PackItemLookup {
  const rowOfSid = rowsById(columns.sid)
  const appearanceOfSid = new Int32Array(rowOfSid.length).fill(-1)
  for (let row = 0; row < columns.sid.length; row++)
    appearanceOfSid[columns.sid[row]!] = columns.appearance[row]!
  const size = columns.sid.length
  const itemAt = (row: number): PackItemView => new ItemRow(columns, row, appearanceOf)
  return {
    size,
    columns,
    appearanceOfSid,
    get(sid) {
      const row = sid >= 0 && sid < rowOfSid.length ? rowOfSid[sid]! : -1
      return row < 0 ? undefined : itemAt(row)
    },
    *[Symbol.iterator]() {
      for (let row = 0; row < size; row++) yield itemAt(row)
    }
  }
}

/**
 * Whether a map's items match the pack, from the OTB version in the map header: same version is
 * `ok`; an older minor of the same lineage is `warn` (its sids should all exist); a newer minor or
 * another lineage is `error`. A pack built without an OTB cannot tell, so it warns.
 */
export function checkCompatibility(manifest: PackManifest, map: OtbLineage): Compatibility {
  const pack = manifest.lineage
  if (pack === null) {
    return { level: 'warn', reason: 'the pack was built without an OTB: sids are client ids' }
  }
  if (map.otbMajor !== pack.otbMajor) {
    return { level: 'error', reason: `map uses OTB ${map.otbMajor}.x, pack is ${pack.otbMajor}.x` }
  }
  if (map.otbMinor > pack.otbMinor) {
    return {
      level: 'error',
      reason: `map needs OTB ${map.otbMajor}.${map.otbMinor}, pack has ${pack.otbMajor}.${pack.otbMinor}`
    }
  }
  if (map.otbMinor < pack.otbMinor) {
    return {
      level: 'warn',
      reason: `map was saved with OTB ${map.otbMajor}.${map.otbMinor}, pack has ${pack.otbMajor}.${pack.otbMinor}`
    }
  }
  return { level: 'ok' }
}

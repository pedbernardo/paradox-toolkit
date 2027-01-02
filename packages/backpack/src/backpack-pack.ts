import { packAtlas } from './backpack-atlas.js'
import { composeAppearances } from './backpack-compose.js'
import { buildContent } from './backpack-content.js'
import { PACK_SCHEMA } from './backpack-loader.js'
import { encodePng } from './backpack-png.js'
import type {
  AssetPackFiles,
  AtlasRect,
  ComposedAppearances,
  ContentJson,
  FrameColumns,
  PackGroup,
  PackGroupFiles,
  PackManifest,
  PackOptions,
  PackPage,
  RenderFrameColumns
} from './types.js'

const GROUPS: readonly PackGroup[] = ['creatures', 'effects', 'missiles']

const hex = (signature: number): string => signature.toString(16).toUpperCase().padStart(8, '0')

/** Rows `from` to `to` of a layout as a frame table of its own, with the empty frame as row 0. */
function frameTable(all: FrameColumns, from: number, to: number): RenderFrameColumns {
  return {
    page: [-1, ...all.page.slice(from, to)],
    x: [0, ...all.x.slice(from, to)],
    y: [0, ...all.y.slice(from, to)],
    w: [0, ...all.w.slice(from, to)],
    h: [0, ...all.h.slice(from, to)],
    offsetX: [0, ...all.offsetX.slice(from, to)],
    offsetY: [0, ...all.offsetY.slice(from, to)]
  }
}

type Packed = {
  /** One frame table per set, over the same pages. */
  readonly tables: RenderFrameColumns[]
  readonly pages: PackPage[]
  readonly pngs: Uint8Array[]
}

/** Packs the frames of some composed sets into shared pages, drawn and encoded one at a time. */
async function packFrames(
  sets: readonly ComposedAppearances[],
  prefix: string,
  { deflate, maxPageSize, padding }: PackOptions
): Promise<Packed> {
  // An atlas id is the index here plus one, so the frames of a set are a run of rows of the layout.
  const owners: { set: ComposedAppearances; frame: number }[] = []
  const starts = sets.map((set) => {
    const start = owners.length
    for (let frame = 1; frame <= set.frameCount; frame++) owners.push({ set, frame })
    return start
  })
  const ofOwner =
    <T>(read: (set: ComposedAppearances, frame: number) => T) =>
    (id: number): T => {
      const { set, frame } = owners[id - 1]!
      return read(set, frame)
    }
  const layout = packAtlas(
    owners.map((_, index) => index + 1),
    ofOwner((set, frame) => set.imageOf(frame)),
    {
      ...(maxPageSize === undefined ? {} : { maxPageSize }),
      // Renderers sample pack pages nearest-neighbor, so frames can touch: fewer pixels and pages.
      padding: padding ?? 0,
      trim: true,
      priorityOf: ofOwner((set, frame) => set.priorityOf(frame)),
      rectOf: ofOwner((set, frame): AtlasRect | undefined => set.rectOf(frame))
    }
  )
  const pngs: Uint8Array[] = []
  for (let index = 0; index < layout.pages.length; index++) {
    const page = layout.renderPage(index)
    pngs.push(await encodePng(page.rgba, page.width, page.height, deflate))
  }
  return {
    tables: sets.map((set, index) =>
      frameTable(layout.frames, starts[index]!, starts[index]! + set.frameCount)
    ),
    pages: layout.pages.map(({ width, height }, index) => ({
      file: `${prefix}-${index}.png`,
      width,
      height
    })),
    pngs
  }
}

/** Every thing of each group, all over the same pages: a small group would leave a page near empty. */
async function buildGroups(content: ContentJson, options: PackOptions) {
  const wanted = GROUPS.filter((group) => (options.groups ?? GROUPS).includes(group))
  const sets = wanted.map((group) => {
    const rows = content[group].cid.map((_, row) => row)
    return composeAppearances(content[group], rows, options.spr, { masks: group === 'creatures' })
  })
  const { tables, pages, pngs } = await packFrames(sets, 'group-page', options)
  const files: Record<string, PackGroupFiles[PackGroup]> = {}
  const counts: Record<string, { appearances: number; frames: number }> = {}
  wanted.forEach((group, index) => {
    const { appearances, maskIds } = sets[index]!
    const frames = tables[index]!
    files[group] =
      group === 'creatures'
        ? { appearances: { ...appearances, maskIds }, frames }
        : { appearances, frames }
    counts[group] = { appearances: appearances.cid.length, frames: frames.page.length }
  })
  return { files: files as PackGroupFiles, counts, pages, pngs }
}

/**
 * Builds an Asset Pack in memory: items by sid, the appearances they use with composed frames, and
 * atlas pages with grounds and borders first; then creatures, effects and missiles by client id, on
 * pages of their own.
 */
export async function buildPack(options: PackOptions): Promise<AssetPackFiles> {
  const { dat, spr } = options
  const content = buildContent(options.otb === undefined ? { dat } : { dat, otb: options.otb })

  // Only appearances that some item uses go into the pack; rows are renumbered to match.
  const renderRowOf = new Map<number, number>()
  for (const row of [...new Set(content.items.appearance)]
    .filter((r) => r >= 0)
    .sort((a, b) => a - b))
    renderRowOf.set(row, renderRowOf.size)
  const items = {
    ...content.items,
    appearance: content.items.appearance.map((row) => renderRowOf.get(row) ?? -1)
  }

  const composed = composeAppearances(content.appearances, [...renderRowOf.keys()], spr)
  const { appearances } = composed
  const packed = await packFrames([composed], 'page', options)
  const frames = packed.tables[0]!
  const groups = await buildGroups(content, options)

  const manifest: PackManifest = {
    schema: PACK_SCHEMA,
    client: dat.version,
    dat: hex(dat.signature),
    spr: hex(spr.signature),
    lineage: content.meta.lineage,
    pages: packed.pages,
    counts: {
      items: items.sid.length,
      appearances: appearances.cid.length,
      frames: frames.page.length
    },
    groups: groups.counts,
    groupPages: groups.pages
  }
  return {
    manifest,
    items,
    render: { appearances, frames },
    pages: packed.pngs,
    groups: groups.files,
    groupPages: groups.pngs
  }
}

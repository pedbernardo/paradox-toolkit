import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { syntheticDat, syntheticOtb, syntheticSpr } from '../tests/support/synthetic-client.js'
import { ItemFlag } from './backpack-flags.js'
import { checkCompatibility, loadPack, urlReader } from './backpack-loader.js'
import { buildPack } from './backpack-pack.js'
import type { AssetPack, AssetPackFiles, PackManifest, PackReader } from './types.js'

const deflate = (data: Uint8Array) => deflateSync(data)
const encoder = new TextEncoder()

function memoryReader(pack: AssetPackFiles, reads: string[] = []): PackReader {
  const files: Record<string, string> = {
    'pack.json': JSON.stringify(pack.manifest),
    'items.json': JSON.stringify(pack.items),
    'render.json': JSON.stringify(pack.render)
  }
  for (const [group, json] of Object.entries(pack.groups))
    files[`${group}.json`] = JSON.stringify(json)
  return async (path) => {
    reads.push(path)
    if (!(path in files)) throw new Error(`no ${path}`)
    return encoder.encode(files[path])
  }
}

const built = buildPack({ dat: syntheticDat(), spr: syntheticSpr(), otb: syntheticOtb(), deflate })

/** The place of a frame by the file name of its page, which does not depend on what was loaded. */
function placeOf(pack: AssetPack, frame: number) {
  const { page, x, y, w, h, offsetX, offsetY } = pack.frames!
  const columns = [x, y, w, h, offsetX, offsetY]
  return [pack.pages[page[frame]!]?.file, ...columns.map((column) => column[frame])]
}

describe('loadPack', () => {
  it('loads items and render data into typed arrays with views by sid', async () => {
    const pack = await loadPack(memoryReader(await built))
    expect(pack.items!.columns.sid).toBeInstanceOf(Int32Array)
    expect(pack.frames!.x).toBeInstanceOf(Uint16Array)
    const coin = pack.items!.get(2004)!
    expect(coin.name).toBe('gold coin')
    expect(coin.has(ItemFlag.Stackable)).toBe(true)
    const look = coin.appearance!
    expect(look.layout).toEqual({
      width: 1,
      height: 1,
      patternX: 4,
      patternY: 2,
      patternZ: 1,
      frames: 1
    })
    expect(look.frameCount).toBe(8)
    expect(look.frame(0)).toBe(look.frame(7))
    expect(look.frame(8)).toBeUndefined()
    expect(pack.items!.get(2003)!.appearance!.offset).toEqual({ x: 8, y: 8 })
    expect(pack.items!.get(2000)!.appearance!.opaque).toBe(true)
    expect(pack.items!.get(2007)!.appearance).toBeNull()
    expect(pack.items!.get(1)).toBeUndefined()
    expect(pack.items!.get(99_999)).toBeUndefined()
    expect([...pack.items!].length).toBe(8)
  })

  it('derives the appearance of every sid', async () => {
    const { items } = await loadPack(memoryReader(await built))
    expect(items!.appearanceOfSid[2006]).toBe(items!.appearanceOfSid[2004])
    expect(items!.appearanceOfSid[2007]).toBe(-1)
    expect(items!.appearanceOfSid[5]).toBe(-1)
  })

  it('reads only what is asked', async () => {
    const reads: string[] = []
    const pack = await loadPack(memoryReader(await built, reads), { parts: ['items'] })
    expect(reads).toEqual(['pack.json', 'items.json'])
    expect(pack.frames).toBeNull()
    expect(pack.appearances).toBeNull()
    expect(pack.items!.get(2004)!.appearance).toBeNull()
  })

  it('reads by default what it always read, and lists only the item pages', async () => {
    const reads: string[] = []
    const pack = await loadPack(memoryReader(await built, reads))
    expect([...reads].sort()).toEqual(['items.json', 'pack.json', 'render.json'])
    expect(pack.pages).toEqual(pack.manifest.pages)
    expect([pack.creatures, pack.effects, pack.missiles]).toEqual([null, null, null])
  })

  it('gets creatures, effects and missiles by client id', async () => {
    const parts = ['creatures', 'effects', 'missiles'] as const
    const pack = await loadPack(memoryReader(await built), { parts })
    const outfit = pack.creatures!.get(128)!
    expect(outfit.light).toEqual({ level: 3, color: 215 })
    expect(outfit.layout.patternX).toBe(2)
    expect(outfit.mask(0)).toBeGreaterThan(0)
    expect(placeOf(pack, outfit.mask(0)!).slice(3)).toEqual(
      placeOf(pack, outfit.frame(0)!).slice(3)
    )
    expect([outfit.mask(1), outfit.mask(2), outfit.mask(-1)]).toEqual([0, undefined, undefined])
    expect(pack.creatures!.get(1)!.frame(0)).toBe(0) // no pixels, and still a row
    expect(pack.creatures!.get(2)).toBeUndefined()
    expect([...pack.creatures!].map((creature) => creature.cid)).toEqual([1, 128])
    expect(pack.effects!.get(1)!.layout.frames).toBe(2)
    expect(pack.missiles!.get(1)!.frameCount).toBe(9)
    expect(pack.pages.map((page) => page.file)).toEqual(['group-page-0.png'])
  })

  it('joins the frames of every part in one table, each still at its own place', async () => {
    const files = await built
    const parts = ['items', 'render', 'creatures', 'effects', 'missiles'] as const
    const all = await loadPack(memoryReader(files), { parts })
    expect(all.pages).toEqual([...files.manifest.pages, ...files.manifest.groupPages!])
    const seen = new Set<number>([0])
    const expectSame = (one: AssetPack, got: number, expected: number) => {
      expect(placeOf(all, got)).toEqual(placeOf(one, expected))
      seen.add(got)
    }
    const items = await loadPack(memoryReader(files))
    for (let row = 0; row < items.appearances!.size; row++) {
      const look = items.appearances!.get(row)!
      for (let i = 0; i < look.frameCount; i++)
        expectSame(items, all.appearances!.get(row)!.frame(i)!, look.frame(i)!)
    }
    for (const group of ['creatures', 'effects', 'missiles'] as const) {
      const one = await loadPack(memoryReader(files), { parts: [group] })
      for (const look of one[group]!)
        for (let i = 0; i < look.frameCount; i++)
          expectSame(one, all[group]!.get(look.cid)!.frame(i)!, look.frame(i)!)
    }
    for (const look of all.creatures!)
      for (let i = 0; i < look.frameCount; i++) seen.add(look.mask(i)!)
    expect(seen.size).toBe(all.frames!.size) // no frame of the table is left over
  })

  it('still loads a 1.0.0 pack, and says when a pack lacks a group', async () => {
    const files = await built
    const { groups: _, groupPages: __, ...rest } = files.manifest
    const old = { ...files, manifest: { ...rest, schema: '1.0.0' } }
    expect((await loadPack(memoryReader(old))).items!.get(2004)!.name).toBe('gold coin')
    const reads: string[] = []
    await expect(loadPack(memoryReader(old, reads), { parts: ['creatures'] })).rejects.toThrow(
      'it has no creatures (schema 1.0.0)'
    )
    expect(reads).toEqual(['pack.json'])
  })

  it('lets the caller refuse the pack from its manifest before reading anything else', async () => {
    const reads: string[] = []
    const refuse = (manifest: PackManifest) => {
      throw new Error(`no ${manifest.client}`)
    }
    await expect(loadPack(memoryReader(await built, reads), { check: refuse })).rejects.toThrow(
      'no 860'
    )
    expect(reads).toEqual(['pack.json'])
  })

  it('refuses another major schema', async () => {
    const pack = await built
    const reader = memoryReader({ ...pack, manifest: { ...pack.manifest, schema: '2.0.0' } })
    await expect(loadPack(reader)).rejects.toThrow('schema 2.0.0')
  })

  it('gets appearances by row', async () => {
    const { appearances } = await loadPack(memoryReader(await built))
    expect(appearances!.size).toBe(6)
    expect(appearances!.get(1)!.cid).toBe(101)
    expect(appearances!.get(6)).toBeUndefined()
  })
})

describe('urlReader', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('fetches files under the pack URL and fails on HTTP errors', async () => {
    const fetch = vi.fn(async (url: URL) =>
      url.pathname.endsWith('pack.json') ? new Response('{}') : new Response('', { status: 404 })
    )
    vi.stubGlobal('fetch', fetch)
    const read = urlReader('https://cdn.example/packs/860')
    expect(new TextDecoder().decode(await read('pack.json'))).toBe('{}')
    expect(String(fetch.mock.calls[0]![0])).toBe('https://cdn.example/packs/860/pack.json')
    await expect(read('page-0.png')).rejects.toThrow('HTTP 404')
  })
})

describe('checkCompatibility', () => {
  const manifest = (lineage: PackManifest['lineage']) => ({ lineage }) as PackManifest

  it('is ok on the same OTB, warns on an older minor, refuses a newer minor or another lineage', () => {
    expect(
      checkCompatibility(manifest({ otbMajor: 1, otbMinor: 3 }), { otbMajor: 1, otbMinor: 3 }).level
    ).toBe('ok')
    expect(
      checkCompatibility(manifest({ otbMajor: 3, otbMinor: 23 }), { otbMajor: 3, otbMinor: 10 })
        .level
    ).toBe('warn')
    expect(
      checkCompatibility(manifest({ otbMajor: 3, otbMinor: 20 }), { otbMajor: 3, otbMinor: 23 })
        .level
    ).toBe('error')
    expect(
      checkCompatibility(manifest({ otbMajor: 1, otbMinor: 3 }), { otbMajor: 3, otbMinor: 20 })
        .level
    ).toBe('error')
  })

  it('warns for a pack built without an OTB', () => {
    expect(checkCompatibility(manifest(null), { otbMajor: 3, otbMinor: 20 }).level).toBe('warn')
  })
})

describe('the /load entry', () => {
  it('imports no Node module and no other package', () => {
    const seen = new Set<string>()
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      for (const [, kind, from] of source.matchAll(
        /^(import|export)(?! type)[^'"]*from '([^']+)'/gm
      )) {
        void kind
        expect(from, `${file} imports ${from}`).toMatch(/^\.\//)
        visit(join(dirname(file), from!.replace(/\.js$/, '.ts')))
      }
    }
    visit(join(import.meta.dirname, 'load.ts'))
    expect(seen.size).toBeGreaterThan(2)
    // The content builder carries the name map; a page that only loads packs must not pull it in.
    expect([...seen].some((file) => file.endsWith('backpack-content.ts'))).toBe(false)
  })

  it('exposes the constants that read a loaded pack', async () => {
    const load = await import('./load.js')
    const content = await import('./content.js')
    expect(load.ItemFlag).toBe(content.ItemFlag)
    expect(load.FloorChange).toBe(content.FloorChange)
    expect(load.StackOrder).toBe(content.StackOrder)
    expect(load.AppearanceFlag).toBe(content.AppearanceFlag)
  })
})

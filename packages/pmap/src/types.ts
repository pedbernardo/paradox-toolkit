import type { TextCodec } from '@paradoxlab/utils'

/** The OTB version the sids belong to: a sid means nothing outside its lineage. */
export type PmapLineage = {
  readonly otbMajor: number
  readonly otbMinor: number
}

export type PmapTown = {
  readonly id: number
  readonly name: string
  /** Where its temple is. */
  readonly x: number
  readonly y: number
  readonly z: number
}

/** A tile where a monster is born, and born again after it dies. */
export type PmapSpawn = {
  /** The id of the monster, in the terms of whoever runs the map. */
  readonly monster: string
  readonly x: number
  readonly y: number
  readonly z: number
  /** How long until the next one, when it is not what the monster has everywhere. */
  readonly respawnSeconds?: { readonly from: number; readonly to: number }
}

/** An item of the map that opens the depot of a town. */
export type PmapDepot = {
  /** Its index in the columns of `PmapItems`. */
  readonly item: number
  readonly town: number
}

/** What the map has written on an item: a sign, a book. */
export type PmapText = {
  /** Its index in the columns of `PmapItems`. */
  readonly item: number
  /** At least a letter. */
  readonly text: string
  /** Who wrote it; empty for nobody. */
  readonly author: string
}

export type PmapPosition = {
  readonly x: number
  readonly y: number
  readonly z: number
}

/** An item of the map that takes whoever steps on it somewhere else. */
export type PmapTeleport = {
  /** Its index in the columns of `PmapItems`. */
  readonly item: number
  /** Where it takes to. */
  readonly to: PmapPosition
}

/** What only a few items of a map have. */
export type PmapItemMarks = {
  /** The id of the town whose depot it opens. */
  readonly depot?: number
  /** What is written on it, at least a letter. */
  readonly text?: string
  /** Who wrote the text; says nothing without one. */
  readonly author?: string
  /** Where it takes whoever steps on it. */
  readonly teleport?: PmapPosition
}

/**
 * The chunks that have tiles, by floor, then row, then column. Chunk `c` holds the tiles
 * `tileStart[c]` to `tileStart[c + 1] - 1`.
 */
export type PmapChunks = {
  readonly count: number
  /** In chunks: the first tile of the chunk is at `x * PMAP_CHUNK_SIZE`. */
  readonly x: Uint16Array
  readonly y: Uint16Array
  readonly z: Uint8Array
  readonly tileStart: Uint32Array
}

/**
 * Every tile, chunk by chunk and by row and column inside each. Tile `t` holds the items
 * `itemStart[t]` to `itemStart[t + 1] - 1`.
 */
export type PmapTiles = {
  readonly count: number
  readonly x: Uint16Array
  readonly y: Uint16Array
  readonly z: Uint8Array
  /** `PmapTileFlag` bits. */
  readonly flags: Uint32Array
  readonly itemStart: Uint32Array
}

/** The items of every tile, in the order the map lists them. */
export type PmapItems = {
  readonly count: number
  readonly sid: Uint16Array
  /** Count of a stackable or color of a fluid; 0 for an item without one. */
  readonly amount: Uint8Array
}

/** A whole map as columns: one typed array per field, no object per tile or item. */
export type PmapMap = {
  readonly lineage: PmapLineage
  /** Size the map declares; tiles may lie outside it. */
  readonly width: number
  readonly height: number
  readonly chunks: PmapChunks
  readonly tiles: PmapTiles
  readonly items: PmapItems
  readonly towns: readonly PmapTown[]
  /** By floor, then row, then column, no two on a tile. */
  readonly spawns: readonly PmapSpawn[]
  /** By item, each once. */
  readonly depots: readonly PmapDepot[]
  /** By item, each once. */
  readonly texts: readonly PmapText[]
  /** By item, each once. */
  readonly teleports: readonly PmapTeleport[]
}

export type PmapProperties = Pick<PmapMap, 'lineage' | 'width' | 'height'>

/** Takes the tiles of a map in any order; items go to the last tile begun. */
export type PmapBuilder = {
  /** Starts a tile; throws `RangeError` for a position off the map or one given before. */
  tile(x: number, y: number, z: number, flags?: number): void
  item(sid: number, amount?: number, marks?: PmapItemMarks): void
  town(town: PmapTown): void
  /** Has a monster be born on a tile, in any order; `build` throws for two on the same one. */
  spawn(spawn: PmapSpawn): void
  build(properties: PmapProperties): PmapMap
}

/** Compresses bytes with zlib's deflate, e.g. `deflateSync` of `node:zlib`. */
export type Deflate = (data: Uint8Array) => Uint8Array | Promise<Uint8Array>

/**
 * Undoes `Deflate`. `size` is how many bytes must come out: stop past it, or a small hostile file
 * could fill the memory. In Node: `(data, size) => inflateSync(data, { maxOutputLength: size })`.
 */
export type Inflate = (data: Uint8Array, size: number) => Uint8Array | Promise<Uint8Array>

export type PmapWriteOptions = {
  deflate: Deflate
  /** Chunks compressed together (default 4096). Fewer make a larger file with smaller buffers. */
  chunksPerBlock?: number
}

export type PmapReadOptions = {
  inflate: Inflate
  /** Most bytes all sections may take uncompressed (default 1 GiB, about ten times the largest map known). */
  maxBytes?: number
}

export type PmapReadResult = {
  readonly map: PmapMap
  /** Tags of sections this version does not know, which were skipped. */
  readonly skippedSections: readonly string[]
}

export type ConvertOptions = {
  /** Required for OTBM v1: whether a sid stores its count inline (`inlineCountOf` in `@paradoxlab/otb`). */
  hasInlineCount?: (sid: number) => boolean
  /** Codec of the strings of the OTBM (default windows-1252). A `.pmap` is always UTF-8. */
  text?: TextCodec
}

/** Something of the OTBM that the `.pmap` does not hold, and how many times it was there. */
export type PmapOmission = {
  /** e.g. `attribute:actionId`, `contained-item`, `house-tile`. */
  readonly kind: string
  readonly count: number
}

export type ConvertResult = {
  readonly map: PmapMap
  /** By kind, in alphabetical order; empty when nothing was left out. */
  readonly omissions: readonly PmapOmission[]
}

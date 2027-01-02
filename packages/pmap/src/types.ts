import type { TextCodec } from '@paradoxlab/utils'

/** The OTB version the sids belong to: a sid means nothing outside its lineage. */
export type PmapLineage = {
  readonly otbMajor: number
  readonly otbMinor: number
}

export type PmapPosition = {
  readonly x: number
  readonly y: number
  readonly z: number
}

/** What it says in other languages than the main one of the map, by language tag (`pt-BR`). */
export type PmapTranslations = Readonly<Record<string, string>>

export type PmapTown = {
  readonly id: number
  readonly name: string
  readonly translations?: PmapTranslations
  /** Where its temple is. */
  readonly x: number
  readonly y: number
  readonly z: number
}

export type PmapHouseProperties = {
  /** What a server knows it by: never given to another house. */
  readonly id: number
  /** Empty while it has none. */
  readonly name: string
  readonly translations?: PmapTranslations
  /** Where whoever is sent out of it goes. */
  readonly entry?: PmapPosition
  /** The id of its town. */
  readonly town?: number
  /** 0 for none. */
  readonly rent: number
  readonly guildhall: boolean
}

export type PmapHouse = PmapHouseProperties & {
  /** Its tiles, by their index in the columns of `PmapTiles`, rising. */
  readonly tiles: Uint32Array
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

export type PmapDirection = 'north' | 'east' | 'south' | 'west'

/** The tile where an NPC stands from the start. */
export type PmapNpc = {
  /** The id of the NPC, in the terms of whoever runs the map. */
  readonly npc: string
  readonly x: number
  readonly y: number
  readonly z: number
  readonly direction?: PmapDirection
}

/** An item of the map that opens the depot of a town. */
export type PmapDepot = {
  /** Its item number. */
  readonly item: number
  readonly town: number
}

/** An item of the map that takes whoever steps on it somewhere else. */
export type PmapTeleport = {
  /** Its item number. */
  readonly item: number
  /** Where it takes to. */
  readonly to: PmapPosition
}

/** A number that an item of the map has: an action id, its charges. */
export type PmapItemValue = {
  /** Its item number. */
  readonly item: number
  readonly value: number
}

/**
 * How far a player can take an item from its place: not at all, dragging it, or also carrying it
 * away.
 */
export type PmapMobility = 'fixed' | 'movable' | 'takeable'

export type PmapItemMobility = {
  /** Its item number. */
  readonly item: number
  readonly mobility: PmapMobility
}

/** Words in the main language of the map, at least a letter, and in others. */
export type PmapWords = {
  readonly text: string
  readonly translations?: PmapTranslations
}

/** What an item of the map says of itself when looked at. */
export type PmapDescription = PmapWords & {
  /** Its item number. */
  readonly item: number
}

/** What the map has written on an item: a sign, a book. */
export type PmapText = PmapWords & {
  /** Its item number. */
  readonly item: number
  /** Who wrote it; empty for nobody. */
  readonly author: string
}

/** What only a few items of a map have. */
export type PmapItemMarks = {
  /** The id of the town whose depot it opens. */
  readonly depot?: number
  /** What is written on it. */
  readonly text?: PmapWords & { readonly author?: string }
  /** What it says of itself when looked at. */
  readonly description?: PmapWords
  /** Where it takes whoever steps on it. */
  readonly teleport?: PmapPosition
  /** From 1; many items may have the same. */
  readonly actionId?: number
  /** From 1; meant for one item, which the format does not demand. */
  readonly uniqueId?: number
  readonly charges?: number
  /** The number of a door, from 1. */
  readonly door?: number
  /** When it is not the one of its sid. */
  readonly mobility?: PmapMobility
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

/** The items on tiles, in the order the map lists them. Their item numbers are their indexes. */
export type PmapItems = {
  readonly count: number
  readonly sid: Uint16Array
  /** Count of a stackable or color of a fluid; 0 for an item without one. */
  readonly amount: Uint8Array
}

/**
 * The items inside other ones, by container and in its order. Their item numbers go on from those of
 * `PmapItems`: entry `n` is the item `items.count + n`.
 */
export type PmapContained = {
  readonly count: number
  /** The item number of what each is in, always below its own. */
  readonly within: Uint32Array
  readonly sid: Uint16Array
  readonly amount: Uint8Array
}

/** What the items of a map have besides a sid and an amount, each list by item number. */
export type PmapMarkLists = {
  readonly depots: readonly PmapDepot[]
  readonly texts: readonly PmapText[]
  readonly descriptions: readonly PmapDescription[]
  readonly teleports: readonly PmapTeleport[]
  readonly actionIds: readonly PmapItemValue[]
  readonly uniqueIds: readonly PmapItemValue[]
  readonly charges: readonly PmapItemValue[]
  readonly doors: readonly PmapItemValue[]
  readonly mobilities: readonly PmapItemMobility[]
}

/** A whole map as columns: one typed array per field, no object per tile or item. */
export type PmapMap = PmapMarkLists & {
  readonly lineage: PmapLineage
  /** Size the map declares; tiles may lie outside it. */
  readonly width: number
  readonly height: number
  /** The language in which every text is, as a language tag (`en`, `pt-BR`). */
  readonly language: string
  /** What the map says of itself; empty for nothing. */
  readonly description: string
  readonly chunks: PmapChunks
  readonly tiles: PmapTiles
  readonly items: PmapItems
  readonly contained: PmapContained
  readonly towns: readonly PmapTown[]
  /** By id. */
  readonly houses: readonly PmapHouse[]
  /** By floor, then row, then column, no two on a tile. */
  readonly spawns: readonly PmapSpawn[]
  /** By floor, then row, then column, no two on a tile. */
  readonly npcs: readonly PmapNpc[]
}

export type PmapProperties = Pick<PmapMap, 'lineage' | 'width' | 'height' | 'language'> & {
  readonly description?: string
}

/** Takes the tiles of a map in any order; items go to the last tile begun. */
export type PmapBuilder = {
  /**
   * Starts a tile, of a house when it is given the id of one; throws `RangeError` for a position off
   * the map or one given before.
   */
  tile(x: number, y: number, z: number, flags?: number, house?: number): void
  /** Returns what `contained` knows the item by, which is not its item number. */
  item(sid: number, amount?: number, marks?: PmapItemMarks): number
  /** Puts an item in another one, after those already there, and returns what it is known by. */
  contained(within: number, sid: number, amount?: number, marks?: PmapItemMarks): number
  town(town: PmapTown): void
  /** Declares a house; `build` throws for a tile of one never declared. */
  house(house: PmapHouseProperties): void
  /** Has a monster be born on a tile, in any order; `build` throws for two on the same one. */
  spawn(spawn: PmapSpawn): void
  /** Has an NPC stand on a tile, in any order; `build` throws for two on the same one. */
  npc(npc: PmapNpc): void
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

/** One text of a map to translate, found again by where it is and what it says. */
export type PmapTranslationEntry = {
  /** The text or the description of an item of a tile, or the name of a town or house. */
  readonly of: 'text' | 'description' | 'town' | 'house'
  /** The tile, for a text or a description. */
  readonly at?: PmapPosition
  /** The town or house, for a name. */
  readonly id?: number
  /** What it says in the main language. */
  readonly original: string
  /** Empty for none. */
  readonly translation: string
}

/** Everything a map says, to be translated to one language. */
export type PmapTranslationFile = {
  readonly language: string
  readonly entries: readonly PmapTranslationEntry[]
}

export type TranslateResult = {
  readonly map: PmapMap
  /** Entries whose original the map does not say there any more. */
  readonly refused: readonly PmapTranslationEntry[]
}

/** The name OTServer files have for each monster and NPC, by the id the map has for it. */
export type CreatureNames = Readonly<Record<string, string>>

/** Something one format does not hold, and how many times it was there. */
export type PmapOmission = {
  /** e.g. `attribute:duration`, `waypoint`, `mobility`. */
  readonly kind: string
  readonly count: number
}

export type FromOtbmOptions = {
  /** The language the texts of the map are in, as a language tag (`en`, `pt-BR`). */
  language: string
  /** Required for OTBM v1: whether a sid stores its count inline (`inlineCountOf` in `@paradoxlab/otb`). */
  hasInlineCount?: (sid: number) => boolean
  /** Whether a sid is a pile: with it, a count of 0 is told only for those, where it says something. */
  isStackable?: (sid: number) => boolean
  /** Codec of the strings of the OTBM (default windows-1252). A `.pmap` is always UTF-8. */
  text?: TextCodec
  /** The bytes of its spawn file. */
  spawns?: Uint8Array
  /** The bytes of its house file. */
  houses?: Uint8Array
  /** Spawns with this time take the one of their monster. */
  defaultSpawnSeconds?: number
  /** Without it, or for one it does not name, a creature keeps the name of the file as its id. */
  names?: CreatureNames
}

export type FromOtbmResult = {
  readonly map: PmapMap
  /** By kind, in alphabetical order; empty when nothing was left out. */
  readonly omissions: readonly PmapOmission[]
  /** Unique ids that more than one item has; all of them keep it. */
  readonly repeatedUniqueIds: readonly number[]
}

export type ToOtbmOptions = {
  /** Which language to write (default the main one of the map), which stands in where it has none. */
  language?: string
  /** Version of the OTBM (default 2). */
  version?: 2 | 3
  /** Codec of the strings of the OTBM (default windows-1252). */
  text?: TextCodec
  /** The file names the OTBM has for the other two (default `map-spawn.xml` and `map-house.xml`). */
  spawnFile?: string
  houseFile?: string
  /** The time of a spawn without one of its own (default 60). */
  defaultSpawnSeconds?: number
  /** Without it, or for one it does not have, a creature goes by its id. */
  names?: CreatureNames
}

export type ToOtbmResult = {
  readonly otbm: Uint8Array
  /** Absent for a map without spawns and NPCs; the OTBM then names no such file. */
  readonly spawns?: Uint8Array
  /** Absent for a map without houses; the OTBM then names no such file. */
  readonly houses?: Uint8Array
  /** By kind, in alphabetical order; empty when nothing was left out. */
  readonly omissions: readonly PmapOmission[]
}

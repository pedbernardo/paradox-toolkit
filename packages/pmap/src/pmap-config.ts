/** Tiles on each side of a chunk. */
export const PMAP_CHUNK_SIZE = 32

/** Bits of `PmapTiles.flags`, the ones OTServer maps use; a map may carry others. */
export const PmapTileFlag = {
  ProtectionZone: 1 << 0,
  NoPvp: 1 << 2,
  NoLogout: 1 << 3,
  PvpZone: 1 << 4,
  Refresh: 1 << 5
} as const

export const PMAP_VERSION = 1

// Internal from here on: the layout, shared by the writer and the reader.

export const CHUNK_SHIFT = 5
export const CHUNK_MASK = PMAP_CHUNK_SIZE - 1
export const CHUNK_AREA = PMAP_CHUNK_SIZE * PMAP_CHUNK_SIZE
/** One bit per tile of a chunk. */
export const PRESENCE_BYTES = CHUNK_AREA / 8
export const FLOOR_MAX = 15
export const POSITION_MAX = 0xffff

export const MAGIC = 'PMAP'
/** Magic, version, reserved, lineage, size and section count. */
export const HEADER_BYTES = 24
/** Tag, stored size and full size. */
export const SECTION_ENTRY_BYTES = 12
export const CHECKSUM_BYTES = 4
/** Position, tile count and item count of a chunk. */
export const CHUNK_ENTRY_BYTES = 11

/** Items inside items, the one on the tile included: as many as the OTBM reader takes. */
export const NESTING_MAX = 32
export const STRING_BYTES_MAX = 0xffff
export const U16_MAX = 0xffff
export const U32_MAX = 0xffff_ffff

/** Every section there is. Those of `REPEATABLE` come as many times as needed, the others once. */
export const Section = {
  Info: 'INFO',
  Chunks: 'CHNK',
  Tiles: 'TILE',
  Contained: 'CONT',
  Towns: 'TOWN',
  Houses: 'HOUS',
  Spawns: 'SPWN',
  Npcs: 'NPCS',
  Language: 'LANG',
  Depots: 'DEPO',
  Texts: 'TEXT',
  Descriptions: 'DESC',
  Teleports: 'TELE',
  ActionIds: 'ACTN',
  UniqueIds: 'UNIQ',
  Charges: 'CHRG',
  Doors: 'DOOR',
  Mobilities: 'MOBI'
} as const

export const REPEATABLE: ReadonlySet<string> = new Set([Section.Tiles, Section.Language])

export const CHUNKS_PER_BLOCK = 4096
export const MAX_BYTES = 1 << 30

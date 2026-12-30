# @paradoxlab/pmap

[![npm](https://img.shields.io/npm/v/@paradoxlab/pmap.svg)](https://www.npmjs.com/package/@paradoxlab/pmap)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)

A map format for game servers and editors. A `.pmap` is converted once from an OTBM and read whole into typed arrays, with no object per tile: a map of 9.5 million tiles reads in about 0.4 s.

- **Items by sid**, in the order of the original map, with their amount (count of a stackable, color of a fluid).
- **Checked on reading:** a truncated, altered or oversized file is an error, never half a map.
- **Room to grow:** a reader skips the sections it does not know, and names them.
- **The root entry knows no OTServer format.** Only `/convert` and the command line load the OTBM reader.

## Installation

```bash
npm install @paradoxlab/pmap
```

## Converting a map

```bash
npx pmap convert --otbm map.otbm --otb items.otb --out map.pmap
```

`--otb` is required for OTBM v1, which stores counts that only the item file tells apart. `--text` names the encoding of the town names when it is not windows-1252.

The converter tells what it leaves out, by kind and count:

```
map.pmap: 525175 tiles, 586588 items, 3 towns, OTB 1.3, 0.33 MB in 0.3 s
Left out, since a .pmap does not hold it:
  attribute:houseDoorId: 180
```

Version 1 holds tiles, their flags, items, amounts, towns, spawns, depots, what is written on items and where teleports take to. Other item attributes, container contents, houses and waypoints are left for later versions, as new sections.

## Placing monsters

A spawn is one monster on one tile, named by the id your server knows it by. There is no area and no radius. The time to come back is the monster's own, unless the spawn says another:

```json
{
  "spawns": [
    { "monster": "rat", "x": 1000, "y": 1000, "z": 8 },
    { "monster": "dragon", "x": 1010, "y": 1004, "z": 8, "respawnSeconds": { "from": 450, "to": 900 } }
  ]
}
```

```bash
npx pmap spawns --map map.pmap --points spawns.json --out map-with-spawns.pmap
```

They take the place of the ones the map had. From code, `withSpawns(map, spawns)` does the same, and `builder.spawn(...)` places them in a map being built. They are in `map.spawns`.

## Depots

The town of a depot is kept with the item that opens it, not with its tile: `map.depots` lists each one as the index of the item and the id of the town. A map being built says it with the item, and the index is worked out when it is laid out:

```ts
builder.item(2589, 0, { depot: 1 })
```

Whether the item is a depot and the town exists is for what runs the map to check: the format knows no item.

## Texts

What the map has written on a sign, a book or any other item is in `map.texts`: the index of the item, the text, and who wrote it, empty for nobody. A map being built says it with the item:

```ts
builder.item(1429, 0, { text: 'Depot' })
builder.item(1950, 0, { text: 'Day one.', author: 'Mago' })
```

Whether an item can be read, and from how far, is for what runs the map to say.

## Teleports

Where an item takes whoever steps on it is in `map.teleports`: the index of the item and the position. A map being built says it with the item:

```ts
builder.item(1387, 0, { teleport: { x: 1032, y: 1032, z: 7 } })
```

Whether the item is a teleport, and there is a tile where it leads, is for what runs the map to check.

## From code

`convertOtbm` returns the map and the same list:

```ts
import { inlineCountOf } from '@paradoxlab/otb'
import { convertOtbm } from '@paradoxlab/pmap/convert'

const { map, omissions } = convertOtbm(otbmBytes, { hasInlineCount: inlineCountOf(otb) })
```

## Reading

```ts
import { readFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { PmapTileFlag, readPmap } from '@paradoxlab/pmap'

const { map } = await readPmap(await readFile('map.pmap'), {
  inflate: (data, size) => inflateSync(data, { maxOutputLength: size })
})

const { tiles, items } = map
for (let t = 0; t < tiles.count; t++) {
  const isSafe = (tiles.flags[t]! & PmapTileFlag.ProtectionZone) !== 0
  // The tile is at tiles.x[t], tiles.y[t], tiles.z[t], and its items are these:
  for (let i = tiles.itemStart[t]!; i < tiles.itemStart[t + 1]!; i++) {
    items.sid[i]
    items.amount[i] // 0 for an item without one
  }
}
```

In a browser, pass `inflateWeb` instead. Compression is a parameter so the package brings no Node module along; `size` lets it stop a file that inflates past what it declared. `maxBytes` (1 GiB by default) is the most a map may take uncompressed.

A sid means something only within its OTB lineage, `map.lineage`: compare it with the one of your items (`checkCompatibility` of `@paradoxlab/backpack/load` does).

`map.chunks` groups the tiles in squares of 32 by 32 of one floor: chunk `c` holds the tiles from `tileStart[c]` to `tileStart[c + 1] - 1`. Tiles are ordered by floor, chunk row, chunk column, row and column.

## Writing

```ts
import { deflateSync } from 'node:zlib'
import { PmapTileFlag, createPmapBuilder, writePmap } from '@paradoxlab/pmap'

const builder = createPmapBuilder()
builder.tile(1000, 1000, 7, PmapTileFlag.ProtectionZone) // tiles in any order
builder.item(106)
builder.item(2148, 50)
builder.town({ id: 1, name: 'Thais', x: 1000, y: 1000, z: 7 })
const map = builder.build({ lineage: { otbMajor: 1, otbMinor: 3 }, width: 2048, height: 2048 })

const bytes = await writePmap(map, { deflate: (data) => deflateSync(data) })
```

The same map gives the same bytes before compression, whatever order its tiles came in. The layout is in [BINARY-FORMATS.md](../../docs/BINARY-FORMATS.md#pmap---our-map-format), and timings in [results/perf.md](results/perf.md).

# @paradoxlab/pmap

[![npm](https://img.shields.io/npm/v/@paradoxlab/pmap.svg)](https://www.npmjs.com/package/@paradoxlab/pmap)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)

A map format for game servers and editors. A `.pmap` is the original of a map, all of it in one file: tiles, items and what is in them, houses, spawns, NPCs and texts in several languages. It is imported from an OTBM and exported to one, and read whole into typed arrays, with no object per tile: a map of 9.5 million tiles reads in about 0.4 s.

- **Items by sid**, in the order of the original map, with their amount (count of a stackable, color of a fluid).
- **Checked on reading:** a truncated, altered or oversized file is an error, never half a map.
- **Told, not lost in silence:** what one format does not hold of the other is counted by kind, both ways.
- **The root entry knows no OTServer format.** Only `/convert` and the command line load the OTBM reader.

Until 1.0.0, the format may change in any release without a new version number: a map is refused when it does not fit, and has to be imported again.

## Installation

```bash
npm install @paradoxlab/pmap
```

## How it works

An OTBM is a tree: to know anything of a tile, a program walks the nodes before it. A `.pmap` is a set of columns: one array with the x of every tile, one with the sid of every item, and so on. Reading one is filling arrays, and a server goes through them without an object per tile.

```
header      OTB lineage, size of the map, table of sections, CRC-32
INFO        main language, description
CHNK        which squares of 32 x 32 tiles there are, and how much is in each
TILE ...    tiles and the items on them, in blocks of up to 4,096 squares
TOWN        towns
CONT        items inside other items
HOUS SPWN NPCS                                       houses, spawns, NPCs
DEPO TEXT DESC TELE ACTN UNIQ CHRG DOOR MOBI         what some items have, a list each
LANG ...    translations, a section per language
```

| Choice | Why |
|---|---|
| Every item has a number, the contained ones after those on tiles | Whatever an item has points to one number, wherever it lies, and who draws the floor never meets what is in a chest |
| What few items have is a list apart | The millions of items with nothing but a sid pay nothing for it, and a map without any has no section |
| Each section is compressed on its own, and the tiles in blocks | About as small as one stream for the file, and a region could be read without the rest |
| One order for everything | The same map gives the same file, so two can be compared |
| A section it does not know is an error | A tool that skipped it would erase it when writing the map back |
| Nothing derived, nothing of a running game | Two copies of a fact cannot disagree, and a map is not a saved game |

The numbers behind these and what was rejected are in [ADR 0005](../../docs/adr/0005-pmap-format.md), and every byte is in [BINARY-FORMATS.md](../../docs/BINARY-FORMATS.md#pmap---our-map-format).

| You want to | Use |
|---|---|
| Bring a map from an OTBM, or take it to one | `pmap import`, `pmap export`, or `fromOtbm`, `toOtbm` |
| Load a map in a server or a renderer | `readPmap`, and the columns |
| Look one item up | `marksOf`, `contentsOf`, `tileOf` |
| Make or change a map from code | `createPmapBuilder`, `writePmap` |
| Translate it | `pmap texts export`, `pmap texts import`, `textIn`, `nameIn` |

## From an OTBM

```bash
npx pmap import --otbm map.otbm --otb items.otb --spawns map-spawn.xml --houses map-house.xml --language en --out map.pmap
```

- `--language` is the language the texts of the map are in.
- `--otb` is required for OTBM v1, which stores counts that only the item file tells apart.
- `--spawns` and `--houses` are the files editors keep beside the map.
- `--names` is a JSON file with the name of each creature by the id your server knows it by, `{ "orc-berserker": "Orc Berserker" }`. Without it, the name is the id.
- `--default-spawn-time 60` has the spawns of 60 seconds take the time of their monster.
- `--text` names the encoding of the texts of the OTBM when it is not windows-1252.

It tells what it leaves out, by kind and count:

```
map.pmap: 271484 tiles, 368650 items, 2 towns, 31 houses, 398 spawns, 0 NPCs, OTB 3.19, 0.28 MB in 0.2 s
Left out, since a .pmap does not hold it:
  attribute:count-of-0: 30
  map:description: 1
  spawn:radius: 178
```

| Left out | Why |
|---|---|
| `waypoint` | They are bookmarks of an editor |
| `attribute:duration`, `decayState`, `writtenDate`, `sleeperGuid`, `sleepStart` | They are of a running game, not of a map |
| `attribute:count-of-0` | A pile of nothing; it goes back without a count |
| `tile-of-house-0` | It says it is of a house, and not of which |
| `spawn:radius`, `spawn:direction`, `spawn:time-of-0`, `spawn:second-monster-on-tile` | A spawn is one monster on one tile |
| `map:description` | The ones editors sign a map with, before the last |
| `unknown-…` | What the OTBM reader does not know either |

## To an OTBM

```bash
npx pmap export --map map.pmap --out map.otbm
```

It writes `map.otbm`, and `map-spawn.xml` and `map-house.xml` beside it when the map has spawns or houses. All that an OTBM and its files can hold goes; **mobility**, the other languages and ranges of spawn time are told. `--language` picks which language to write, `--otbm-version 3` writes an OTBM v3 instead of a v2, `--text` names its encoding, and `--names` and `--default-spawn-time` undo what they do when importing.

## What items have

An item is a sid and an amount. What only a few have is in a list each, by **item number**: the place of the item among all those of the map.

| `PmapMap` | In a builder | What |
|---|---|---|
| `actionIds`, `uniqueIds` | `actionId`, `uniqueId` | The ids scripts find it by |
| `texts` | `text: { text, author?, translations? }` | What is written on it |
| `descriptions` | `description: { text, translations? }` | What it says of itself when looked at |
| `depots` | `depot` | The id of the town whose depot it opens |
| `teleports` | `teleport: { x, y, z }` | Where it takes whoever steps on it |
| `charges` | `charges` | |
| `doors` | `door` | The number of a door of a house |
| `mobilities` | `mobility` | `fixed`, `movable` (dragged, not carried) or `takeable`, when it is not as its sid says |

```ts
builder.item(1740, 0, { mobility: 'fixed', actionId: 1000 })
marksOf(map, item) // { mobility: 'fixed', actionId: 1000 }
```

A server reads the lists once, when it loads the map; `marksOf` looks one item up. Whether the item is a depot, or there is a tile where a teleport leads, is for what runs the map to check: the format knows no item.

**Mobility** is of the one item, not of what it holds or lies on it.

## Containers

What lies in other items is in `map.contained`, so the items of a tile are only the ones on the floor. They go on with the same numbering, entry `n` being the item `map.items.count + n`, and have all that any item has:

```ts
const chest = builder.item(1740)
const bag = builder.contained(chest, 1987)
builder.contained(bag, 2148, 50, { actionId: 1000 })
```

```ts
const { first, end } = contentsOf(map, item) // the item numbers right inside it
tileOf(map, item) // the tile it is on, however deep
```

## Languages

A map has one main language, and everything it says is in it. Texts, descriptions and the names of towns and houses may have translations besides, each map as many as it has:

```ts
builder.item(1429, 0, { text: { text: 'Depot', translations: { 'pt-BR': 'Depósito' } } })

textIn(text, 'pt-BR') // the one of that language, or else the one of pt, or else the main one
nameIn(town, 'pt-BR')
```

To translate a map, write all it says to a file, fill in each `translation`, and bring it back:

```bash
npx pmap texts export --map map.pmap --language pt-BR --out pt-BR.json
npx pmap texts import --map map.pmap --texts pt-BR.json --out map.pmap
```

Each entry has the tile it is on and the original. Where the map says something else by then, the translation is refused and told. An empty one takes out the one the map had. From code: `translationFileOf` and `withTranslations`.

## Houses

```ts
builder.house({ id: 1, name: 'Harbour Inn', entry: { x: 999, y: 1000, z: 7 }, town: 1, rent: 500, guildhall: false })
builder.tile(1000, 1000, 7, 0, 1) // a tile of house 1
```

`map.houses` has them by id, each with its `tiles`. Name, entry and town may be missing, so that unfinished work can be saved. Size, beds and doors come from the tiles and their items, and who owns it is for the server to keep.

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

They take the place of the ones the map had. From code, `withSpawns(map, spawns)` does the same, refusing a spawn where the map has no tile, and `builder.spawn(...)` places them in a map being built. They are in `map.spawns`.

NPCs are in `map.npcs`, one to a tile, each with its id and maybe the way it faces: `builder.npc({ npc: 'alice', x: 1000, y: 1000, z: 7, direction: 'south' })`.

## Converting from code

```ts
import { inlineCountOf } from '@paradoxlab/otb'
import { fromOtbm, toOtbm } from '@paradoxlab/pmap/convert'

const { map, omissions, repeatedUniqueIds } = fromOtbm(otbmBytes, {
  language: 'en',
  hasInlineCount: inlineCountOf(otb),
  spawns: spawnXmlBytes,
  houses: houseXmlBytes
})
const { otbm, spawns, houses } = toOtbm(map) // the last two are absent in a map without any
```

Unique ids that more than one item has are kept, and listed in `repeatedUniqueIds`. [`examples/src/pmap-convert.ts`](../../examples/src/pmap-convert.ts) goes both ways, and runs in CI.

## Reading

```ts
import { readFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { PmapTileFlag, readPmap } from '@paradoxlab/pmap'

const map = await readPmap(await readFile('map.pmap'), {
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

In a browser, pass `inflateWeb` instead, and `deflateWeb` to `writePmap`. Compression is a parameter so the package brings no Node module along; `size` lets it stop a file that inflates past what it declared. `maxBytes` (1 GiB by default) is the most a map may take uncompressed.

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
const map = builder.build({
  lineage: { otbMajor: 1, otbMinor: 3 },
  width: 2048,
  height: 2048,
  language: 'en'
})

const bytes = await writePmap(map, { deflate: (data) => deflateSync(data) })
```

The same map gives the same bytes before compression, whatever order its tiles came in. The layout is in [BINARY-FORMATS.md](../../docs/BINARY-FORMATS.md#pmap---our-map-format), and timings in [results/perf.md](results/perf.md).

# Draft: `@paradoxlab/pmap`, our own map format

Requirements from `paradox-lab` for a new toolkit package, written on 2026-12-22. This is input for a plan, not the plan: needs are fixed, the layout is a proposal to review here.

## Why

Our engine and server must not know OTServer formats. Items already reach them as an Asset Pack; the map still only exists as OTBM. `.pmap` closes that gap: OTBM is converted once, offline, and the server reads only our format.

The map does not belong in `backpack`: a pack changes with the client version, a map changes with every edit.

`mapeditor` already planned this (its ADR 0009): a `.pmap` v0 export in 0.3, guided by the engine's loader, and the full working format in 0.8. That ADR puts the package in the editor's repository and leaves its final home open. With two consumers, the toolkit is that home, so the ADR needs an update there.

## What to reuse from `mapeditor`

| From | Reuse |
|---|---|
| `core/src/model/chunk.ts` (ADR 0005, measured in S1) | The model itself: 32x32 chunks of one floor, tiles in columns, items packed per chunk with start and count, rare data in a side table |
| `core/src/io/model-visitor.ts` | Filling those columns straight from the OTBM reader, with no object per tile |
| `core/src/io/inline-count.ts` | Telling which sids of an OTBM v1 carry an inline count, from the pack's items |
| ADR 0006 | `sid` as the item identity, valid within one OTB lineage |
| S6 lessons (ADR 0015) | Ceilings on every read, size checks on every write, one compressed stream instead of one per record (15 thousand small streams made saving take 11.6 s) |

What stays out: chunk versions and copy-on-write (editing), and the source layout and unknown tails (byte fidelity to OTBM, which v0 does not promise). The S6 snapshot is not the format either: it is an uncompressed copy of the editor's memory, 3.3 times the OTBM.

From `paradox-engine`'s first `.pmap` (gzipped JSON with client ids), only the refusal of unknown versions is worth keeping.

## Required

1. **Read without objects.** The server turns the file into its own typed arrays, so the reader hands out chunk columns, not a tile object each.
2. **Universal reader.** No `node:*` and no OTServer parser behind it. The converter is a separate entry point, so a server that installs the package never loads `otbm` or `otb`.
3. **Deterministic writer.** The same map gives the same bytes before compression, with chunks in one declared order and tiles in local order. `paradox-lab` hashes the content to tie replays to it, so the hash must cover the uncompressed data: compressors may differ between runtimes.
4. **Validation on read.** Magic, version, declared sizes, chunk order, coordinates, and ceilings before any allocation. A bad file is an error, never a half-loaded map.
5. **Nothing lost in silence.** The converter reports what it leaves out, by kind and count.

## Content of v0

- **Header:** magic, format version, OTB lineage of the sids, map size, counts of chunks, tiles and items.
- **Tiles:** position and flags in 32 bits.
- **Items:** `sid`, in the order of the OTBM, and the amount of those that have one (count of a stackable, color of a fluid). Stacking order is the reader's concern, through the pack.
- **Towns:** id, name and temple position.

**Only what someone reads today.** An earlier version of this draft also had house ids, waypoints, container contents and every item attribute; no consumer uses them yet, and each would be a layout chosen without a reader to prove it. The converter counts and reports all of them, so nothing is lost in silence.

The file is made of **named sections with a length**, and a reader skips the ones it does not know. Attributes, containers, houses, waypoints and spawns enter later as new sections, without breaking files or readers.

Whether a tile blocks, its ground speed and its floor change are **not** stored. They come from the items through the pack, and a second copy could disagree with the first.

## What real maps contain

| | 7.72 map (`acceptance-otbm1-otb1-3`) | Stress (`stress-alt-otbm2-otb3-23`) |
|---|---|---|
| Tiles, items | 525,175 and 586,588 | 9,475,130 and 12,012,123 |
| Chunks of 32x32 | 1,191 | 16,176 |
| Items inside containers | 0 | 729 |
| Attributes | 309 counts, 180 doors, 62 depots, 13 texts, 1 rune charge | 911 teleports, 8,251 doors, 5,322 counts, 1,172 texts, 996 action ids and others |
| Tiles with flags | **none** | about 197,000 |
| House tiles | 0 | 515 |

The 7.72 map has no protection zone and no teleport marked, so tests of those need the stress map or a synthetic one.

## Expected size

A throwaway encoder wrote, per chunk, a bitmap of existing tiles, one byte of flags, one byte of item count and two bytes per sid. It left out attributes, houses and towns, so read these as a floor, not a target.

| | OTBM | Columns, raw | Deflate, one stream | Deflate, per chunk |
|---|---|---|---|---|
| 7.72 map | 4.56 MB | 2.39 MB | 0.36 MB | 0.41 MB |
| Stress | 108.9 MB | 45.2 MB | 7.8 MB | 8.7 MB |

Inflating the stress map as one stream took 136 ms. Compressing per chunk costs about 12% in size and keeps the door open to loading by region. The S6 lesson is about time, so measure many small streams before choosing; groups of chunks are the middle ground.

For reference, reading the stress OTBM takes 0.85 s today.

## Proposed shape

- `@paradoxlab/pmap`: types, reader and writer, universal. Compression comes in as a parameter, as `Deflate` does in `backpack`.
- `@paradoxlab/pmap/convert`: OTBM to `.pmap`, on top of `@paradoxlab/otbm`. For OTBM v1 it takes the inline count rule as a function, as the OTBM reader does.
- CLI: `pmap convert --otbm map.otbm --otb items.otb --out map.pmap`.

Chunk size is part of the format. The engine uses 16x16 internally and regroups on load, so 32 suits both.

## Not needed now

- **Loading by region.** Everything loads at boot: the stress map needs an estimated 170 MB in the engine's arrays. Chunks only keep the option open.
- **Writing OTBM back from a `.pmap`.**
- **Migrating the editor's working format.** That is its 0.8.

## Done when

- Both maps above convert, and reading the result gives the same tiles, flags, items, amounts and towns as reading the OTBM, with everything else in the report (`tests/*.local.ts`).
- The same holds in CI for a synthetic map with flags, amounts and tiles at coordinate limits, where container contents, a teleport and a house show up in the report.
- A file with a section the reader does not know still loads.
- Converting twice gives the same uncompressed bytes.
- Truncated and corrupted files are refused, under a property test.
- The root entry imports no OTServer parser, checked by a test or by the dependency rules.
- Reading the stress map is measured and recorded in `results/`.
- The format is described in `docs/SCHEMAS.md`, `CONTEXT.md` has the term, and an ADR records it.
- Published to npm.

## Questions for the plan

1. Compression per file, per chunk or per group of chunks? Recommendation: per group, decided by measuring.
2. Should `mapeditor`'s chunk model move here, with the editor depending on it? Recommendation: not in v0. Share the layout now, and look at sharing code when the editor reaches 0.8.
3. Amounts as a column or as a side table? In the 7.72 map 309 of 586,588 items have one, so a side table is likely smaller; decide by measuring.

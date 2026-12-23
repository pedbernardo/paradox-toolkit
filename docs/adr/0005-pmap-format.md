---
status: accepted
date: 2026-12-23
---

# `.pmap`: our own map format, read whole, in columns

Game servers and editors of the Paradox projects read maps in a format of their own, `.pmap`, converted once from OTBM. The package `@paradoxlab/pmap` owns it: the root entry reads and writes `.pmap` and knows no OTServer format; `/convert` turns an OTBM into one. The map stays out of the **Asset Pack** because it changes with every edit, while a pack changes with the client version.

- **Items by sid**, valid within the **OTB lineage** in the header, like an Asset Pack's.
- **Columns, not tiles as objects.** The reader hands out one typed array per field for the whole map, plus a directory of 32x32 chunks of one floor. A server turns 9.5 million tiles into its own arrays without an object for each.
- **One order.** Chunks go by floor, then row, then column, and tiles by row and column inside them; items keep the order of the OTBM. The same map gives the same bytes before compression.
- **Sections with a tag and a length.** A reader skips a section it does not know and says so. New content (item attributes, containers, houses, waypoints, spawns) enters as new sections, without breaking files or readers.
- **Only what someone reads.** The first version has tiles, flags, items, amounts and towns. The converter reports, by kind and count, everything it leaves out.
- **Nothing derived is stored**: whether a tile blocks, its speed and its floor change come from the items through the pack, so two copies can never disagree.
- **Compression is injected** (zlib's deflate), as in `backpack`, and sizes are declared, checked against a ceiling before anything is allocated.

## Considered Options

Measured on the 7.72 map (1,191 chunks) and on the stress map (16,176 chunks, 9.5 million tiles, 12 million items), deflate level 6:

| Compressed per | 7.72 | Stress |
|---|---|---|
| chunk | 0.41 MB | 8.78 MB |
| 64 chunks | 0.35 MB | 7.65 MB |
| the whole file | 0.34 MB | 7.33 MB |

- **One stream per chunk**: rejected. It is a fifth larger, and thousands of small streams were the slowest to inflate, as the editor had already found when saving.
- **One stream for the file**: the smallest and fastest, but it needs the whole map in one buffer and closes the door on loading by region.
- **Blocks of 4,096 chunks** (chosen): the 7.72 map is one block, the stress map four, each at most 57 MB before items; a reader that wants a region finds its block from the directory.
- **Low and high bytes of the sids apart**: rejected. It made both maps 6 to 11% larger.
- **JSON in columns**, as in the Asset Pack: rejected. A pack has thousands of rows; this map has millions.

## Consequences

- The editor's working format can grow from this one, section by section, instead of being a second format.
- `.pmap` does not write back to OTBM: what the converter leaves out is gone.

---
status: accepted
date: 2026-12-23
revised: 2027-01-02
---

# `.pmap`: our own map format, the original of a map, read whole, in columns

The Paradox projects keep their maps in a format of their own, `.pmap`. It is the original that is edited; an OTBM and its XML files are what it is imported from and exported to. The package `@paradoxlab/pmap` owns it: the root entry reads and writes `.pmap` and knows no OTServer format; `/convert` goes both ways. The map stays out of the **Asset Pack** because it changes with every edit, while a pack changes with the client version.

- **Items by sid**, valid within the **OTB lineage** in the header, like an Asset Pack's.
- **Columns, not tiles as objects.** The reader hands out one typed array per field for the whole map, plus a directory of 32x32 chunks of one floor. A server turns 9.5 million tiles into its own arrays without an object for each.
- **One order.** Chunks go by floor, then row, then column, and tiles by row and column inside them; items keep the order of the OTBM. The same map gives the same bytes before compression.
- **One numbering for every item.** Contained items take the numbers after the ones on tiles, by container, so a container always comes before what it holds. Whatever an item carries points to its number, wherever it lies.
- **What few items have is a section of its own**: one sorted list per attribute, typed and checked. A map without it pays nothing.
- **What OTBM cannot say has a place too**: the **mobility** of one item, and **translations** over one required **main language**.
- **Houses, spawns and NPCs are in the map**, not in files beside it. A house lists its tiles; a spawn is one monster on one tile.
- **Incomplete work can be saved**: a house may have no entry or town. What runs the map decides what it needs.
- **Only one version is read, and an unknown section is an error**, until the package reaches 1.0.0. Its maps are all ours and can be made again, and a tool that skipped what it does not know would erase it when writing the map back.
- **Nothing derived is stored**: whether a tile blocks, its speed and its floor change come from the items through the pack, and the size of a house from its tiles, so two copies can never disagree.
- **Nothing of a running game is stored**: no time left, no sleeper, no owner.
- **Compression is injected** (zlib's deflate), as in `backpack`, and sizes are declared, checked against a ceiling before anything is allocated.

Two promises hold the conversions:

- **OTBM to `.pmap` to OTBM** is a **lossless roundtrip**, except for waypoints, **runtime state** and what the OTBM reader does not know.
- **`.pmap` to OTBM** writes all that an OTBM and its XML files can hold.

Each side tells its **omissions** by kind and count.

## Considered Options

Measured on the 7.72 map (1,191 chunks) and on the stress map (16,176 chunks, 9.5 million tiles, 12 million items), deflate level 6:

| Compressed per | 7.72 | Stress |
|---|---|---|
| chunk | 0.41 MB | 8.78 MB |
| 64 chunks | 0.35 MB | 7.65 MB |
| the whole file | 0.34 MB | 7.33 MB |

- **One stream per chunk**: rejected. It is a fifth larger, and thousands of small streams were the slowest to inflate, as the editor had already found when saving.
- **One stream for the file**: the smallest and fastest, but it needs the whole map in one buffer and closes the door on loading by region.
- **Blocks of 4,096 chunks** (chosen): the 7.72 map is one block and the stress map four, 7.74 MB in all; a reader that wants a region finds its block from the directory.
- **Low and high bytes of the sids apart**: rejected. It made both maps 6 to 11% larger.
- **JSON in columns**, as in the Asset Pack: rejected. A pack has thousands of rows; this map has millions.
- **Contained items inside the run of their tile, with a depth each**, as the tree of an OTBM: rejected. Walking the stress map is about as fast (74 ms against 68), but it takes 11.5 MB for 729 items, and every reader that forgets to skip them draws on the floor what is in a chest.
- **One list of keys and values for the attributes**: rejected. It takes anything, a misspelled key included.
- **Keys in the map and texts in files beside it**: rejected. Moving a sign would mean fixing two files, and no map would explain itself.
- **Skipping unknown sections**, the first rule of this format: dropped when the map became the original.

## Consequences

- The version number stays 1 until then, even when the format changes: nobody else has maps to tell apart. A change means making the maps again. To be reviewed at 1.0.0.
- The editor's working format can be this one, instead of being a second format.
- The center and radius of OTServer spawns are lost: every monster goes back in a spawn of its own.

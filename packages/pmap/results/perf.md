# @paradoxlab/pmap: performance

2027-01-02 · Intel Core i5-1335U, 16 GB, Node 26.11.1 · `pnpm --filter @paradoxlab/pmap bench`: best of 3 in one process, with `node:zlib` at its default level. Files are already in memory.

| Map | Tiles | Items | OTBM | `.pmap` | Import | Write | Read | Export |
|---|---|---|---|---|---|---|---|---|
| small-acceptance-otbm1-otb1-3 | 525,175 | 586,588 | 4.35 MB | 0.33 MB | 101 ms | 95 ms | 19 ms | 50 ms |
| xlarge-stress-otbm2-otb3-15 | 7,835,011 | 8,602,187 | 78.70 MB | 3.08 MB | 1,160 ms | 954 ms | 292 ms | 615 ms |
| xlarge-stress-alt-otbm2-otb3-23 | 9,475,130 | 12,011,394 | 103.87 MB | 7.83 MB | 1,581 ms | 1,546 ms | 361 ms | 963 ms |

- **Import** reads the OTBM and lays the columns out in the order of the format; **write** checks and compresses them; **read** inflates, checks and fills the columns; **export** writes an OTBM from them.
- Items is the ones on tiles.
- How the sections are split and compressed was measured before choosing: see [ADR 0005](../../../docs/adr/0005-pmap-format.md).

## Against 0.5.0

The same day, both taking turns on the machine, best of two runs of the above. The format now also keeps contained items, houses and every attribute, which 0.5.0 left out.

| Map | Import | Write | Read |
|---|---|---|---|
| small-acceptance | 118 → 101 ms | 75 → 95 ms | 19 → 19 ms |
| xlarge-stress | 1,466 → 1,160 ms | 932 → 954 ms | 285 → 292 ms |
| xlarge-stress-alt | 2,145 → 1,581 ms | 1,529 → 1,546 ms | 369 → 361 ms |

Import is faster for asking one column, instead of three maps, whether a tile has anything out of the ordinary. The differences in write and read are within what a run differs from another.

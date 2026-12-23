# @paradoxlab/pmap: performance

2026-12-23 · Intel Core i5-1335U, 16 GB, Node 26.11.1 · `pnpm --filter @paradoxlab/pmap bench`: best of 3 in one process, with `node:zlib` at its default level. Files are already in memory.

| Map | Tiles | Items | OTBM | `.pmap` | Convert | Write | Read |
|---|---|---|---|---|---|---|---|
| small-acceptance-otbm1-otb1-3 | 525,175 | 586,588 | 4.35 MB | 0.33 MB | 93 ms | 92 ms | 30 ms |
| xlarge-stress-otbm2-otb3-15 | 7,835,011 | 8,602,187 | 78.70 MB | 3.08 MB | 1,049 ms | 1,058 ms | 281 ms |
| xlarge-stress-alt-otbm2-otb3-23 | 9,475,130 | 12,011,394 | 103.87 MB | 7.74 MB | 1,632 ms | 1,638 ms | 378 ms |

- **Convert** reads the OTBM and lays the columns out in the order of the format; **write** checks and compresses them; **read** inflates, checks and fills the columns.
- A `.pmap` holds less than its OTBM (no attributes, containers, houses or waypoints), so the sizes are not a comparison of formats.
- How the sections are split and compressed was measured before choosing: see [ADR 0005](../../../docs/adr/0005-pmap-format.md).

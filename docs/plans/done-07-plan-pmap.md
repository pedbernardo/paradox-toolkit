# Execution Plan - `@paradoxlab/pmap`: our own map format

This plan follows the conventions described in [docs/plans/README.md](README.md).

## References

- [docs/plans/README.md](README.md)
- [CONTEXT.md](../../CONTEXT.md)
- [ADR 0005 - `.pmap` format](../adr/0005-pmap-format.md), with the measurements behind it
- Consumers: `../paradox-lab` (its server loads the 7.72 map from it, needs this now) and `../mapeditor` (exports it in its 0.3)
- `../mapeditor/packages/core/src/model/chunk.ts`: the chunk model this layout follows

## As built

- **Checks:** a CRC-32 covers the header and the table, and zlib's own checksum each section. In the tests, every cut and every altered byte is refused, except the padding bits at the end of a deflate stream, which change nothing.
- **Amount 0 is none.** An OTBM can store a count of 0; no fixture does.
- **A tile given twice is an error**, in the builder and so in the converter; no fixture has one.
- **Validated** on the 12 maps of the fixtures, tile by tile, item by item, against the OTBM.
- **Commit strategy:** phases 1 and 2 together, since a format is proven by reading it back; the others per phase.

## Not in this plan

Item attributes, container contents, houses, waypoints and spawns (reported by the converter, future sections); loading by region; writing OTBM from a `.pmap`; moving the editor's chunk model here.

---

## Phase 1 - Map model and builder

**Objective:** A map in columns, always in the one order of the format, whatever order its tiles come in.

**Status:** `completed`

### Deliverables

- `packages/pmap/src/types.ts` (`PmapMap`), `pmap-config.ts` (chunk size, `PmapTileFlag`, limits)
- `createPmapBuilder()` in `pmap-builder.ts`: tiles in any order, a tile given twice is an error

### Tests

- `pmap-builder.test.ts`: order, coordinate limits, repeated tile, and a property against a sort of the tiles as objects

---

## Phase 2 - Reader and writer

**Objective:** A `.pmap` reads back as the map that was written, and a bad file is always an error.

**Status:** `completed`

### Deliverables

- `writePmap(map, { deflate })` and `readPmap(bytes, { inflate, limits })`; `webCompression` for browsers

### Tests

- `pmap-format.test.ts`: roundtrip as a property, with several blocks; same bytes twice; an unknown section is skipped and named; every truncation and every flipped byte refused; ceilings checked before inflating

---

## Phase 3 - Converter

**Objective:** An OTBM becomes a `.pmap`, and whatever is left out is told.

**Status:** `completed`

### Deliverables

- `convertOtbm(bytes, options)` in `/convert`, returning the map and the omissions; CLI `pmap convert`

### Tests

- `pmap-convert.test.ts`: a synthetic OTBM with flags, amounts, a container, a teleport, a house, a waypoint
- A test that the root entry reaches no OTServer parser

---

## Phase 4 - Real maps, documents and release

**Objective:** Proven on real maps, measured, documented, ready to publish.

**Status:** `completed`

### Deliverables

- `tests/pmap-convert.local.ts`: every map of the fixtures against its OTBM, tile by tile
- `bench/pmap.bench.ts` and `results/perf.md`; `docs/BINARY-FORMATS.md`, `CONTEXT.md`, READMEs, an example, changeset

### Validation

- All gates and the local tests pass; publishing is left to the maintainer

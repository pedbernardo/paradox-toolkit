# Execution Plan - `.pmap` as the original of a map

This plan follows the conventions described in [docs/plans/README.md](README.md).

## References

- [docs/plans/README.md](README.md)
- [CONTEXT.md](../../CONTEXT.md)
- [ADR 0005 - `.pmap` format](../adr/0005-pmap-format.md)
- Consumer: `../paradox-lab`. `../mapeditor` will need the XML files of a map, hence their place in `otbm`.

## As built

- **Both ways, proved:** the 12 maps of the fixtures go to a `.pmap` file and back, and `compareOtbm` finds nothing but what was told, the counts included. Two documents of the largest maps do not fit in memory, so those are compared in parts that cover every tile.
- **Counts of 0:** plan 07 said no fixture has one; all have. With the item file, only those of stackables are told.
- **Speed against 0.5.0**, on the same machine and day: importing the large maps takes 21 to 26% less, writing and reading the same. Numbers in `packages/pmap/results/perf.md`.
- **Files beside an exported OTBM** are left out when the map has nothing for them, so an export never puts an empty file over another.

---

## Not in this plan

Waypoints, runtime state and free-form attributes (told as omissions); loading by region; changes in `paradox-lab`, which come after the release.

---

## Phase 1 - Format 2

**Objective:** A `.pmap` holds all that was decided, and reads back as it was written.

**Status:** `completed`

### Deliverables

- Contained items, in the one numbering: `PmapMap.contained`, `contentsOf`, `tileOf`, `builder.contained`
- A list per attribute: depots, texts, teleports, action ids, unique ids, charges, doors, mobilities, descriptions; `marksOf` for all that one item has
- Houses with their tiles, NPCs, description and main language of the map, translations; `textIn`, `nameIn`
- Strict reader: one version, no unknown section

### Tests

- Every list, the contained items, houses, NPCs and languages: roundtrip as a property, refusals when building, writing and reading
- Every cut and altered byte of a file with all sections is refused

---

## Phase 2 - Spawn and house files

**Objective:** `@paradoxlab/otbm` reads and writes the XML files that go with an OTBM.

**Status:** `completed`

### Deliverables

- `readSpawnXml`, `writeSpawnXml`, `readHouseXml`, `writeHouseXml`

### Tests

- Handwritten files, malformed ones, encodings, and the real files of the fixtures

---

## Phase 3 - Both ways

**Objective:** A map goes to `.pmap` and back to OTBM, and whatever does not is told.

**Status:** `completed`

### Deliverables

- `fromOtbm` and `toOtbm` in `/convert`
- CLI: `pmap import`, `pmap export`, `pmap texts export`, `pmap texts import`, `pmap spawns`

### Tests

- Synthetic maps for each omission of each direction
- `tests/pmap-convert.local.ts`: the 12 maps of the fixtures there and back, compared with `compareOtbm`

---

## Phase 4 - Measures and documents

**Objective:** As fast as before for what the format already held, documented, ready to publish.

**Status:** `completed`

### Deliverables

- `bench/pmap.bench.ts` with the export, and `results/perf.md`
- `docs/BINARY-FORMATS.md`, READMEs, `CLAUDE.md`, example, changeset

### Validation

- All gates and the local tests pass; the maintainer reviews, commits and publishes

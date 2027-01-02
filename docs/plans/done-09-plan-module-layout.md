# Execution Plan - Layout of the modules

This plan follows the conventions described in [docs/plans/README.md](README.md).

## References

- [docs/plans/README.md](README.md)
- [CONTEXT.md](../../CONTEXT.md)
- [CLAUDE.md](../../CLAUDE.md), which now has the two rules this plan follows

Files had grown in number without a name that told their role, and some code was written twice. Nothing of the file formats changes, and no export is removed.

## As built

- **Same bytes:** ten fixture maps, and the two largest, give the same `.pmap`, OTBM, XML files and omissions as the published versions; the pack of a 7.72 client is the same too.
- **Same speed:** old and new code taking turns differ by no more than the old code differs from itself.
- **`withSpawns`** looks for the tiles of the spawns in one pass, instead of the command line keeping a set of every tile of the map.

---

## Not in this plan

Splitting a `types.ts` or the OTBM parser, a dependency for XML, and the [review of `/content` and `/sprites`](draft-plan-backpack-entries-review.md).

---

## Phase 1 - `utils`

**Objective:** What knows no format in particular is in `utils`, once.

**Status:** `completed`

### Deliverables

- `xml.ts`, from `otbm`, refusing an attribute given twice
- `checksum.ts` and `compression.ts`, which `pmap` and `backpack` each had
- `NODE_SPECIAL_BYTE`, which `otb` and `otbm` each had

### Tests

- `xml.test.ts`, `checksum.test.ts` (against zlib), `compression.test.ts`

---

## Phase 2 - `otbm`

**Objective:** The reader is called one, and the XML files of a map are in one module.

**Status:** `completed`

### Deliverables

- `otbm-reader.ts` (was `otbm-stream.ts`), `otbm-xml-files.ts` (spawns and houses)

---

## Phase 3 - `pmap`

**Objective:** 16 files instead of 20, in groups their names tell.

**Status:** `completed`

### Deliverables

- `pmap-places.ts`: towns, houses, spawns and NPCs, each told by a spec as the marks of items are
- `pmap-otbm-import.ts`, `pmap-otbm-export.ts`, `pmap-otbm-omissions.ts`
- `withSpawns` refuses a spawn where the map has no tile, as only the command line did

---

## Phase 4 - `backpack`, `spr` and the rules

**Objective:** No implementation file is mistaken for an entry, and the rules are written.

**Status:** `completed`

### Deliverables

- `backpack-loader.ts` (was `backpack-load.ts`), `spr/bench/spr.bench.ts`
- Naming and `utils` rules in `CLAUDE.md`

---

## Commits

Code, documentation and changesets apart, once reviewed.

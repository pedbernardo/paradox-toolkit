# Execution Plan - `@paradoxlab/backpack` III: creatures, effects and missiles

This plan follows the conventions described in [docs/plans/README.md](README.md).

## References

- [docs/plans/README.md](README.md)
- [CONTEXT.md](../../CONTEXT.md)
- [ADR 0004 - Asset Pack format](../adr/0004-asset-pack-format.md), which already foresees per-category files loaded on demand
- [done-05-plan-backpack-pack.md](done-05-plan-backpack-pack.md)
- Consumers: `../paradox-lab` (game client and server, needs this now) and `../mapeditor` (creatures in its 0.6)

## Why

The game client needs the real 7.72 assets, and an Asset Pack only carries items: `buildContent` fills `creatures`, `effects` and `missiles`, but `buildPack` drops them. The map editor will draw creatures too, later. Both renderers work with one frame table and one list of pages.

## Design decisions

- **Group** is the word for creatures, effects and missiles in a pack; the names are the ones of `dat` and `content.json`.
- **Files:** `creatures.json`, `effects.json` and `missiles.json`, each complete on its own (appearances and frame table). Their pages are listed apart, in `groupPages`, and shared by the three: a page with only effects and missiles would be 2035x62 pixels and still take a full layer of a texture array.
- **One frame table and one page list from the loader.** `loadPack` joins the tables of whatever parts were asked, so a frame number means the same for an item and a creature, and `pack.pages` lists just the pages those parts use. Without this, each consumer would write the same join.
- **Outfit mask apart.** Layer 1 of a creature says where the colors of its wearer go. `maskIds` runs parallel to `frameIds`, 0 for none. A mask has the very rectangle of its base, the union of both, so a renderer draws one quad and samples twice. Mask pixels stay raw. Only creatures split; two-layer effects (8.60 and 10.98) compose like items.
- **Groups are built by default and can be left out** (`groups: []`, `--groups none`). The 10.98 has 107 thousand creature sprites, a cost the editor should not pay before it draws them.
- **Schema 1.1.0.** Item output stays byte-identical, except for the new flag. A 1.0.0 pack still loads; asking it for a group fails with a clear message.
- **`ItemFlag.HasHeight`** from the OTB, with the DAT as fallback. The two disagree on 30 items of 7.72 (bookcases, beds, cots, hammocks): the DAT raises the drawing, the OTB says they do not count for climbing.
- **The pattern rule of an item moves to `@paradoxlab/appearance`.** The editor and the game client each had a copy, and the client's forgot the hangables.
- **A server reads `items.json` and `render.json`.** The stack order lives in the appearances, so items alone are not enough. Nothing changes here for that.
- **Frame groups:** the pack carries the last group of a creature (walking), as `layout` and `spriteIds` of `dat` do. Only from 10.57 on; idle groups are left for when a consumer needs them.

## As built

- **Names:** the option and the CLI flag are `groups`; the manifest lists `groups` and `groupPages`.
- **Mask and base** are consecutive frames, and a base without pixels of its own still takes a frame under its mask. A creature with a third layer is refused, since dropping it would lose pixels in silence; no measured client has one.
- **`pack.pages`** is the list to load images from. For the default parts it equals `manifest.pages`, so the editor keeps working as it is.
- **Validated** on 772, 860, 870, 960 and 1098: every pixel of the groups against the SPR; and, on 772, 860 and 1098, item pages and `render.json` byte-identical to 0.1.1, with `items.json` differing only by the new bit.
- **Commit strategy:** per phase, with documents and changesets apart.

## Not in this plan

Smaller pages (lossless WebP saves 26% but decodes 1.6x slower and needs an encoder), bounding the `spr` cache, and rules for direction, walk phase and missile pattern, which the game client owns first.

---

## Phase 1 - Item patterns

**Objective:** One function decides which cell of its grid an item shows.

**Status:** `completed`

### Deliverables

- `itemPatterns(layout, item, place)` in `packages/appearance/src/appearance.ts`, with the order of the client: count on a 4x2 grid, then hook, then fluid, then map position

### Tests

- `packages/appearance/src/appearance.test.ts`: each branch, the precedence between them, and a stackable without a count grid

### Validation

- `itemPatterns` follows `Item::calculatePatterns` of the three OTClients branch by branch

**Commit strategy:** per phase.

---

## Phase 2 - Height flag

**Objective:** An item says whether it counts for climbing.

**Status:** `completed`

### Deliverables

- `ItemFlag.HasHeight` in `backpack-flags.ts`, filled in `backpack-content.ts`; `content.json` goes to schema 2.1.0

### Tests

- `backpack-content.test.ts`: the OTB wins over the DAT, and the DAT is used without an OTB

---

## Phase 3 - Groups in the build

**Objective:** `buildPack` returns the three groups, with outfit masks apart.

**Status:** `completed`

### Deliverables

- `composeAppearances(..., { masks: true })` with `maskIds` and the shared rectangle
- `packAtlas` takes the rectangle of an image from its caller
- `buildPack` option `groups`; `AssetPackFiles.groups` and `groupPages`; `manifest.groups` and `manifest.groupPages`
- `writePack` writes `<group>.json` and `group-page-N.png`; `backpack build --groups`

### Tests

- `backpack-compose.test.ts`: a masked 2x2 creature with several directions and frames, a mask pixel outside its base, an empty mask, an empty base
- `backpack-pack.test.ts`: `manifest.pages` lists item pages only; items are the same with and without groups

### Validation

- `items.json` (apart from the new bit), `render.json` and `page-N.png` of 772, 860 and 1098 are byte-identical to those of 0.1.1

---

## Phase 4 - Groups in the loader

**Objective:** `loadPack` hands out creatures, effects and missiles by client id, over one frame table and one page list.

**Status:** `completed`

### Deliverables

- Parts `creatures`, `effects` and `missiles`; `AssetPack.creatures`, `.effects`, `.missiles` and `.pages`; `mask(index)` on a creature

### Tests

- `backpack-load.test.ts`: default reads, joined frames against each group alone, pages of only the asked parts, a 1.0.0 pack, a missing group

---

## Phase 5 - Real clients, documents and release

**Objective:** The groups are proven on real clients, measured, documented and ready to publish.

**Status:** `completed`

### Deliverables

- `tests/backpack-pack.local.ts`: every base and mask pixel of the pages against the SPR, on 772, 860 and 1098
- `results/perf.md`: build and load with groups; `docs/SCHEMAS.md`, `CONTEXT.md`, README files, an example, changesets

### Validation

- `pnpm check`, `typecheck`, `knip`, `circular`, `test:run` and the local tests pass; publishing is left to the maintainer

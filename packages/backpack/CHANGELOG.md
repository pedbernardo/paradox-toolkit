# @paradoxlab/backpack

## 0.2.1

### Patch Changes

- 8834516: Take the CRC-32, the compression for browsers and the node bytes from `@paradoxlab/utils`, instead of a copy of each.
- Updated dependencies [8834516]
- Updated dependencies [8834516]
  - @paradoxlab/otb@0.3.1
  - @paradoxlab/utils@0.4.0
  - @paradoxlab/dat@0.2.2
  - @paradoxlab/spr@0.2.2

## 0.2.0

### Minor Changes

- 1f5cd1f: Asset Packs carry creatures, effects and missiles (schema 1.1.0):

  - `buildPack` and `backpack build` write `creatures.json`, `effects.json` and `missiles.json`, on pages of their own (`group-page-N.png`, listed in `manifest.groupPages`). `groups: []` or `--groups none` builds the items only. The item files are the same as before, except for the new `HasHeight` bit.
  - The outfit mask (the second layer of a creature) stays apart: `mask(index)` next to `frame(index)`, over the same rectangle.
  - `loadPack` takes the parts `creatures`, `effects` and `missiles`, read by client id (`pack.creatures.get(128)`). The frames of every loaded part come in one table, `pack.frames`, and `pack.pages` lists the images they need. Read the pages from there: `manifest.pages` covers the item frames only.
  - A 1.0.0 pack still loads; asking it for a group fails with a clear message.

- 3ea9715: `ItemFlag.HasHeight` says whether an item counts for climbing, from the OTB with the DAT as fallback. `content.json` goes to schema 2.1.0; the `flags` column of `items.json` gains the same bit.

## 0.1.1

### Patch Changes

- 56d3530: `/load` exports `ItemFlag`, `FloorChange`, `StackOrder` and `AppearanceFlag`, so a browser that only loads packs can read item and appearance flags without importing `/content` (which carries the content builder) or the package root (which imports Node modules). The constants moved to a module with no imports; the root and `/content` still export the same objects.

## 0.1.0

### Minor Changes

- 9fb9866: First release.

  - Asset Packs: `buildPack` and `backpack build` write `pack.json`, `items.json` (one row per sid), `render.json` (appearances with their layers composed into trimmed, shared frames) and atlas pages, grounds and borders first. `@paradoxlab/backpack/load` reads a pack into typed arrays in browsers, workers and Node (`loadPack`, `urlReader`; `fsReader` from the root entry in Node), with views by sid (`pack.items.get(sid)`) and `checkCompatibility` against a map's OTB version.
  - Item content by sid (`buildContent`, `backpack content`), with `viewContent` to read it by sid.
  - Lossless sprite atlases in pages that fit a GPU texture (`buildSpriteSheet`, `backpack sprites`, `viewFrames`) and per-sprite extraction (`extractSprites`, `backpack extract`).
  - A PNG encoder without native dependencies (`encodePng`) over an injected deflate (`deflateNode`, `deflateWeb`).

### Patch Changes

- Updated dependencies [d695c52]
- Updated dependencies [d695c52]
  - @paradoxlab/dat@0.2.1
  - @paradoxlab/otb@0.3.0
  - @paradoxlab/spr@0.2.1

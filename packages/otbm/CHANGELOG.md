# @paradoxlab/otbm

## 0.5.0

### Minor Changes

- 8834516: `readSpawnXml` and `readHouseXml` refuse an attribute given twice, where the last one used to be taken without a word.

### Patch Changes

- Updated dependencies [8834516]
  - @paradoxlab/utils@0.4.0

## 0.4.0

### Minor Changes

- 6cab053: A `.pmap` is the original of a map, and goes back to an OTBM.
  
  `@paradoxlab/pmap`, **breaking**: the format changed, and maps made before have to be imported again.
  
  - New in a map: items inside other items (`contained`), `houses` with their tiles, `npcs`, `actionIds`, `uniqueIds`, `charges`, `doors`, `descriptions`, its own `description`, and `mobilities`: whether players can take one item away, whatever its sid says.
  - Languages: a map has a main `language`, and its texts, descriptions and names of towns and houses may have `translations`. `textIn` and `nameIn` pick one; `translationFileOf` and `withTranslations` take them out to be translated and back.
  - `/convert` has `fromOtbm`, in place of `convertOtbm`, and `toOtbm`. They read and write the spawn and house files too, and tell what they leave out.
  - The command line has `import`, in place of `convert`, `export`, and `texts export` and `texts import`.
  - `readPmap` returns the map itself, and refuses a section it does not know instead of skipping it.
  - In a builder, a text is `{ text: { text, author } }` instead of `{ text, author }`, and `build` needs the `language`.
  - `marksOf`, `contentsOf` and `tileOf` look up what an item has, what is in it, and where it is.
  
  `@paradoxlab/otbm`:
  
  - `readSpawnXml`, `writeSpawnXml`, `readHouseXml` and `writeHouseXml`, for the files editors keep beside a map.

## 0.3.0

### Minor Changes

- 5da20ea: Lossless OTBM: the reader reports a map as events in file order and the writer consumes the same events, so reading and writing back gives the same bytes, malformed maps included.

  - `Otbm(options)` returns `read`, `source`, `load`, `write`, `writeStream` and `validate`. `read` takes one visitor or several, fed in a single pass. `write` and `writeStream` take an event source (a parsed file, a document, a composer, a conversion); `writeStream` hands out chunks with backpressure.
  - `load` returns an `OtbmDocument` that keeps the Shape (inline vs node items, attribute order, unknown attributes and nodes, root type, trailing bytes) and is itself an event source.
  - `collectSourceLayout` and `composeOtbm` write a consumer's own model (an `OtbmTileSource`) in the original layout, or in canonical areas with `layout: 'canonical'`.
  - `upgradeOtbm` converts v1 → v2 → v3 in streaming; downgrades are refused.
  - `compareOtbm` lists semantic differences between two maps.
  - Strings use a text codec (`text` option, windows-1252 by default).
  - Diagnostics for unexpected structure (unknown or misplaced nodes, extra properties, tile flags out of order, trailing bytes, strings that look like UTF-8), reported once per kind; ceilings in `DEFAULT_OTBM_LIMITS`.

  Breaking: the 0.2 API is removed (`OtbmFile`, `OtbmWriteInput`, the optional-field `OtbmItem`, `OtbLookup`, the `cid` field, `decodeTileFlags`; the `OTBM_TILE_FLAG` bits stay). The map speaks sid only; OTBM v1 needs `hasInlineCount` (`inlineCountOf` from `@paradoxlab/otb`).

### Patch Changes

- d695c52: Strings are read and written as windows-1252 in both directions (they were read as ISO-8859-1 and written as the low byte of each UTF-16 unit), and the writer uses the shared output buffer.
- Updated dependencies [d695c52]
  - @paradoxlab/utils@0.3.0

## 0.2.0

### Minor Changes

- First unstable release

### Patch Changes

- Updated dependencies
  - @paradoxlab/utils@0.2.0

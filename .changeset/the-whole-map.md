---
"@paradoxlab/pmap": minor
"@paradoxlab/otbm": minor
---

A `.pmap` is the original of a map, and goes back to an OTBM.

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

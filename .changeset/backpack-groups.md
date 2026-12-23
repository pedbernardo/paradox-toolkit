---
'@paradoxlab/backpack': minor
---

Asset Packs carry creatures, effects and missiles (schema 1.1.0):

- `buildPack` and `backpack build` write `creatures.json`, `effects.json` and `missiles.json`, on pages of their own (`group-page-N.png`, listed in `manifest.groupPages`). `groups: []` or `--groups none` builds the items only. The item files are the same as before, except for the new `HasHeight` bit.
- The outfit mask (the second layer of a creature) stays apart: `mask(index)` next to `frame(index)`, over the same rectangle.
- `loadPack` takes the parts `creatures`, `effects` and `missiles`, read by client id (`pack.creatures.get(128)`). The frames of every loaded part come in one table, `pack.frames`, and `pack.pages` lists the images they need. Read the pages from there: `manifest.pages` covers the item frames only.
- A 1.0.0 pack still loads; asking it for a group fails with a clear message.

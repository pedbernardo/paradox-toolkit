---
"@paradoxlab/pmap": minor
---

Texts: what the map has written on its items.

- `PmapMap` has `texts`, each the index of the item, the text and who wrote it. `createPmapBuilder().item(sid, amount, { text, author })` writes one.
- They are a new section, `TEXT`: a map without any is the same file as before, and version 0.3 reads one that has them, naming the section it skipped.
- The converter keeps the text and the author of the items of an OTBM, which it used to leave out.

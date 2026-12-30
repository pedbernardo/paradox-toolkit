---
"@paradoxlab/pmap": minor
---

Teleports: where the items of a map take whoever steps on them.

- `PmapMap` has `teleports`, each the index of the item and the position it takes to. `createPmapBuilder().item(sid, amount, { teleport })` writes one.
- They are a new section, `TELE`: a map without any is the same file as before, and version 0.4 reads one that has them, naming the section it skipped.
- The converter keeps the destination of the teleports of an OTBM, which it used to leave out.

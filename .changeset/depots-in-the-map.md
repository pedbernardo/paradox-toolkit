---
"@paradoxlab/pmap": minor
---

Depots: which town each one is of.

- `PmapMap` has `depots`, each the index of the item that opens it and the id of its town. `createPmapBuilder().item(sid, amount, { depot })` marks one.
- They are a new section, `DEPO`: a map without any is the same file as before, and version 0.2 reads one that has them, naming the section it skipped.
- The converter keeps the `depotId` of an OTBM, which it used to leave out.

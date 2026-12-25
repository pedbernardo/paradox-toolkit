---
"@paradoxlab/pmap": minor
---

Spawns: the tiles where monsters are born.

- `PmapMap` has `spawns`, each a monster by its id, a tile and, when it is not the usual one, its own time to come back. `createPmapBuilder().spawn()` and `withSpawns()` place them.
- They are a new section, `SPWN`: a map without any is the same file as before, and version 0.1 reads one that has them, naming the section it skipped.
- `pmap spawns --map in.pmap --points spawns.json --out out.pmap` puts the ones of a JSON file in a map.

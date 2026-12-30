# @paradoxlab/pmap

## 0.5.0

### Minor Changes

- 0da1c91: Teleports: where the items of a map take whoever steps on them.
  
  - `PmapMap` has `teleports`, each the index of the item and the position it takes to. `createPmapBuilder().item(sid, amount, { teleport })` writes one.
  - They are a new section, `TELE`: a map without any is the same file as before, and version 0.4 reads one that has them, naming the section it skipped.
  - The converter keeps the destination of the teleports of an OTBM, which it used to leave out.

## 0.4.0

### Minor Changes

- d38e5e9: Texts: what the map has written on its items.
  
  - `PmapMap` has `texts`, each the index of the item, the text and who wrote it. `createPmapBuilder().item(sid, amount, { text, author })` writes one.
  - They are a new section, `TEXT`: a map without any is the same file as before, and version 0.3 reads one that has them, naming the section it skipped.
  - The converter keeps the text and the author of the items of an OTBM, which it used to leave out.

## 0.3.0

### Minor Changes

- aef9824: Depots: which town each one is of.
  
  - `PmapMap` has `depots`, each the index of the item that opens it and the id of its town. `createPmapBuilder().item(sid, amount, { depot })` marks one.
  - They are a new section, `DEPO`: a map without any is the same file as before, and version 0.2 reads one that has them, naming the section it skipped.
  - The converter keeps the `depotId` of an OTBM, which it used to leave out.

## 0.2.0

### Minor Changes

- 852e04c: Spawns: the tiles where monsters are born.
  
  - `PmapMap` has `spawns`, each a monster by its id, a tile and, when it is not the usual one, its own time to come back. `createPmapBuilder().spawn()` and `withSpawns()` place them.
  - They are a new section, `SPWN`: a map without any is the same file as before, and version 0.1 reads one that has them, naming the section it skipped.
  - `pmap spawns --map in.pmap --points spawns.json --out out.pmap` puts the ones of a JSON file in a map.

## 0.1.0

### Minor Changes

- 498b618: First release: the `.pmap` map format.
  
  - `readPmap` and `writePmap` read and write a map as typed columns (tiles, flags, items by sid, amounts, towns), with compression as a parameter; `inflateWeb` and `deflateWeb` for browsers. Damaged, truncated or oversized files are refused, and unknown sections are skipped and named.
  - `createPmapBuilder` takes tiles in any order and lays them out in the order of the format.
  - `/convert` and `pmap convert` turn an OTBM into a `.pmap`, telling by kind and count what is left out.

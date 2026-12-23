---
'@paradoxlab/pmap': minor
---

First release: the `.pmap` map format.

- `readPmap` and `writePmap` read and write a map as typed columns (tiles, flags, items by sid, amounts, towns), with compression as a parameter; `inflateWeb` and `deflateWeb` for browsers. Damaged, truncated or oversized files are refused, and unknown sections are skipped and named.
- `createPmapBuilder` takes tiles in any order and lays them out in the order of the format.
- `/convert` and `pmap convert` turn an OTBM into a `.pmap`, telling by kind and count what is left out.

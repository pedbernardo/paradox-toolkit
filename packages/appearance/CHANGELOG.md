# @paradoxlab/appearance

## 0.2.0

### Minor Changes

- e4eb4dd: `itemPatterns(layout, item, place)` decides which cell of its grid an item shows, choosing between count, hook, fluid color and map position in the order of the client, so renderers do not each keep a copy of that order.

## 0.1.0

### Minor Changes

- cc1b8d5: First release: the visual rules of thing types (`spriteIndex`, `partOffset`, position, stackable, fluid and hangable patterns, elevation and the legacy animation phase), promoted from the Paradox Map editor. No dependencies.

import type { CreatureNames, PmapOmission } from './types.js'

export type Omissions = {
  add(kind: string, times?: number): void
  /** By kind, in alphabetical order. */
  list(): PmapOmission[]
}

/** Counts by kind what one format does not hold of the other, so nothing is lost in silence. */
export function createOmissions(): Omissions {
  const counts = new Map<string, number>()
  return {
    add(kind, times = 1) {
      if (times > 0) counts.set(kind, (counts.get(kind) ?? 0) + times)
    },
    list: () =>
      [...counts]
        .map(([kind, count]) => ({ kind, count }))
        .sort((a, b) => (a.kind < b.kind ? -1 : 1))
  }
}

/** The id of a creature by its name in OTServer files, which tell no upper from lower case. */
export function creatureIds(names: CreatureNames): (name: string) => string {
  const ids = new Map<string, string>()
  for (const [id, name] of Object.entries(names)) {
    const known = ids.get(name.toLowerCase())
    if (known !== undefined) throw new RangeError(`"${name}" is the name of ${known} and ${id}`)
    ids.set(name.toLowerCase(), id)
  }
  return (name) => ids.get(name.toLowerCase()) ?? name
}

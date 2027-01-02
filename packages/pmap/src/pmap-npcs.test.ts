import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES } from '../tests/support/maps.js'
import { read, write } from '../tests/support/read-write.js'
import { createPmapBuilder } from './pmap-builder.js'
import type { PmapMap, PmapNpc } from './types.js'

const ALICE: PmapNpc = { npc: 'alice', x: 10, y: 20, z: 7 }

function mapWith(...npcs: readonly PmapNpc[]): PmapMap {
  const builder = createPmapBuilder()
  for (const npc of npcs) builder.npc(npc)
  return builder.build(PROPERTIES)
}

const u16 = fc.integer({ min: 0, max: 0xffff })
const npcsArbitrary = fc.uniqueArray(
  fc.record(
    {
      npc: fc.string({ unit: 'grapheme', minLength: 1, maxLength: 8 }),
      x: u16,
      y: u16,
      z: fc.integer({ min: 0, max: 15 }),
      direction: fc.constantFrom(
        'north' as const,
        'east' as const,
        'south' as const,
        'west' as const
      )
    },
    { requiredKeys: ['npc', 'x', 'y', 'z'] }
  ),
  { selector: ({ x, y, z }) => `${x},${y},${z}`, maxLength: 20 }
)

describe('NPCs of a .pmap', () => {
  it('come back as they were written, whatever order they were given in', async () => {
    await fc.assert(
      fc.asyncProperty(npcsArbitrary, async (npcs) => {
        const map = mapWith(...npcs)
        const bytes = await write(map)
        expect(await read(bytes)).toEqual(map)
        expect(await write(mapWith(...[...npcs].reverse()))).toEqual(bytes)
      })
    )
  })

  it.each<[string, PmapNpc]>([
    ['given twice', { ...ALICE, npc: 'bob' }],
    ['has no id', { ...ALICE, x: 1, npc: '' }],
    ['y of an NPC', { ...ALICE, y: -1 }],
    ['No direction is "up"', { ...ALICE, x: 1, direction: 'up' as 'north' }]
  ])('refuse one that: %s', async (problem, npc) => {
    expect(() => mapWith(ALICE, npc)).toThrow(problem)
    await expect(write({ ...mapWith(), npcs: [ALICE, npc] })).rejects.toThrow(RangeError)
  })

  it('refuse a file with a direction there is not', async () => {
    const out = createBinaryWriter({ text: utf8 })
    out.u32(1)
    out.str('alice')
    for (const _ of ['x', 'y']) out.u16(1)
    out.u8(7)
    out.u8(5)
    const file = withSection(await write(mapWith()), 'NPCS', out.finish())
    await expect(read(file)).rejects.toThrow('no direction has the number 5')
  })
})

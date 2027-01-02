import { utf8, windows1252 } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { readHouseXml, writeHouseXml } from './otbm-house-file.js'
import { readSpawnXml, writeSpawnXml } from './otbm-spawn-file.js'
import type { OtbmHouse, OtbmSpawnArea } from './types.js'

const bytes = (source: string) => utf8.encode(source)
const i16 = fc.integer({ min: 0, max: 0xffff })
const name = fc.string({ unit: 'grapheme', maxLength: 12 })
const option = <T>(value: fc.Arbitrary<T>) => fc.option(value, { nil: null })
const extra = fc.constantFrom<Record<string, string>>({}, { clientid: '7', beds: '"2" & more' })

describe('spawn files', () => {
  it('put each creature at its place, from the center of its spawn', () => {
    const file = bytes(`<?xml version="1.0"?>
      <!-- two <spawn> of a town -->
      <spawns>
        <spawn centerx="100" centery="200" centerz="7" radius="3">
          <monster name="Orc &amp; Sons" x="-1" y="2" z="6" spawntime="60" />
          <npc name='Alice "A."' x="0" y="0" direction="2" lookaddons="1"/>
        </spawn>
        <spawn centerx="5" centery="5" centerz="8"></spawn>
      </spawns>`)
    expect(readSpawnXml(file)).toEqual([
      {
        x: 100,
        y: 200,
        z: 7,
        radius: 3,
        creatures: [
          {
            kind: 'monster',
            name: 'Orc & Sons',
            x: 99,
            y: 202,
            seconds: 60,
            direction: null,
            extra: {}
          },
          {
            kind: 'npc',
            name: 'Alice "A."',
            x: 100,
            y: 200,
            seconds: null,
            direction: 2,
            extra: { lookaddons: '1' }
          }
        ]
      },
      { x: 5, y: 5, z: 8, radius: -1, creatures: [] }
    ])
  })

  it('come back as they were written', () => {
    const creature = fc.record({
      kind: fc.constantFrom('monster' as const, 'npc' as const),
      name,
      x: i16,
      y: i16,
      seconds: option(i16),
      direction: option(fc.integer({ min: 0, max: 3 })),
      extra
    })
    const area = fc.record({
      x: i16,
      y: i16,
      z: fc.integer({ min: 0, max: 15 }),
      radius: fc.integer({ min: -1, max: 30 }),
      creatures: fc.array(creature, { maxLength: 4 })
    })
    fc.assert(
      fc.property(fc.array(area, { maxLength: 5 }), (spawns: OtbmSpawnArea[]) => {
        expect(readSpawnXml(writeSpawnXml(spawns))).toEqual(spawns)
      })
    )
  })

  it.each([
    ['expected one <spawns>', '<houses/>'],
    ['expected one <spawns>', ''],
    ['expected one <spawns>', '<spawns/><spawns/>'],
    ['has a <monster>', '<spawns><monster name="a"/></spawns>'],
    ['no centery', '<spawns><spawn centerx="1"/></spawns>'],
    ['no whole number', '<spawns><spawn centerx="1.5" centery="1" centerz="1"/></spawns>'],
    ['no whole number', '<spawns><spawn centerx="" centery="1" centerz="1"/></spawns>'],
    ['has a <bat>', '<spawns><spawn centerx="1" centery="1" centerz="1"><bat/></spawn></spawns>'],
    [
      'has no name',
      '<spawns><spawn centerx="1" centery="1" centerz="1"><npc x="0" y="0"/></spawn></spawns>'
    ],
    ['is never closed', '<spawns>'],
    ['closes nothing', '<spawns></spawn>'],
    ['closes nothing', '<spawns/></spawns>'],
    ['list of attributes', '<spawns><spawn centerx=1/></spawns>'],
    ['line 2: expected an element', '<spawns>\n<spawn centerx="1'],
    ['expected an element', 'spawns']
  ])('refuse one where it %s', (problem, source) => {
    expect(() => readSpawnXml(bytes(source))).toThrow(problem)
  })
})

describe('house files', () => {
  it('say nothing of what is missing', () => {
    expect(readHouseXml(bytes('<houses><house houseid="3"/></houses>'))).toEqual([
      {
        id: 3,
        name: '',
        entry: { x: 0, y: 0, z: 0 },
        rent: 0,
        townId: 0,
        guildhall: false,
        extra: {}
      }
    ])
    expect(() => readHouseXml(bytes('<houses><house/></houses>'))).toThrow('no houseid')
    expect(() => readHouseXml(bytes('<houses><home/></houses>'))).toThrow('has a <home>')
  })

  it('come back as they were written, with the size counted', () => {
    const house = fc.record({
      id: i16,
      name,
      entry: fc.record({ x: i16, y: i16, z: fc.integer({ min: 0, max: 15 }) }),
      rent: i16,
      townId: i16,
      guildhall: fc.boolean(),
      extra
    })
    fc.assert(
      fc.property(fc.array(house, { maxLength: 5 }), (houses: OtbmHouse[]) => {
        const written = writeHouseXml(houses, (id) => id + 1)
        expect(readHouseXml(written)).toEqual(houses)
        for (const { id } of houses) expect(utf8.decode(written)).toContain(`size="${id + 1}"`)
      })
    )
  })

  it('are read in UTF-8 or, when they are not, in windows-1252', () => {
    const source = '<houses><house houseid="1" name="Praça &#233; &#xE9; &unknown;"/></houses>'
    for (const text of [utf8, windows1252])
      expect(readHouseXml(text.encode(source))[0]!.name).toBe('Praça é é &unknown;')
    const [house] = readHouseXml(windows1252.encode(source))
    const written = writeHouseXml([house!], () => 0, { text: windows1252 })
    expect(windows1252.decode(written)).toContain('encoding="windows-1252"')
    expect(readHouseXml(written, { text: windows1252 })).toEqual([house])
  })
})

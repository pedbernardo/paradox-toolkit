import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { withSection } from '../tests/support/files.js'
import { PROPERTIES } from '../tests/support/maps.js'
import { read, write } from '../tests/support/read-write.js'
import { createPmapBuilder } from './pmap-builder.js'
import { nameIn, textIn, translationFileOf, withTranslations } from './pmap-languages.js'
import type { PmapMap, PmapTranslations, PmapWords } from './types.js'

const DEPOT = { text: 'Depot', translations: { es: 'Almacén', pt: 'Depósito' } }

/** A sign, a book with the same words in a chest beside it, a town and a house without a name. */
function sample(sign: PmapWords = DEPOT, language = 'en'): PmapMap {
  const builder = createPmapBuilder()
  builder.tile(10, 20, 7, 0, 1)
  const chest = builder.item(1740, 0, { description: { text: 'Old.' } })
  builder.contained(chest, 1950, 0, { text: { text: sign.text } })
  builder.item(1429, 0, { text: sign })
  builder.town({ id: 1, name: 'Port', translations: { es: 'Puerto' }, x: 1, y: 1, z: 7 })
  builder.house({ id: 1, name: '', rent: 0, guildhall: false })
  return builder.build({ ...PROPERTIES, language })
}

const words = fc.string({ unit: 'grapheme', minLength: 1, maxLength: 9 })
const translations: fc.Arbitrary<PmapTranslations> = fc.dictionary(
  fc.constantFrom('es', 'pt-BR', 'zh-Hant', 'sr-Latn-RS', 'es-419'),
  words
)
const said = fc.record({ text: words, translations })

describe('languages of a .pmap', () => {
  it('come back for all a map says', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(said, said, said, said), { maxLength: 6 }),
        async (given) => {
          const builder = createPmapBuilder()
          const some = (of: PmapTranslations) =>
            Object.keys(of).length === 0 ? {} : { translations: of }
          const plain = (of: { text: string; translations: PmapTranslations }) => ({
            text: of.text,
            ...some(of.translations)
          })
          for (const [n, [text, description, town, house]] of given.entries()) {
            builder.tile(n, 0, 7)
            builder.item(100, 0, { text: plain(text), description: plain(description) })
            const names = { id: n + 1, name: town.text, ...some(town.translations) }
            builder.town({ ...names, x: 0, y: 0, z: 0 })
            builder.house({
              ...names,
              name: house.text,
              ...({ translations: undefined, ...some(house.translations) } as object),
              rent: 0,
              guildhall: false
            })
          }
          const map = builder.build(PROPERTIES)
          expect(await read(await write(map))).toEqual(map)
        }
      )
    )
  })

  it('give what there is in the one asked, or a less precise one, or the main one', () => {
    expect(textIn(DEPOT, 'es')).toBe('Almacén')
    expect(textIn(DEPOT, 'pt-BR')).toBe('Depósito')
    expect(textIn(DEPOT, 'pl')).toBe('Depot')
    expect(textIn(DEPOT, 'constructor')).toBe('Depot')
    expect(textIn({ text: 'Depot' }, 'es')).toBe('Depot')
    expect(nameIn(sample().towns[0]!, 'es-419')).toBe('Puerto')
    expect(nameIn({ name: 'Port' }, 'es')).toBe('Port')
  })

  it.each<[string, PmapWords, string?]>([
    ['"EN" is no language tag', DEPOT, 'EN'],
    ['"pt_BR" is no language tag', { text: 'a', translations: { pt_BR: 'b' } }],
    ['text in en, the main language', { text: 'a', translations: { en: 'b' } }],
    ['text in es without a letter', { text: 'a', translations: { es: '' } }],
    ['text in es takes', { text: 'a', translations: { es: 'a'.repeat(0x1_0000) } }]
  ])('are refused: %s', async (problem, sign, language) => {
    expect(() => sample(sign, language)).toThrow(problem)
    const map = sample()
    const texts = map.texts.map((text) => ({ ...text, ...sign }))
    const changed = { ...map, texts, language: language ?? 'en' }
    await expect(write(changed)).rejects.toThrow(problem)
  })

  it('are refused for what the main one does not say', () => {
    const builder = createPmapBuilder()
    const translated = { translations: { es: 'Casa' } }
    builder.house({ id: 1, name: '', ...translated, rent: 0, guildhall: false })
    expect(() => builder.build(PROPERTIES)).toThrow('not in the main language')
  })

  const language = (tag: string, ...indexes: number[]): Uint8Array => {
    const out = createBinaryWriter({ text: utf8 })
    out.str(tag)
    out.u32(indexes.length)
    for (const index of indexes) {
      out.u32(index)
      out.str('a')
    }
    for (const _ of ['descriptions', 'towns', 'houses']) out.u32(0)
    return out.finish()
  }

  it.each([
    ['a text in fr is of nothing', language('fr', 2)],
    ['translation 0 in fr is out of order', language('fr', 1, 0)],
    ['language es is out of order or given twice', language('es', 0)],
    ['"x" is no language tag', language('x', 0)]
  ])('are refused in a file: %s', async (problem, bytes) => {
    const plain = await write(sample({ text: 'Depot', translations: { es: 'a' } }))
    await expect(read(withSection(plain, 'LANG', bytes))).rejects.toThrow(problem)
  })
})

describe('the translations of a map in a file', () => {
  const AT = { x: 10, y: 20, z: 7 }

  it('have each thing it says once, by where it is', () => {
    expect(translationFileOf(sample(), 'es')).toEqual({
      language: 'es',
      entries: [
        { of: 'text', at: AT, original: 'Depot', translation: 'Almacén' },
        { of: 'description', at: AT, original: 'Old.', translation: '' },
        { of: 'town', id: 1, original: 'Port', translation: 'Puerto' }
      ]
    })
    expect(() => translationFileOf(sample(), 'en')).toThrow('en is the main language')
  })

  it('go in the map, and out of it when empty', () => {
    const map = sample()
    const { entries } = translationFileOf(map, 'es')
    const changed = entries.map((entry) => ({
      ...entry,
      translation: entry.of === 'text' ? 'Depósito' : ''
    }))
    const { map: translated, refused } = withTranslations(map, { language: 'es', entries: changed })
    expect(refused).toEqual([])
    expect(translated.texts.map((text) => textIn(text, 'es'))).toEqual(['Depósito', 'Depósito'])
    expect(translated.texts.map((text) => textIn(text, 'pt')).sort()).toEqual(['Depot', 'Depósito'])
    expect(translated.towns[0]).not.toHaveProperty('translations')
    expect(map.towns[0]!.translations).toEqual({ es: 'Puerto' })
  })

  it('are refused where the map says something else by now, and told', () => {
    const { entries } = translationFileOf(sample(), 'es')
    const map = sample({ text: 'Bank' })
    const { map: translated, refused } = withTranslations(map, { language: 'es', entries })
    expect(refused).toEqual([entries[0]])
    expect(translated).toEqual(map)
  })
})

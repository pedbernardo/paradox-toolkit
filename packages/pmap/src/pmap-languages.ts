import type { BinaryReader } from '@paradoxlab/utils'
import { ParseError, createBinaryWriter, utf8 } from '@paradoxlab/utils'
import { checkString } from './pmap-check.js'
import { tileOf } from './pmap-contained.js'
import type {
  PmapHouse,
  PmapMap,
  PmapTown,
  PmapTranslationEntry,
  PmapTranslationFile,
  PmapTranslations,
  PmapWords,
  TranslateResult
} from './types.js'

/** Language, script and region, each in the case it is always written: `pt-BR`, `zh-Hant`. */
const LANGUAGE_TAG = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/

type Translatable = { readonly translations?: PmapTranslations }
type Said = {
  readonly texts: PmapMap['texts']
  readonly descriptions: PmapMap['descriptions']
  readonly towns: PmapMap['towns']
  readonly houses: PmapMap['houses']
}
type SaidList = keyof Said

/** What a map says, in the order a language has it in its section. */
const SAID: readonly SaidList[] = ['texts', 'descriptions', 'towns', 'houses']
const ENTRY_OF = {
  texts: 'text',
  descriptions: 'description',
  towns: 'town',
  houses: 'house'
} as const

const originalOf = (said: PmapWords | PmapTown | PmapHouse): string =>
  'text' in said ? said.text : said.name

export function checkLanguage(language: string): void {
  if (!LANGUAGE_TAG.test(language))
    throw new RangeError(`"${language}" is no language tag such as en or pt-BR`)
}

/** Refuses translations to the main language, of nothing, or that say nothing. */
export function checkLanguages(map: Said & Pick<PmapMap, 'language'>): void {
  checkLanguage(map.language)
  for (const list of SAID) {
    for (const said of map[list]) {
      for (const [language, translation] of Object.entries(said.translations ?? {})) {
        checkLanguage(language)
        const what = `${ENTRY_OF[list]} in ${language}`
        if (language === map.language) throw new RangeError(`A ${what}, the main language`)
        if (originalOf(said) === '') throw new RangeError(`A ${what} and not in the main language`)
        if (translation === '') throw new RangeError(`A ${what} without a letter`)
        checkString(translation, what)
      }
    }
  }
}

/** One section for each language besides the main one, by tag. */
export function encodeLanguages(map: Said): Uint8Array[] {
  const languages = new Set<string>()
  for (const list of SAID)
    for (const { translations } of map[list])
      for (const language of Object.keys(translations ?? {})) languages.add(language)
  return [...languages].sort().map((language) => {
    const out = createBinaryWriter({ text: utf8 })
    out.str(language)
    for (const list of SAID) {
      const translated = map[list].flatMap(({ translations }, index) => {
        const translation = translations?.[language]
        return translation === undefined ? [] : [{ index, translation }]
      })
      out.u32(translated.length)
      for (const { index, translation } of translated) {
        out.u32(index)
        out.str(translation)
      }
    }
    return out.finish()
  })
}

export type ReadLanguage = {
  readonly language: string
  /** Each translation by the index of what it is of. */
  readonly of: Readonly<Record<SaidList, ReadonlyMap<number, string>>>
}

export function readLanguage(reader: BinaryReader): ReadLanguage {
  const language = reader.str(reader.u16())
  const readList = (): Map<number, string> => {
    const translations = new Map<number, string>()
    let last = -1
    for (let left = reader.u32(); left > 0; left--) {
      const index = reader.u32()
      if (index <= last)
        throw new ParseError(`Invalid .pmap: translation ${index} in ${language} is out of order`)
      translations.set(index, reader.str(reader.u16()))
      last = index
    }
    return translations
  }
  const of = { texts: readList(), descriptions: readList(), towns: readList(), houses: readList() }
  return { language, of }
}

/** What a map says with the translations of its languages. */
export function withLanguages(said: Said, languages: readonly ReadLanguage[]): Said {
  const translated = { ...said } as Record<SaidList, readonly Translatable[]>
  let lastLanguage = ''
  for (const { language, of } of languages) {
    if (language <= lastLanguage)
      throw new ParseError(`Invalid .pmap: language ${language} is out of order or given twice`)
    lastLanguage = language
    for (const list of SAID) {
      const entries = [...translated[list]]
      for (const [index, translation] of of[list]) {
        const entry = entries[index]
        if (entry === undefined)
          throw new ParseError(`Invalid .pmap: a ${ENTRY_OF[list]} in ${language} is of nothing`)
        entries[index] = {
          ...entry,
          translations: { ...entry.translations, [language]: translation }
        }
      }
      translated[list] = entries
    }
  }
  return translated as Said
}

/** The language itself, or the same one said less precisely: `pt-BR`, then `pt`. */
function translationIn(
  translations: PmapTranslations | undefined,
  language: string
): string | undefined {
  if (translations === undefined) return undefined
  const has = (tag: string): boolean => Object.hasOwn(translations, tag)
  let tag = language
  while (!has(tag) && tag.includes('-')) tag = tag.slice(0, tag.lastIndexOf('-'))
  return has(tag) ? translations[tag] : undefined
}

/** What a text or a description says in a language, or in the main one when it has no other. */
export const textIn = ({ text, translations }: PmapWords, language: string): string =>
  translationIn(translations, language) ?? text

/** The name of a town or house in a language, or in the main one when it has no other. */
export const nameIn = (
  { name, translations }: Pick<PmapTown, 'name' | 'translations'>,
  language: string
): string => translationIn(translations, language) ?? name

const keyOf = ({ of, at, id, original }: Omit<PmapTranslationEntry, 'translation'>): string =>
  [of, at?.x, at?.y, at?.z, id, original].join('|')

function entryOf(
  map: PmapMap,
  list: SaidList,
  said: Said[SaidList][number]
): Omit<PmapTranslationEntry, 'translation'> {
  const of = ENTRY_OF[list]
  const original = originalOf(said)
  if (!('item' in said)) return { of, id: said.id, original }
  const tile = tileOf(map, said.item)
  const { x, y, z } = map.tiles
  return { of, at: { x: x[tile]!, y: y[tile]!, z: z[tile]! }, original }
}

/** Everything a map says, each with what it says in a language, or empty. */
export function translationFileOf(map: PmapMap, language: string): PmapTranslationFile {
  checkTranslated(map, language)
  const entries = new Map<string, PmapTranslationEntry>()
  for (const list of SAID) {
    for (const said of map[list]) {
      const entry = entryOf(map, list, said)
      if (entry.original === '') continue
      const key = keyOf(entry)
      const isNew = (entries.get(key)?.translation ?? '') === ''
      if (isNew) entries.set(key, { ...entry, translation: said.translations?.[language] ?? '' })
    }
  }
  return { language, entries: [...entries.values()] }
}

/**
 * The same map with the translations of a file. What the file leaves empty loses the one it had, and
 * what it does not mention keeps it.
 */
export function withTranslations(
  map: PmapMap,
  { language, entries }: PmapTranslationFile
): TranslateResult {
  checkTranslated(map, language)
  const wanted = new Map(entries.map((entry) => [keyOf(entry), entry]))
  const found = new Set<string>()
  const translate = <T extends Said[SaidList][number]>(list: SaidList, said: T): T => {
    const key = keyOf(entryOf(map, list, said))
    const entry = wanted.get(key)
    if (entry === undefined) return said
    found.add(key)
    const { translations = {}, ...rest } = said
    const { [language]: _replaced, ...others } = translations
    const next = entry.translation === '' ? others : { ...others, [language]: entry.translation }
    return (Object.keys(next).length === 0 ? rest : { ...rest, translations: next }) as T
  }
  const translated = {
    ...map,
    texts: map.texts.map((text) => translate('texts', text)),
    descriptions: map.descriptions.map((text) => translate('descriptions', text)),
    towns: map.towns.map((town) => translate('towns', town)),
    houses: map.houses.map((house) => translate('houses', house))
  }
  checkLanguages(translated)
  const refused = entries.filter((entry) => entry.translation !== '' && !found.has(keyOf(entry)))
  return { map: translated, refused }
}

function checkTranslated({ language: main }: PmapMap, language: string): void {
  checkLanguage(language)
  if (language === main) throw new RangeError(`${language} is the main language of the map`)
}

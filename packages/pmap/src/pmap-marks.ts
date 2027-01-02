import type { BinaryReader, BinaryWriter } from '@paradoxlab/utils'
import { ParseError, createBinaryWriter, utf8 } from '@paradoxlab/utils'
import { checkInteger, checkPosition, checkRead, checkString, lowerBound } from './pmap-check.js'
import { Section, U16_MAX, U32_MAX } from './pmap-config.js'
import type {
  PmapItemMarks,
  PmapItemValue,
  PmapMap,
  PmapMarkLists,
  PmapMobility,
  PmapWords
} from './types.js'

export type MarkList = keyof PmapMarkLists
type Entry<L extends MarkList> = PmapMarkLists[L][number]
type Value<L extends MarkList> = Omit<Entry<L>, 'item'>

/** One list of what items have: its section, and how each entry is checked, written and read. */
type MarkSpec<L extends MarkList = MarkList> = {
  readonly list: L
  readonly tag: string
  readonly what: string
  check(value: Value<L>): void
  write(out: BinaryWriter, value: Value<L>): void
  read(reader: BinaryReader): Value<L>
  fromMarks(marks: PmapItemMarks): Value<L> | undefined
  toMarks(value: Value<L>): PmapItemMarks
}

type NumberMark = 'actionId' | 'uniqueId' | 'charges' | 'door'
type NumberList = {
  [L in MarkList]: PmapItemValue extends Entry<L> ? L : never
}[MarkList]

function numbers<L extends NumberList>(
  list: L,
  tag: string,
  mark: NumberMark,
  { what, min, max }: { what: string; min: number; max: 0xff | 0xffff }
): MarkSpec<L> {
  const isByte = max === 0xff
  return {
    list,
    tag,
    what,
    check: ({ value }) => checkInteger(value, max, what, min),
    write: (out, { value }) => (isByte ? out.u8(value) : out.u16(value)),
    read: (reader) => ({ value: isByte ? reader.u8() : reader.u16() }) as Value<L>,
    fromMarks: ({ [mark]: value }) => (value === undefined ? undefined : ({ value } as Value<L>)),
    toMarks: ({ value }) => ({ [mark]: value })
  }
}

const MOBILITIES: readonly PmapMobility[] = ['fixed', 'movable', 'takeable']

function checkWords({ text }: PmapWords, what: string): void {
  if (text === '') throw new RangeError(`A ${what} without a letter`)
  checkString(text, what)
}

/** Translations are kept apart, a section per language, so none of these writes them. */
export const MARKS: readonly MarkSpec[] = [
  {
    list: 'depots',
    tag: Section.Depots,
    what: 'depot',
    check: ({ town }) => checkInteger(town, U32_MAX, 'town of a depot'),
    write: (out, { town }) => out.u32(town),
    read: (reader) => ({ town: reader.u32() }),
    fromMarks: ({ depot: town }) => (town === undefined ? undefined : { town }),
    toMarks: ({ town: depot }) => ({ depot })
  } satisfies MarkSpec<'depots'>,
  {
    list: 'texts',
    tag: Section.Texts,
    what: 'text',
    check(text) {
      checkWords(text, 'text')
      checkString(text.author, 'author of a text')
    },
    write(out, { text, author }) {
      out.str(text)
      out.str(author)
    },
    read: (reader) => ({ text: reader.str(reader.u16()), author: reader.str(reader.u16()) }),
    fromMarks: ({ text }) =>
      text === undefined ? undefined : { ...text, author: text.author ?? '' },
    toMarks: (text) => ({ text })
  } satisfies MarkSpec<'texts'>,
  {
    list: 'descriptions',
    tag: Section.Descriptions,
    what: 'description',
    check: (description) => checkWords(description, 'description'),
    write: (out, { text }) => out.str(text),
    read: (reader) => ({ text: reader.str(reader.u16()) }),
    fromMarks: ({ description }) => description,
    toMarks: (description) => ({ description })
  } satisfies MarkSpec<'descriptions'>,
  {
    list: 'teleports',
    tag: Section.Teleports,
    what: 'teleport',
    check: ({ to }) => checkPosition(to, 'a destination'),
    write(out, { to }) {
      out.u16(to.x)
      out.u16(to.y)
      out.u8(to.z)
    },
    read: (reader) => ({ to: { x: reader.u16(), y: reader.u16(), z: reader.u8() } }),
    fromMarks({ teleport }) {
      if (teleport === undefined) return undefined
      const { x, y, z } = teleport
      return { to: { x, y, z } }
    },
    toMarks: ({ to: teleport }) => ({ teleport })
  } satisfies MarkSpec<'teleports'>,
  numbers('actionIds', Section.ActionIds, 'actionId', { what: 'action id', min: 1, max: U16_MAX }),
  numbers('uniqueIds', Section.UniqueIds, 'uniqueId', { what: 'unique id', min: 1, max: U16_MAX }),
  numbers('charges', Section.Charges, 'charges', { what: 'charges', min: 0, max: U16_MAX }),
  numbers('doors', Section.Doors, 'door', { what: 'door', min: 1, max: 0xff }),
  {
    list: 'mobilities',
    tag: Section.Mobilities,
    what: 'mobility',
    check({ mobility }) {
      if (!MOBILITIES.includes(mobility)) throw new RangeError(`No mobility is "${mobility}"`)
    },
    write: (out, { mobility }) => out.u8(MOBILITIES.indexOf(mobility)),
    read(reader) {
      const number = reader.u8()
      const mobility = MOBILITIES[number]
      if (mobility === undefined)
        throw new ParseError(`Invalid .pmap: no mobility has the number ${number}`)
      return { mobility }
    },
    fromMarks: ({ mobility }) => (mobility === undefined ? undefined : { mobility }),
    toMarks: ({ mobility }) => ({ mobility })
  } satisfies MarkSpec<'mobilities'>
]

/** Lists as they are filled, before the map that will have them. */
export type OpenMarkLists = { [L in MarkList]: Entry<L>[] }

export const emptyMarkLists = (): OpenMarkLists => ({
  depots: [],
  texts: [],
  descriptions: [],
  teleports: [],
  actionIds: [],
  uniqueIds: [],
  charges: [],
  doors: [],
  mobilities: []
})

/** Adds to the lists what an item has, each thing checked; true when it has any. */
export function addMarks(lists: OpenMarkLists, item: number, marks: PmapItemMarks): boolean {
  let hasAny = false
  for (const spec of MARKS) {
    const value = spec.fromMarks(marks)
    if (value === undefined) continue
    spec.check(value)
    ;(lists[spec.list] as object[]).push({ ...value, item })
    hasAny = true
  }
  return hasAny
}

/** Refuses entries of no item of the map, or not in the order of the items. */
export function checkMarks(
  map: PmapMarkLists,
  { list, what, check }: MarkSpec,
  items: number
): void {
  let last = -1
  for (const entry of map[list]) {
    check(entry)
    const { item } = entry
    if (!Number.isInteger(item) || item <= last || item >= items)
      throw new RangeError(`The ${what} of item ${item} is out of order or of no item of the map`)
    last = item
  }
}

export function encodeMarks(map: PmapMarkLists, { list, write }: MarkSpec): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.u32(map[list].length)
  for (const entry of map[list]) {
    out.u32(entry.item)
    write(out, entry)
  }
  return out.finish()
}

/** Fills one of the lists from its section. */
export function readMarks(
  reader: BinaryReader,
  spec: MarkSpec,
  lists: OpenMarkLists,
  items: number
): void {
  const count = reader.u32()
  const entries = lists[spec.list] as object[]
  for (let n = 0; n < count; n++) {
    const item = reader.u32()
    entries.push({ item, ...spec.read(reader) })
  }
  checkRead(() => checkMarks(lists, spec, items))
}

/** All that one item of a map has, by its item number, in the form a builder takes it. */
export function marksOf(map: PmapMap, item: number): PmapItemMarks {
  const found: PmapItemMarks[] = []
  for (const { list, toMarks } of MARKS) {
    const entries = map[list]
    const entry = entries[lowerBound((at) => entries[at]!.item, item, 0, entries.length)]
    if (entry?.item !== item) continue
    const { item: _item, ...value } = entry
    found.push(toMarks(value))
  }
  return Object.assign({}, ...found) as PmapItemMarks
}

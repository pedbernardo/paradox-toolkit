import type { BinaryReader } from '@paradoxlab/utils'
import { ParseError, createBinaryWriter, utf8 } from '@paradoxlab/utils'
import type { PmapText } from './types.js'

export const TEXT_BYTES_MAX = 0xffff

/** Refuses what has no letter, or does not fit in the length the format gives it. */
export function checkWords(text: string, author: string): void {
  if (text === '') throw new RangeError('A text without a letter')
  for (const [what, words] of [
    ['text', text],
    ['author of a text', author]
  ] as const) {
    const { length } = utf8.encode(words)
    if (length > TEXT_BYTES_MAX)
      throw new RangeError(`The ${what} takes ${length} bytes, over the ${TEXT_BYTES_MAX} allowed`)
  }
}

/** Refuses a text on no item of the map, or not in the order of the items. */
export function checkTexts(texts: readonly PmapText[], itemCount: number): void {
  let last = -1
  for (const { item, text, author } of texts) {
    checkWords(text, author)
    if (!Number.isInteger(item) || item <= last || item >= itemCount)
      throw new RangeError(`Text of item ${item} is out of order or of no item of the map`)
    last = item
  }
}

export function encodeTexts(texts: readonly PmapText[]): Uint8Array {
  const out = createBinaryWriter({ text: utf8 })
  out.u32(texts.length)
  for (const { item, text, author } of texts) {
    out.u32(item)
    out.str(text)
    out.str(author)
  }
  return out.finish()
}

export function readTexts(reader: BinaryReader, itemCount: number): PmapText[] {
  const count = reader.u32()
  const texts: PmapText[] = []
  for (let n = 0; n < count; n++)
    texts.push({
      item: reader.u32(),
      text: reader.str(reader.u16()),
      author: reader.str(reader.u16())
    })
  try {
    checkTexts(texts, itemCount)
  } catch (error) {
    throw new ParseError(`Invalid .pmap: ${error instanceof Error ? error.message : String(error)}`)
  }
  return texts
}

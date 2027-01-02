import { ParseError } from './errors.js'
import { utf8, windows1252 } from './text-codec.js'
import type { TextCodec, XmlAttributes, XmlElement } from './types.js'

const NAME = String.raw`[A-Za-z_:][\w:.-]*`
const SKIPPED = /\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/y
const TAG = new RegExp(String.raw`<(/?)(${NAME})((?:[^>"']|"[^"]*"|'[^']*')*?)(/?)>`, 'y')
const ATTRIBUTE = new RegExp(String.raw`\s*(${NAME})\s*=\s*(?:"([^"]*)"|'([^']*)')\s*`, 'y')
const TEXT = /[^<]+/y
const ENTITY = /&(?:#(\d+)|#x([\da-fA-F]+)|(\w+));/g
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
}

/** Tools write XML without saying the encoding, and not always in UTF-8. */
function decode(bytes: Uint8Array, text: TextCodec | undefined): string {
  if (text !== undefined) return text.decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return windows1252.decode(bytes)
  }
}

const unescaped = (value: string): string =>
  value.replace(ENTITY, (entity, decimal?: string, hex?: string, name?: string) => {
    if (name !== undefined) return ENTITIES[name] ?? entity
    const code = decimal === undefined ? Number.parseInt(hex!, 16) : Number(decimal)
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity
  })

/**
 * Reads the elements and attributes of an XML file, ignoring the text between them; CDATA is
 * refused. Returns the root, which must have the name given.
 */
export function readXml(bytes: Uint8Array, root: string, text?: TextCodec): XmlElement {
  const source = decode(bytes, text).replace(/^\uFEFF/, '')
  const top: XmlElement = { name: '', attributes: new Map(), children: [] }
  const open = [top]
  let at = 0

  const take = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at
    const match = pattern.exec(source)
    if (match !== null) at = pattern.lastIndex
    return match
  }
  const fail = (problem: string): never => {
    throw new ParseError(
      `Invalid XML at line ${source.slice(0, at).split('\n').length}: ${problem}`
    )
  }

  while (at < source.length) {
    if (take(SKIPPED) !== null) continue
    const tag = take(TAG)
    if (tag === null) {
      if (open.length === 1 || take(TEXT) === null) fail('expected an element')
      continue
    }
    const [, closing, name, inside, selfClosing] = tag
    if (closing === '/') {
      if (open.length === 1 || open.pop()!.name !== name) fail(`</${name}> closes nothing`)
      continue
    }
    const element = { name: name!, attributes: readAttributes(inside!, fail), children: [] }
    open.at(-1)!.children.push(element)
    if (selfClosing !== '/') open.push(element)
  }
  if (open.length > 1) fail(`<${open.at(-1)!.name}> is never closed`)
  const [found, another] = top.children
  if (found?.name !== root || another !== undefined) fail(`expected one <${root}>`)
  return found!
}

function readAttributes(source: string, fail: (problem: string) => never): Map<string, string> {
  const attributes = new Map<string, string>()
  const end = source.trimEnd().length
  let at = 0
  while (at < end) {
    ATTRIBUTE.lastIndex = at
    const match = ATTRIBUTE.exec(source)
    if (match === null) return fail(`"${source.trim()}" is no list of attributes`)
    const name = match[1]!
    if (attributes.has(name)) return fail(`${name} is given twice`)
    attributes.set(name, unescaped(match[2] ?? match[3]!))
    at = ATTRIBUTE.lastIndex
  }
  return attributes
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;'
}

const escaped = (value: string): string =>
  value
    .replace(/[&<>"]/g, (letter) => ESCAPES[letter]!)
    .replace(/[\n\r\t]/g, (letter) => `&#${letter.charCodeAt(0)};`)

/** One element on a line of its own; `children` are lines already written. */
export function xmlElement(
  name: string,
  attributes: XmlAttributes,
  children?: readonly string[]
): string {
  const written = Object.entries(attributes).map(
    ([attribute, value]) => ` ${attribute}="${escaped(String(value))}"`
  )
  const start = `<${name}${written.join('')}`
  if (children === undefined) return `${start}/>`
  const lines = children.flatMap((child) => child.split('\n')).map((line) => `\t${line}`)
  return [`${start}>`, ...lines, `</${name}>`].join('\n')
}

export const writeXml = (root: string, text: TextCodec = utf8): Uint8Array =>
  text.encode(`<?xml version="1.0" encoding="${text.name}"?>\n${root}\n`)

/** The integer an attribute has, `undefined` without the attribute. */
export function xmlInteger(
  { name, attributes }: XmlElement,
  attribute: string
): number | undefined {
  const value = attributes.get(attribute)
  if (value === undefined) return undefined
  const number = Number(value)
  if (value.trim() === '' || !Number.isInteger(number))
    throw new ParseError(`<${name}> has ${attribute}="${value}", which is no whole number`)
  return number
}

/** The integer an attribute has; throws `ParseError` without the attribute. */
export function requiredXmlInteger(element: XmlElement, attribute: string): number {
  const number = xmlInteger(element, attribute)
  if (number === undefined) throw new ParseError(`<${element.name}> has no ${attribute}`)
  return number
}

/** The attributes besides the ones named. */
export function otherXmlAttributes(
  { attributes }: XmlElement,
  known: ReadonlySet<string>
): Record<string, string> {
  return Object.fromEntries([...attributes].filter(([attribute]) => !known.has(attribute)))
}

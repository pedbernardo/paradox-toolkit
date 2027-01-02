import { describe, expect, it } from 'vitest'
import { ParseError } from './errors.js'
import { utf8, windows1252 } from './text-codec.js'
import type { XmlElement } from './types.js'
import {
  otherXmlAttributes,
  readXml,
  requiredXmlInteger,
  writeXml,
  xmlElement,
  xmlInteger
} from './xml.js'

const read = (source: string): XmlElement => readXml(utf8.encode(source), 'a')

describe('readXml', () => {
  it('gives the elements and attributes in their order, and no text', () => {
    const root = read(`<?xml version="1.0"?><!DOCTYPE a>
      <!-- <b/> --><a z="1" y='"2"'>text<b/><c><b x = "3" /></c></a>`)
    expect([...root.attributes]).toEqual([
      ['z', '1'],
      ['y', '"2"']
    ])
    expect(root.children.map(({ name, children }) => [name, children.length])).toEqual([
      ['b', 0],
      ['c', 1]
    ])
  })

  it('reads entities, and leaves the ones it does not know', () => {
    const source = '<a x="&lt;&#233;&#xE9;&amp;lt; &unknown; &#x110000; Tom & Co"/>'
    expect(read(source).attributes.get('x')).toBe('<éé&lt; &unknown; &#x110000; Tom & Co')
  })

  it('takes UTF-8, with or without its mark, and windows-1252 when it is not that', () => {
    const source = '<a x="é"/>'
    for (const bytes of [
      utf8.encode(source),
      utf8.encode(`\uFEFF${source}`),
      windows1252.encode(source)
    ])
      expect(readXml(bytes, 'a').attributes.get('x')).toBe('é')
    expect(readXml(utf8.encode(source), 'a', windows1252).attributes.get('x')).toBe('Ã©')
  })

  it.each([
    ['x is given twice', '<a x="1" x="2"/>'],
    ['expected one <a>', '<b/>'],
    ['expected one <a>', '<a/><a/>'],
    ['</c> closes nothing', '<a><b></c></a>'],
    ['<a> is never closed', '<a>'],
    ['line 2: expected an element', '<a>\n<b x="1'],
    ['expected an element', '<a><![CDATA[b]]></a>'],
    ['is no list of attributes', '<a x=1/>']
  ])('refuses a file: %s', (problem, source) => {
    expect(() => read(source)).toThrow(ParseError)
    expect(() => read(source)).toThrow(problem)
  })
})

describe('attributes', () => {
  const element = read('<a one="1" half="0.5" none="" word="b"/>')

  it('are whole numbers where one is asked', () => {
    expect(xmlInteger(element, 'one')).toBe(1)
    expect(xmlInteger(element, 'two')).toBeUndefined()
    expect(requiredXmlInteger(element, 'one')).toBe(1)
    expect(() => requiredXmlInteger(element, 'two')).toThrow('<a> has no two')
    for (const attribute of ['half', 'none', 'word'])
      expect(() => xmlInteger(element, attribute)).toThrow('no whole number')
  })

  it('are all but the ones named', () => {
    const known = new Set(['one', 'half', 'none'])
    expect(otherXmlAttributes(element, known)).toEqual({ word: 'b' })
  })
})

describe('writeXml', () => {
  it('puts an element on each line, and reads back what it wrote', () => {
    const value = 'a "b" <c> & d\n\té'
    const inner = xmlElement('b', { x: value, n: 7 })
    for (const text of [utf8, windows1252]) {
      const bytes = writeXml(xmlElement('a', {}, [inner, xmlElement('c', {})]), text)
      const lines = text.decode(bytes).split('\n')
      expect(lines[0]).toBe(`<?xml version="1.0" encoding="${text.name}"?>`)
      expect(lines.slice(3)).toEqual(['\t<c/>', '</a>', ''])
      const [back] = readXml(bytes, 'a', text).children
      expect(Object.fromEntries(back!.attributes)).toEqual({ x: value, n: '7' })
    }
  })
})

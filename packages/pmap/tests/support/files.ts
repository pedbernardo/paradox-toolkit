import { deflateSync } from 'node:zlib'
import { createBinaryWriter, utf8 } from '@paradoxlab/utils'
import { crc32 } from '../../src/pmap-checksum.js'

/** The bytes of a file with one more section, whatever it holds. */
export function withSection(plain: Uint8Array, tag: string, section: Uint8Array): Uint8Array {
  const count = new DataView(plain.buffer, plain.byteOffset).getUint32(20, true)
  const tableEnd = 24 + count * 12
  const stored = deflateSync(section)
  const table = createBinaryWriter()
  table.bytes(plain.subarray(0, 20))
  table.u32(count + 1)
  table.bytes(plain.subarray(24, tableEnd))
  table.bytes(utf8.encode(tag))
  table.u32(stored.length)
  table.u32(section.length)
  const head = table.finish()
  const out = createBinaryWriter()
  out.bytes(head)
  out.u32(crc32(head))
  out.bytes(plain.subarray(tableEnd + 4))
  out.bytes(stored)
  return out.finish()
}

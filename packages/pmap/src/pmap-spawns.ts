import type { BinaryReader } from '@paradoxlab/utils'
import { ParseError, createBinaryWriter, utf8 } from '@paradoxlab/utils'
import { checkInteger, checkPosition, checkRead, checkString, placeOf } from './pmap-check.js'
import { U16_MAX, U32_MAX } from './pmap-config.js'
import type { PmapMap, PmapSpawn } from './types.js'

/** The same map with these spawns in place of its own. */
export function withSpawns(map: PmapMap, spawns: readonly PmapSpawn[]): PmapMap {
  return { ...map, spawns: orderedSpawns(spawns) }
}

/** Spawns in the order of the format; throws `RangeError` for one off the map or two on a tile. */
export function orderedSpawns(spawns: readonly PmapSpawn[]): PmapSpawn[] {
  const ordered = [...spawns].sort((one, other) => placeOf(one) - placeOf(other))
  checkSpawns(ordered)
  return ordered
}

/** Refuses what would be written as other spawns. */
export function checkSpawns(spawns: readonly PmapSpawn[]): void {
  let last = -1
  for (const spawn of spawns) {
    const { monster, x, y, z, respawnSeconds } = spawn
    checkPosition(spawn, 'a spawn')
    checkString(monster, 'id of a monster')
    if (monster === '') throw new RangeError(`Spawn ${x},${y},${z} has no monster`)
    if (respawnSeconds !== undefined) checkRespawn(respawnSeconds)
    const place = placeOf(spawn)
    if (place <= last) throw new RangeError(`Spawn ${x},${y},${z} is out of order or given twice`)
    last = place
  }
}

function checkRespawn({ from, to }: { readonly from: number; readonly to: number }): void {
  checkInteger(from, U32_MAX, 'respawnSeconds.from')
  checkInteger(to, U32_MAX, 'respawnSeconds.to')
  if (from < 1 || from > to)
    throw new RangeError(`respawnSeconds from ${from} to ${to} is no range`)
}

/** The names of the monsters once each, then the spawns, then those with a time of their own. */
export function encodeSpawns(spawns: readonly PmapSpawn[]): Uint8Array {
  const kinds = [...new Set(spawns.map(({ monster }) => monster))].sort()
  checkInteger(kinds.length, U16_MAX, 'kinds of monster')
  const numberOf = new Map(kinds.map((kind, number) => [kind, number]))
  const out = createBinaryWriter({ text: utf8 })
  out.u16(kinds.length)
  for (const kind of kinds) out.str(kind)
  out.u32(spawns.length)
  for (const { monster, x, y, z } of spawns) {
    out.u16(numberOf.get(monster)!)
    out.u16(x)
    out.u16(y)
    out.u8(z)
  }
  const timed = spawns.flatMap(({ respawnSeconds }, at) =>
    respawnSeconds === undefined ? [] : [{ at, ...respawnSeconds }]
  )
  out.u32(timed.length)
  for (const { at, from, to } of timed) {
    out.u32(at)
    out.u32(from)
    out.u32(to)
  }
  return out.finish()
}

export function readSpawns(reader: BinaryReader): PmapSpawn[] {
  const kinds = Array.from({ length: reader.u16() }, () => reader.str(reader.u16()))
  const count = reader.u32()
  const spawns: PmapSpawn[] = []
  for (let n = 0; n < count; n++) {
    const monster = kinds[reader.u16()]
    if (monster === undefined) throw new ParseError('Invalid .pmap: a spawn of no known monster')
    spawns.push({ monster, x: reader.u16(), y: reader.u16(), z: reader.u8() })
  }
  const timed = reader.u32()
  let last = -1
  for (let n = 0; n < timed; n++) {
    const at = reader.u32()
    const spawn = spawns[at]
    if (spawn === undefined || at <= last)
      throw new ParseError(`Invalid .pmap: time ${at} is out of order or of no spawn`)
    spawns[at] = { ...spawn, respawnSeconds: { from: reader.u32(), to: reader.u32() } }
    last = at
  }
  checkRead(() => checkSpawns(spawns))
  return spawns
}

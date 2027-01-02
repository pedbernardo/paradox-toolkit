import { describe, expect, it } from 'vitest'
import { readFixture } from '@paradoxlab/fixtures'
import { readHouseXml, writeHouseXml } from '../src/otbm-house-file.js'
import { readSpawnXml, writeSpawnXml } from '../src/otbm-spawn-file.js'
import { presentMaps } from './support/otbm-fixtures.js'

describe('the files beside every fixture come back as they were', () => {
  for (const { id, house, spawn } of presentMaps()) {
    it.skipIf(spawn === undefined)(`${id}: spawns`, () => {
      const spawns = readSpawnXml(readFixture(spawn!))
      expect(readSpawnXml(writeSpawnXml(spawns))).toEqual(spawns)
    })
    it.skipIf(house === undefined)(`${id}: houses`, () => {
      const houses = readHouseXml(readFixture(house!))
      expect(readHouseXml(writeHouseXml(houses, () => 0))).toEqual(houses)
    })
  }
})

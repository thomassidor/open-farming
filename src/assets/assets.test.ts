import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS, MACHINES, SPECIES, type BuildingType, type CropId, type JobKind, type MachineType, type Species } from '../sim/data';
import { newGame } from '../sim/state';
import type { Job } from '../sim/state';
import { allPatternIds, directedPattern, patternDir, PATTERN_DIRS } from './crops';
import { DIRS, PATTERN_PX, rowFrame } from './tiles';
import { animalAsset, asset, assetMetresPerPx, buildingAsset, cropAsset, jobAsset, machineAsset, mapAssetIds } from '.';

describe('asset registry', () => {
  it('has a picture for every machine, animal, building and crop', () => {
    for (const t of Object.keys(MACHINES) as MachineType[]) expect(asset(machineAsset(t)), t).toBeDefined();
    for (const s of Object.keys(SPECIES) as Species[]) expect(asset(animalAsset(s)), s).toBeDefined();
    for (const b of Object.keys(BUILDINGS) as BuildingType[]) expect(asset(buildingAsset(b)), b).toBeDefined();
    for (const c of Object.keys(CROPS) as CropId[]) expect(asset(cropAsset(c)), c).toBeDefined();
  });

  it('registers every field texture and map sprite for the map', () => {
    const ids = new Set(mapAssetIds());
    for (const id of allPatternIds()) expect(ids.has(id), id).toBe(true);
    for (const id of ['mk-waiting', 'mk-yard', 'car-glow', 'car-0', 'cow', 'bld-farmhouse']) expect(ids.has(id), id).toBe(true);
  });

  it('gives every job a true-size machine sprite on the map', () => {
    const s = newGame('kirke-hyllinge', 1);
    const kinds: [JobKind, CropId | null][] = [['plow', null], ['sow', 'oats'], ['mow', 'grass'], ['spread', null], ['harvest', 'winterWheat'], ['harvest', 'potatoes'], ['harvest', 'sugarBeet'], ['harvest', 'maize'], ['spray', 'fieldBeans'], ['weed', 'sugarBeet']];
    for (const contractor of [false, true]) {
      for (const [kind, crop] of kinds) {
        const job = { kind, crop, contractor, machineIds: [] } as unknown as Job;
        const id = jobAsset(s.farms.p1, job);
        expect(mapAssetIds(), id).toContain(id);
        expect(assetMetresPerPx(id), id).toBeGreaterThan(0);
      }
    }
  });

  it('registers every field texture in every row direction', () => {
    const ids = new Set(mapAssetIds());
    for (const id of allPatternIds()) for (let d = 0; d < PATTERN_DIRS; d++) expect(ids.has(directedPattern(id, d)), `${id} dir ${d}`).toBe(true);
    // pasture has no rows, so it never turns
    expect(directedPattern('p-grass-3', 4)).toBe('p-grass-3');
  });
});

describe('crop row directions', () => {
  it('turns rows to the nearest direction, with y pointing down on screen', () => {
    expect(patternDir(0)).toBe(0);
    expect(patternDir(Math.PI)).toBe(0); // a row has no front or back
    expect(patternDir(Math.PI / 2)).toBe(4);
    expect(patternDir(Math.PI / 4)).toBe(6); // north-east runs up and right on screen
    expect(patternDir(-Math.PI / 4)).toBe(2);
  });

  it('spaces rows so they line up again one tile across or down', () => {
    for (let d = 0; d < DIRS.length; d++) {
      for (const target of [4, 6, 9]) {
        const f = rowFrame(d, target);
        // Shifting by a tile moves every row onto another row: a whole number of gaps.
        for (const [x, y] of [[PATTERN_PX, 0], [0, PATTERN_PX]]) {
          const k = (f.nx * x + f.ny * y) / f.gap;
          expect(Math.abs(k - Math.round(k)), `dir ${d} gap ${target}`).toBeLessThan(1e-9);
          expect(Math.abs(Math.round(k) % f.period), `dir ${d} row repeat`).toBe(0);
        }
        expect(f.gap).toBeGreaterThan(target * 0.6);
        expect(f.gap).toBeLessThan(target * 1.5);
      }
    }
  });
});

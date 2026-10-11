import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Feature, Polygon } from 'geojson';
import type { FieldInfo } from '../sim/state';
import type { FieldProps, RegionData } from './region';
import { rivalSeeds } from './rivals';

function region() {
  const data: RegionData = JSON.parse(readFileSync('public/data/regions/kirke-hyllinge.json', 'utf8'));
  const feature = new Map<string, Feature<Polygon, FieldProps>>(data.fields.features.map((f) => [f.properties.id, f]));
  const info = new Map<string, FieldInfo>(data.fields.features.map((f) => [f.properties.id, { ...f.properties, perimeterM: 1000 }]));
  return { info, feature };
}

describe('placing neighbours', () => {
  const r = region();
  const home = [...r.info.values()].find((f) => f.ha > 8)!.id;

  it('is the same for the same seed and differs between games', () => {
    const a = rivalSeeds(r, home, 4, 123);
    expect(rivalSeeds(r, home, 4, 123)).toEqual(a);
    const others = [1, 2, 3, 4, 5].map((seed) => rivalSeeds(r, home, 4, seed).map((x) => x.home.id).join());
    expect(new Set(others).size).toBeGreaterThan(1);
  });

  it('gives each neighbour its own home and nearby land, never yours', () => {
    const seeds = rivalSeeds(r, home, 4, 7);
    expect(seeds).toHaveLength(4);
    const homes = seeds.map((x) => x.home.id);
    expect(new Set(homes).size).toBe(4);
    expect(homes).not.toContain(home);
    for (const x of seeds) {
      expect(x.home.ha).toBeGreaterThanOrEqual(6);
      expect(x.prospects).toHaveLength(25);
      for (const p of x.prospects) {
        expect(homes).not.toContain(p.id);
        expect(p.id).not.toBe(home);
      }
    }
  });

  it('places nobody when there are no neighbours', () => {
    expect(rivalSeeds(r, home, 0, 1)).toEqual([]);
  });
});

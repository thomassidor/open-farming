import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { regionFromData } from './region';
import { insideRings } from './polygon';
import { defaultHiveCentre, hiveSpots } from './hives';

const region = regionFromData(JSON.parse(readFileSync('public/data/regions/kirke-hyllinge.json', 'utf8')));

describe('hiveSpots', () => {
  it('lays hives out round the spot, all inside the field, quickly', () => {
    const field = region.feature.get('f2')!;
    const t0 = performance.now();
    const spots = hiveSpots(field, [11.90384009181193, 55.718680443572794], 12);
    expect(performance.now() - t0).toBeLessThan(100);
    expect(spots).toHaveLength(12);
    for (const p of spots) expect(insideRings(p, field.geometry.coordinates)).toBe(true);
  });

  it('keeps every hive inside however close to the edge the spot is, on every field', () => {
    for (const id of ['f2', 'f5', 'f31', 'f387']) {
      const field = region.feature.get(id)!;
      const corner = field.geometry.coordinates[0][0] as [number, number];
      for (const centre of [corner, defaultHiveCentre(field, `p1-h${id}`)]) {
        const spots = hiveSpots(field, centre, 30);
        expect(spots.length).toBeGreaterThan(0);
        for (const p of spots) expect(insideRings(p, field.geometry.coordinates)).toBe(true);
      }
    }
  });

  it('puts unplaced hives at the same spot every time', () => {
    const field = region.feature.get('f5')!;
    expect(defaultHiveCentre(field, 'p1-h3')).toEqual(defaultHiveCentre(field, 'p1-h3'));
  });
});

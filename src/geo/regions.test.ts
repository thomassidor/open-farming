import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as turf from '@turf/turf';
import { REGIONS, insideCircle } from './regions';

describe('regions', () => {
  for (const def of Object.values(REGIONS)) {
    it(`${def.name} is baked, round, keeps whole fields and no owner identifiers`, () => {
      const data = JSON.parse(readFileSync(`public/data/regions/${def.id}.json`, 'utf8'));
      expect(data.id).toBe(def.id);
      expect(data.center).toEqual(def.center);
      expect(data.radiusM).toBe(def.radiusM);
      expect(data.fields.features.length).toBeGreaterThan(100);
      const [w, s, e, n] = data.bbox;
      for (const f of data.fields.features) {
        // Only what the game needs: never CVR or journal numbers.
        expect(Object.keys(f.properties).sort()).toEqual(['ha', 'id', 'realCrop', 'soil']);
        expect(f.id).toBe(Number(f.properties.id.slice(1)));
        // Every field is in the circle, though border fields may reach past it.
        expect(insideCircle(def.center, def.radiusM, turf.pointOnFeature(f).geometry.coordinates)).toBe(true);
        for (const [lon, lat] of f.geometry.coordinates[0]) {
          expect(lon >= w && lon <= e && lat >= s && lat <= n).toBe(true);
        }
      }
    });
  }
});

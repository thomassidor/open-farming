import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { REGIONS } from './regions';

describe('regions', () => {
  for (const def of Object.values(REGIONS)) {
    it(`${def.name} is baked, in its box, and keeps no owner identifiers`, () => {
      const data = JSON.parse(readFileSync(`public/data/regions/${def.id}.json`, 'utf8'));
      expect(data.id).toBe(def.id);
      expect(data.center).toEqual(def.center);
      expect(data.fields.features.length).toBeGreaterThan(100);
      for (const f of data.fields.features) {
        // Only what the game needs: never CVR or journal numbers.
        expect(Object.keys(f.properties).sort()).toEqual(['ha', 'id', 'realCrop', 'soil']);
        expect(f.id).toBe(Number(f.properties.id.slice(1)));
      }
      const [w, s, e, n] = def.bbox;
      expect(def.center[0]).toBeGreaterThan(w);
      expect(def.center[0]).toBeLessThan(e);
      expect(def.center[1]).toBeGreaterThan(s);
      expect(def.center[1]).toBeLessThan(n);
    });
  }
});

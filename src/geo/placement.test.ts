import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Feature, Polygon } from 'geojson';
import type { Building } from '../sim/state';
import { fieldPath, pathPoint } from './fieldLanes';
import { validatePlacement } from './placement';
import type { FieldProps, Region, RegionData } from './region';

function region(): Region {
  const data: RegionData = JSON.parse(readFileSync('public/data/regions/kirke-hyllinge.json', 'utf8'));
  const feature = new Map<string, Feature<Polygon, FieldProps>>(data.fields.features.map((f) => [f.properties.id, f]));
  return { ...data, sea: null, info: new Map(), feature };
}

describe('validatePlacement', () => {
  const r = region();
  const [lon, lat] = pathPoint(fieldPath(r.feature.get('f30')!.geometry), 0.5).pos;

  it('accepts a building inside an owned field and refuses unowned land', () => {
    expect(validatePlacement(r, ['f30'], [], 'barn', lon, lat, 0)).toEqual({ fieldId: 'f30' });
    expect(validatePlacement(r, ['f31'], [], 'barn', lon, lat, 0)).toEqual({ error: 'Build on a field you own.' });
  });

  it('keeps buildings apart', () => {
    const barn: Building = { id: 'b1', type: 'barn', fieldId: 'f30', lon, lat, rotation: 0 };
    expect(validatePlacement(r, ['f30'], [barn], 'barn', lon, lat, 0)).toEqual({ error: 'Too close to another building.' });
  });

  it('leaves the shared region data alone', () => {
    validatePlacement(r, ['f30'], [], 'barn', lon, lat, 0);
    expect(r.roads.features.some((f) => f.bbox)).toBe(false);
  });
});

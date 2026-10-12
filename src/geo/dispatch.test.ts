import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Feature, Polygon } from 'geojson';
import { Dispatch } from './dispatch';
import type { FieldProps, Region, RegionData } from './region';
import { newGame } from '../sim/state';

function region(): Region {
  const data: RegionData = JSON.parse(readFileSync('public/data/regions/kirke-hyllinge.json', 'utf8'));
  const feature = new Map<string, Feature<Polygon, FieldProps>>(data.fields.features.map((f) => [f.properties.id, f]));
  return { ...data, info: new Map(), feature };
}

describe('dispatch', () => {
  const d = new Dispatch(region());

  it('finds a few contractor yards spread over the region', () => {
    expect(d.yards.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < d.yards.length; i++)
      for (let j = i + 1; j < d.yards.length; j++) expect(d.net.dist(d.yards[i], d.yards[j])).toBeGreaterThan(1500);
  });

  it('routes contractors to every field in a sensible time', () => {
    const s = newGame('kirke-hyllinge', 1);
    const hours: number[] = [];
    for (const id of ['f10', 'f31', 'f62', 'f144', 'f200', 'f300', 'f400']) {
      const trip = d.plan(s.farms.p1, id, true)!;
      expect(trip).not.toBeNull();
      const r = d.route(trip.from, id)!;
      // the route is mostly road: it doesn't wander far beyond the straight-line distance
      expect(r.length).toBeLessThan(d.net.dist(trip.from, r.coords.at(-1)!) * 3 + 600);
      hours.push(trip.hours);
    }
    for (const h of hours) {
      expect(h).toBeGreaterThan(0.5);
      expect(h).toBeLessThan(3.5);
    }
  });

  it('has no depot before the farmhouse is built', () => {
    expect(d.plan(newGame("kirke-hyllinge", 1).farms.p1, "f31", false)).toBeNull();
  });
});

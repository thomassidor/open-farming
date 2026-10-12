import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Feature, Polygon } from 'geojson';
import { Dispatch } from './dispatch';
import type { FieldProps, Region, RegionData } from './region';
import { insideCircle, REGIONS } from './regions';
import { newGame } from '../sim/state';

function region(id = 'kirke-hyllinge'): Region {
  const data: RegionData = JSON.parse(readFileSync(`public/data/regions/${id}.json`, 'utf8'));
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
    for (const id of ['f0', 'f10', 'f31', 'f62', 'f144', 'f200', 'f300', 'f400']) {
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

  it('keeps every region’s yards on the round map', () => {
    // The baked buildings reach past the circle; a yard out there would send contractors through the dimmed land.
    for (const def of Object.values(REGIONS)) {
      const yards = new Dispatch(region(def.id)).yards;
      expect(yards.length).toBeGreaterThanOrEqual(2);
      for (const y of yards) expect(insideCircle(def.center, def.radiusM, y)).toBe(true);
    }
  });

  it('sends the yard nearest by road, not across the fjord', () => {
    // Jyllinge's fields across Roskilde Fjord took over 3.5 h from the yard nearest as the crow flies.
    const j = new Dispatch(region('jyllinge'));
    const s = newGame('jyllinge', 1);
    for (const id of ['f2', 'f33', 'f87', 'f111']) expect(j.plan(s.farms.p1, id, true)!.hours).toBeLessThan(3);
  });

  it('has no depot before the farmhouse is built', () => {
    expect(d.plan(newGame("kirke-hyllinge", 1).farms.p1, "f31", false)).toBeNull();
  });
});

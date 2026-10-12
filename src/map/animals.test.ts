import { describe, expect, it } from 'vitest';
import * as turf from '@turf/turf';
import type { Feature, Polygon } from 'geojson';
import type { Herd } from '../sim/state';
import { frameAt, toLonLat, type XY } from '../geo/local';
import { Herds } from './animals';

const fr = frameAt(9.92, 55.255);
const ring = (pts: XY[]) => {
  const r = pts.map((p) => toLonLat(fr, p));
  return [...r, r[0]];
};
/** A U-shaped pasture, 200 m across, with a pond in one arm. */
const U: Feature<Polygon> = {
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'Polygon',
    coordinates: [
      ring([[0, 0], [200, 0], [200, 160], [140, 160], [140, 50], [60, 50], [60, 160], [0, 160]]),
      ring([[10, 80], [40, 80], [40, 110], [10, 110]]),
    ],
  },
};
const fields = (id: string) => (id === 'f1' || id === 'f2' ? U : undefined);
/** Metres a point lies outside the pasture (0 inside). */
const outside = (p: number[]) =>
  turf.booleanPointInPolygon(p, U) ? 0 : Math.min(...U.geometry.coordinates.map((r) => turf.pointToLineDistance(p, turf.lineString(r), { units: 'meters' })));
const herd = (id: string, species: Herd['species'], count: number, field = 'f1'): Herd => ({ id, species, count, health: 1, location: { kind: 'field', id: field }, birthAcc: 0 });

describe('Herds', () => {
  it('keeps every animal inside the pasture, out of the pond, at full game speed', () => {
    const herds = new Herds(fields);
    const list = [herd('h1', 'cow', 40), herd('h2', 'sheep', 25)];
    for (let i = 0; i < 1500; i++) {
      const feats = herds.step(list, 0.4); // Very fast at 60 fps
      if (i % 50) continue;
      expect(feats).toHaveLength(65);
      // Walks are checked every 1.5 m, so a corner can be cut by a fraction of a metre.
      for (const f of feats) expect(outside(f.geometry.coordinates), `frame ${i}`).toBeLessThan(0.8);
    }
  });

  it('keeps cows together around their grazing spot', () => {
    const herds = new Herds(fields);
    const list = [herd('h1', 'cow', 30)];
    for (let i = 0; i < 600; i++) herds.step(list, 0.2);
    const { agents, herding } = herds.groups.get('h1@f1')!;
    const far = agents.filter((a) => turf.distance(a.pos, herding!.anchor, { units: 'meters' }) > 120);
    expect(far.length).toBeLessThan(agents.length / 4);
  });

  it('leaves beehives where they stand and caps sprites per herd', () => {
    const herds = new Herds(fields);
    const before = herds.step([herd('b', 'bees', 8), herd('c', 'cow', 500)], 0).map((f) => f.geometry.coordinates);
    expect(before).toHaveLength(8 + 60);
    const after = herds.step([herd('b', 'bees', 8), herd('c', 'cow', 500)], 5).map((f) => f.geometry.coordinates);
    expect(after.slice(0, 8)).toEqual(before.slice(0, 8));
  });

  it('places a moved herd afresh and forgets herds that are gone', () => {
    const herds = new Herds(fields);
    herds.step([herd('h1', 'cow', 10)], 0.1);
    herds.step([herd('h1', 'cow', 10, 'f2')], 0.1);
    expect([...herds.groups.keys()]).toEqual(['h1@f2']);
    expect(herds.step([], 0.1)).toEqual([]);
    expect(herds.groups.size).toBe(0);
  });
});

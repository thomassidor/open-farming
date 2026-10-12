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
const herd = (id: string, species: Herd['species'], count: number, field = 'f1'): Herd => ({ id, species, count, health: 1, location: { kind: 'field', id: field }, birthAcc: 0 });

describe('Herds', () => {
  it('keeps every animal inside the pasture, out of the pond, at full game speed', () => {
    const herds = new Herds(fields);
    const list = [herd('h1', 'cow', 40), herd('h2', 'sheep', 25)];
    for (let i = 0; i < 1500; i++) {
      const feats = herds.step(list, i % 7 ? 0.4 : 6); // Very fast at 60 fps, and the odd slow frame
      if (i % 50) continue;
      expect(feats).toHaveLength(65);
      for (const f of feats) expect(turf.booleanPointInPolygon(f.geometry.coordinates, U), `frame ${i}`).toBe(true);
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

  it('clamps a long frame, so animals never jump', () => {
    const herds = new Herds(fields);
    const list = [herd('h1', 'cow', 20), herd('h2', 'sheep', 20)];
    for (let i = 0; i < 50; i++) herds.step(list, 0.3);
    const before = herds.step(list, 0).map((f) => [...f.geometry.coordinates]);
    const after = herds.step(list, 600).map((f) => f.geometry.coordinates);
    const moved = Math.max(...after.map((p, i) => turf.distance(before[i], p, { units: 'meters' })));
    expect(moved).toBeLessThan(3); // stragglers hurry at 4.5 m/s, for half a second at most
  });

  it('leaves beehives where they stand and caps sprites per herd', () => {
    const herds = new Herds(fields);
    const before = herds.step([herd('b', 'bees', 8), herd('c', 'cow', 500)], 0).map((f) => f.geometry.coordinates);
    expect(before).toHaveLength(8 + 60);
    const after = herds.step([herd('b', 'bees', 8), herd('c', 'cow', 500)], 5).map((f) => f.geometry.coordinates);
    expect(after.slice(0, 8)).toEqual(before.slice(0, 8));
  });

  it('keeps every hive inside the pasture, set down where the player chose', () => {
    const herds = new Herds(fields);
    // Near the inner corner of the U, where rows of hives would spill over the edge.
    const spot = toLonLat(fr, [62, 52]);
    const hives = { ...herd('b', 'bees', 40), spot: [spot[0], spot[1]] as [number, number] };
    const feats = herds.step([hives], 0);
    expect(feats).toHaveLength(40);
    for (const f of feats) {
      expect(turf.booleanPointInPolygon(f.geometry.coordinates, U)).toBe(true);
      expect(turf.distance(f.geometry.coordinates, spot, { units: 'meters' })).toBeLessThan(45);
    }
    // Set down somewhere else, they move there.
    const there = toLonLat(fr, [170, 130]);
    const moved = herds.step([{ ...hives, spot: [there[0], there[1]] as [number, number] }], 0);
    for (const f of moved) expect(turf.distance(f.geometry.coordinates, there, { units: 'meters' })).toBeLessThan(45);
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

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Dispatch } from './dispatch';
import { regionFromData, type Region } from './region';
import { insideCircle, REGIONS } from './regions';
import { newGame } from '../sim/state';

function region(id = 'toroe-huse'): Region {
  return regionFromData(JSON.parse(readFileSync(`public/data/regions/${id}.json`, 'utf8')));
}

describe('dispatch', () => {
  const d = new Dispatch(region());

  it('finds a few contractor yards spread over the region', () => {
    expect(d.yards.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < d.yards.length; i++)
      for (let j = i + 1; j < d.yards.length; j++) expect(d.net.dist(d.yards[i], d.yards[j])).toBeGreaterThan(1500);
  });

  it('routes contractors to every field in a sensible time', () => {
    const s = newGame('toroe-huse', 1);
    const hours: number[] = [];
    for (const id of ['f0', 'f10', 'f31', 'f62', 'f144', 'f200', 'f240', 'f280']) {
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

  it('sends the yard nearest by road, so no field in any region is far off', () => {
    // Picking the yard nearest as the crow flies once sent contractors round a fjord: over 3.5 h a trip.
    for (const def of Object.values(REGIONS)) {
      const reg = region(def.id), r = new Dispatch(reg);
      const s = newGame(def.id, 1);
      // Every eighth field: routing every field in every region takes over 15 s.
      for (const id of [...reg.info.keys()].filter((_, i) => i % 8 === 0)) expect(r.plan(s.farms.p1, id, true)!.hours, `${def.id} ${id}`).toBeLessThan(3);
    }
  }, 20_000);

  it('has no depot before the farmhouse is built', () => {
    expect(d.plan(newGame('toroe-huse', 1).farms.p1, 'f31', false)).toBeNull();
  });
});

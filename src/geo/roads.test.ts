import { describe, expect, it } from 'vitest';
import type { FeatureCollection, LineString } from 'geojson';
import { RoadNet } from './roads';
import { metresPerDeg, type XY } from './local';

/** A made-up town: a jittered street grid (all one network) and a few long country roads. */
function network(seed: number): FeatureCollection<LineString, { kind: string }> {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const at = (i: number, j: number): XY => [9.94 + i * 0.004 + rnd() * 0.001, 55.255 + j * 0.0025 + rnd() * 0.0006];
  const pts: XY[][] = [];
  for (let i = 0; i < 12; i++) {
    pts.push([]);
    for (let j = 0; j < 12; j++) pts[i].push(at(i, j));
  }
  const features: FeatureCollection<LineString, { kind: string }>['features'] = [];
  const road = (cs: XY[], kind = 'minor') => features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: cs }, properties: { kind } });
  for (let i = 0; i < 12; i++) road(pts[i]);
  for (let j = 0; j < 12; j++) road(pts.map((col) => col[j]));
  // Long straight roads crossing many grid cells.
  road([pts[0][0], [10.14, 55.305]], 'major');
  road([pts[11][0], [9.89, 55.315]], 'major');
  return { type: 'FeatureCollection', features };
}

/** The answers by looking at every road, as RoadNet did before it had a grid. */
function brute(fc: FeatureCollection<LineString, { kind: string }>, p: XY) {
  const [kx, ky] = metresPerDeg(55.255);
  const dist = (a: XY, b: XY) => Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky);
  let node: XY | null = null, nd = Infinity, at: XY = p, sd = Infinity;
  for (const f of fc.features) {
    const cs = f.geometry.coordinates as XY[];
    for (let i = 0; i < cs.length; i++) {
      const d = dist(p, cs[i]);
      if (d < nd) [node, nd] = [cs[i], d];
      if (!i) continue;
      const [a, b] = [cs[i - 1], cs[i]];
      const [ax, ay, bx, by, px, py] = [a[0] * kx, a[1] * ky, b[0] * kx, b[1] * ky, p[0] * kx, p[1] * ky];
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2)) : 0;
      const q: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const dq = dist(p, q);
      if (dq < sd) [at, sd] = [q, dq];
    }
  }
  return { node, at, dist: sd };
}

describe('RoadNet lookups', () => {
  it('finds the same nearest node and road point as looking at every road', () => {
    for (const seed of [1, 2, 3]) {
      const fc = network(seed);
      const net = new RoadNet(fc, 55.255);
      // Points inside the town, at its edges and far outside it.
      for (let k = 0; k < 300; k++) {
        const p: XY = [9.84 + ((k * 7919) % 300) / 1000, 55.215 + ((k * 104729) % 130) / 1000];
        const want = brute(fc, p);
        expect(net.nodes[net.nearest(p)]).toEqual(want.node);
        const got = net.closestPoint(p);
        expect(got.dist).toBeCloseTo(want.dist, 9);
        expect(got.at[0]).toBeCloseTo(want.at[0], 12);
        expect(got.at[1]).toBeCloseTo(want.at[1], 12);
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import type { Polygon } from 'geojson';
import { fieldPath, pathUpTo } from './fieldLanes';
import { frameAt, toLocal, toLonLat } from './local';
import * as turf from '@turf/turf';

/** Metres of the route that lie outside the field (sampled every metre). */
function outsideMetres(p: ReturnType<typeof fieldPath>, field: Polygon): number {
  let out = 0;
  for (let i = 1; i < p.coords.length; i++) {
    const seg = p.dist[i] - p.dist[i - 1];
    const n = Math.max(1, Math.ceil(seg));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const a = p.coords[i - 1], b = p.coords[i];
      if (!turf.booleanPointInPolygon([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], field)) out += seg / n;
    }
  }
  return out;
}

/** Polygon from local metre coordinates near Kirke Hyllinge. */
function poly(pts: [number, number][]): Polygon {
  const fr = frameAt(11.88, 55.7);
  const ring = pts.map((p) => toLonLat(fr, p));
  return { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
}

describe('fieldPath', () => {
  it('covers a rectangle with lanes whose total length ≈ area / spacing', () => {
    const p = fieldPath(poly([[0, 0], [400, 0], [400, 150], [0, 150]]));
    const area = 400 * 150;
    const lanes = p.length / p.spacing;
    // within 20% (headlands and turns)
    expect(lanes).toBeGreaterThan((area / p.spacing / p.spacing) * 0.8);
    expect(p.length).toBeGreaterThan((area / p.spacing) * 0.8);
    expect(p.length).toBeLessThan((area / p.spacing) * 1.3);
  });

  it('runs lanes along the longest edge', () => {
    const p = fieldPath(poly([[0, 0], [60, 0], [60, 300], [0, 300]]));
    expect(Math.abs(Math.cos(p.angle))).toBeLessThan(0.05); // north-south
  });

  it('handles concave fields without leaving them', () => {
    const u = poly([[0, 0], [300, 0], [300, 200], [200, 200], [200, 60], [100, 60], [100, 200], [0, 200]]);
    const p = fieldPath(u);
    expect(p.coords.length).toBeGreaterThan(10);
    expect(outsideMetres(p, u)).toBeLessThan(1);
  });

  it('drives around holes (ponds, copses) in a field', () => {
    const fr = frameAt(11.88, 55.7);
    const ring = (pts: [number, number][]) => [...pts, pts[0]].map((q) => toLonLat(fr, q));
    const holed: Polygon = { type: 'Polygon', coordinates: [ring([[0, 0], [400, 0], [400, 300], [0, 300]]), ring([[150, 100], [250, 100], [250, 200], [150, 200]])] };
    const p = fieldPath(holed);
    expect(outsideMetres(p, holed)).toBeLessThan(1);
    // and it still covers both sides of the hole
    const xs = p.coords.map((c) => toLocal(fr, c)[0]);
    expect(Math.min(...xs)).toBeLessThan(20);
    expect(Math.max(...xs)).toBeGreaterThan(380);
  });

  it('interpolates along the route', () => {
    const p = fieldPath(poly([[0, 0], [200, 0], [200, 100], [0, 100]]));
    const start = pathUpTo(p, 0);
    const end = pathUpTo(p, 1);
    expect(start.pos).toEqual(p.coords[0]);
    expect(end.pos[0]).toBeCloseTo(p.coords.at(-1)![0], 9);
    const mid = pathUpTo(p, 0.5);
    expect(mid.done.length).toBeGreaterThan(2);
  });
});

describe('fieldPath start', () => {
  it('begins the work at the lane end nearest the given point', () => {
    const fr = frameAt(11.88, 55.7);
    const field = poly([[0, 0], [400, 0], [400, 150], [0, 150]]);
    const p = fieldPath(field, 20, toLonLat(fr, [400, 150]));
    const [x, y] = toLocal(fr, p.coords[0]);
    expect(Math.hypot(x - 400, y - 150)).toBeLessThan(20 * 1.5); // within a lane and its headland
  });
});

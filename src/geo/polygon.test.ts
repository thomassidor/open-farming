import { describe, expect, it } from 'vitest';
import { insideRings, visualCentre } from './polygon';

describe('visualCentre', () => {
  it('finds the middle of a square', () => {
    const [x, y] = visualCentre([[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]]);
    expect(x).toBeCloseTo(50, 0);
    expect(y).toBeCloseTo(50, 0);
  });

  it('stays deep inside an L-shaped field, where the centroid would sit on the edge', () => {
    // Two 100 × 40 arms meeting at the origin.
    const L = [[[0, 0], [100, 0], [100, 40], [40, 40], [40, 100], [0, 100], [0, 0]]];
    const p = visualCentre(L);
    expect(insideRings(p, L)).toBe(true);
    // Every point of either arm is within 20 m of an edge; the best spot is near the corner, about 20 m from both sides.
    expect(Math.min(p[0], p[1])).toBeGreaterThan(15);
    expect(Math.max(p[0], p[1])).toBeLessThan(60);
  });

  it('keeps out of a hole', () => {
    const rings = [[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]], [[30, 30], [70, 30], [70, 70], [30, 70], [30, 30]]];
    expect(insideRings(visualCentre(rings), rings)).toBe(true);
  });
});

describe('visualCentre on a strip', () => {
  it('settles in the middle of a long strip of even width', () => {
    const [x, y] = visualCentre([[[0, 0], [400, 0], [400, 30], [0, 30], [0, 0]]]);
    expect(x).toBeCloseTo(200, -1);
    expect(y).toBeCloseTo(15, 0);
  });
});

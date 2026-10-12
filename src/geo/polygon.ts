// Small polygon helpers on plain coordinate rings, in lon/lat or a local metric frame.
// Turf does the same jobs, but these run in hot loops (animals, routes), where its
// feature wrappers and validation cost more than the maths.

type Ring = readonly (readonly number[])[];

/**
 * Even-odd point-in-polygon over an outer ring and any holes, so ponds and copses inside
 * the fence count as outside. Works in lon/lat or local metres alike.
 */
export function insideRings(p: readonly number[], rings: readonly Ring[]): boolean {
  let c = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
    }
  }
  return c;
}

const cross = (o: readonly number[], a: readonly number[], b: readonly number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/**
 * True if the straight line from p to q stays inside the polygon: it crosses no edge and its
 * midpoint is inside. Crossing tests only compare signs, so lon/lat works as well as metres.
 */
export function segmentInside(p: readonly number[], q: readonly number[], rings: readonly Ring[]): boolean {
  for (const r of rings) {
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i], b = r[i + 1];
      const d1 = cross(a, b, p), d2 = cross(a, b, q), d3 = cross(p, q, a), d4 = cross(p, q, b);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return false;
    }
  }
  return insideRings([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], rings);
}

/** Average of a closed ring's vertices (the closing point counted once): a cheap centre for small shapes. */
export function ringCentre(ring: Ring): [number, number] {
  const n = ring.length > 1 ? ring.length - 1 : ring.length;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) {
    cx += ring[i][0];
    cy += ring[i][1];
  }
  return [cx / n, cy / n];
}

/**
 * Area of a closed ring (shoelace), scaled by `kx`·`ky` to turn degrees into m².
 * Pass the ring's centre as `origin` for lon/lat rings, so the products stay small and precise.
 */
export function ringArea(ring: Ring, kx = 1, ky = 1, origin: readonly number[] = [0, 0]): number {
  const [ox, oy] = origin;
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += (ring[i][0] - ox) * (ring[i + 1][1] - oy) - (ring[i + 1][0] - ox) * (ring[i][1] - oy);
  return Math.abs(s / 2) * kx * ky;
}

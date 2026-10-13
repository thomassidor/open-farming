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

/** Distance from p to the polygon's nearest edge, negative when p is outside. */
function edgeDistance(p: readonly number[], rings: readonly Ring[]): number {
  let best = Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i], b = r[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
    }
  }
  return insideRings(p, rings) ? best : -best;
}

/** Area-weighted centroid of a closed ring; may fall outside a concave shape. */
function ringCentroid(ring: Ring): [number, number] {
  const [ox, oy] = ring[0];
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const x0 = ring[i][0] - ox, y0 = ring[i][1] - oy, x1 = ring[i + 1][0] - ox, y1 = ring[i + 1][1] - oy;
    const k = x0 * y1 - x1 * y0;
    a += k;
    cx += (x0 + x1) * k;
    cy += (y0 + y1) * k;
  }
  return a ? [ox + cx / (3 * a), oy + cy / (3 * a)] : ringCentre(ring);
}

/** How strongly `visualCentre` leans towards the centroid: metres of depth given up per metre closer. */
const CENTROID_PULL = 0.15;

/**
 * Where a sign looks centred in a polygon: deep inside it (as Mapbox's polylabel finds the pole
 * of inaccessibility), leaning towards the centroid. The lean settles strips of even width,
 * where every point down the middle is equally deep, on their middle; depth keeps the spot
 * inside L-shaped and crescent fields whose centroid falls outside them.
 * Rings must be in a metric frame; `precision` is in the same units.
 */
export function visualCentre(rings: readonly Ring[], precision = 1): [number, number] {
  const outer = rings[0];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of outer) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const size = Math.min(x1 - x0, y1 - y0);
  if (!(size > 0)) return ringCentre(outer);

  const [gx, gy] = ringCentroid(outer);
  // A cell is a square of half-size h scored at its middle; `max` is the best score any point in it could reach.
  type Cell = { x: number; y: number; h: number; d: number; max: number };
  const cell = (x: number, y: number, h: number): Cell => {
    const r = h * Math.SQRT2, off = Math.hypot(x - gx, y - gy);
    const d = edgeDistance([x, y], rings) - CENTROID_PULL * off;
    return { x, y, h, d, max: d + r + CENTROID_PULL * Math.min(r, off) };
  };
  // A max-heap on `max`, so the most promising cell is split first.
  const heap: Cell[] = [];
  const push = (c: Cell) => {
    let i = heap.push(c) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up].max >= c.max) break;
      heap[i] = heap[up];
      i = up;
    }
    heap[i] = c;
  };
  const pop = (): Cell => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        const mv = (k: number) => (k === i ? last.max : heap[k].max);
        if (l < heap.length && heap[l].max > mv(m)) m = l;
        if (r < heap.length && heap[r].max > mv(m)) m = r;
        if (m === i) break;
        heap[i] = heap[m];
        i = m;
      }
      heap[i] = last;
    }
    return top;
  };

  const h0 = size / 2;
  for (let x = x0; x < x1; x += size) for (let y = y0; y < y1; y += size) push(cell(x + h0, y + h0, h0));
  // Start from the centroid, which is often already close.
  let best = cell(gx, gy, 0);
  while (heap.length) {
    const c = pop();
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    const h = c.h / 2;
    push(cell(c.x - h, c.y - h, h));
    push(cell(c.x + h, c.y - h, h));
    push(cell(c.x - h, c.y + h, h));
    push(cell(c.x + h, c.y + h, h));
  }
  return [best.x, best.y];
}

import type { Polygon } from 'geojson';
import { frameAt, rotate, toLocal, toLonLat, type XY } from './local';

export interface FieldPath {
  /** lon/lat coordinates of the boustrophedon route. */
  coords: XY[];
  /** Cumulative distance in metres at each coordinate. */
  dist: number[];
  length: number;
  /** Lane spacing in metres (= width of the worked strip). */
  spacing: number;
  /** Main working direction in radians (local frame, from east, counter-clockwise). */
  angle: number;
}

/** Direction of the longest outer edge — farmers work along the long side. */
export function mainAngle(ring: XY[]): number {
  let best = 0, angle = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len > best) {
      best = len;
      angle = Math.atan2(y2 - y1, x2 - x1);
    }
  }
  return angle;
}

/** Polygon area in m² of local rings (outer minus holes). */
export function localArea(rings: XY[][]): number {
  let a = 0;
  rings.forEach((r, i) => {
    let s = 0;
    for (let k = 0; k < r.length - 1; k++) s += r[k][0] * r[k + 1][1] - r[k + 1][0] * r[k][1];
    a += (i === 0 ? 1 : -1) * Math.abs(s / 2);
  });
  return a;
}

/** Choose lane spacing so big fields don't get hundreds of lanes. */
export function laneSpacing(areaM2: number, minWidth = 3): number {
  return Math.max(minWidth, Math.sqrt(areaM2) / 28);
}

/** Even-odd point-in-polygon over the outer ring and any holes. */
function inside(p: XY, rings: XY[][]): boolean {
  let c = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
    }
  }
  return c;
}

const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** True if the straight drive from p to q stays inside the field (crosses no boundary). */
function clear(p: XY, q: XY, rings: XY[][]): boolean {
  for (const r of rings) {
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i], b = r[i + 1];
      const d1 = cross(a, b, p), d2 = cross(a, b, q), d3 = cross(p, q, a), d4 = cross(p, q, b);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return false;
    }
  }
  return inside([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], rings);
}

/**
 * Shortest drive between two points that stays inside the field, going round corners
 * (via points just inside the boundary vertices) where a straight line would leave it.
 */
class Router {
  private nodes: XY[] = [];
  private vis = new Map<number, boolean>();

  constructor(
    private rings: XY[][],
    inset: number,
  ) {
    for (const r of rings) {
      const n = r.length - 1; // rings are closed
      for (let i = 0; i < n; i++) {
        const v = r[i], a = r[(i + n - 1) % n], b = r[(i + 1) % n];
        const la = Math.hypot(a[0] - v[0], a[1] - v[1]) || 1, lb = Math.hypot(b[0] - v[0], b[1] - v[1]) || 1;
        let dx = (a[0] - v[0]) / la + (b[0] - v[0]) / lb, dy = (a[1] - v[1]) / la + (b[1] - v[1]) / lb;
        const l = Math.hypot(dx, dy);
        if (l < 1e-6) {
          // straight boundary: step off it at right angles
          dx = -(b[1] - v[1]) / lb;
          dy = (b[0] - v[0]) / lb;
        } else {
          dx /= l;
          dy /= l;
        }
        for (const sgn of [1, -1]) {
          const c: XY = [v[0] + dx * inset * sgn, v[1] + dy * inset * sgn];
          if (inside(c, rings)) {
            this.nodes.push(c);
            break;
          }
        }
      }
    }
  }

  private see(i: number, j: number): boolean {
    const k = i < j ? i * 100_000 + j : j * 100_000 + i;
    let v = this.vis.get(k);
    if (v === undefined) this.vis.set(k, (v = clear(this.nodes[i], this.nodes[j], this.rings)));
    return v;
  }

  /** Points to drive through from p to q (excluding p, including q), or null if there's no way round. */
  route(p: XY, q: XY): XY[] | null {
    if (clear(p, q, this.rings)) return [q];
    const n = this.nodes.length;
    const len = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const toQ = this.nodes.map((c) => clear(c, q, this.rings));
    // Dijkstra over the corner points (fields have at most a few hundred).
    const dist: number[] = this.nodes.map((c) => (clear(p, c, this.rings) ? len(p, c) : Infinity));
    const prev: number[] = new Array(n).fill(-1);
    const done: boolean[] = new Array(n).fill(false);
    let best = Infinity, bestEnd = -1;
    for (;;) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] >= best) break;
      done[u] = true;
      if (toQ[u] && dist[u] + len(this.nodes[u], q) < best) {
        best = dist[u] + len(this.nodes[u], q);
        bestEnd = u;
      }
      for (let v = 0; v < n; v++) {
        if (done[v]) continue;
        const d = dist[u] + len(this.nodes[u], this.nodes[v]);
        if (d < dist[v] && this.see(u, v)) {
          dist[v] = d;
          prev[v] = u;
        }
      }
    }
    if (bestEnd < 0) return null;
    const out: XY[] = [q];
    for (let u = bestEnd; u >= 0; u = prev[u]) out.push(this.nodes[u]);
    return out.reverse();
  }
}

/** The polygon in a local metric frame centred on its outer ring. */
function localRings(poly: Polygon) {
  const outer = poly.coordinates[0];
  let cx = 0, cy = 0;
  for (const p of outer) {
    cx += p[0];
    cy += p[1];
  }
  const fr = frameAt(cx / outer.length, cy / outer.length);
  return { fr, rings: poly.coordinates.map((r) => r.map((p) => toLocal(fr, p))) };
}

/** The field's working direction (radians from east, counter-clockwise): the same lanes `fieldPath` drives. */
export function fieldAngle(poly: Polygon): number {
  return mainAngle(localRings(poly).rings[0]);
}

type Seg = [number, number]; // x from, x to along one lane
type Section = { rows: { y: number; seg: Seg }[]; open: boolean };

/**
 * Generate a back-and-forth driving route covering the polygon.
 * Lanes run parallel to the longest edge, spaced `spacing` metres apart. Concave fields and
 * fields with holes are split into simple sections that are worked one at a time, and every
 * move between lanes or sections stays inside the field.
 */
export function fieldPath(poly: Polygon, spacing?: number): FieldPath {
  const { fr, rings } = localRings(poly);
  const angle = mainAngle(rings[0]);
  const sp = spacing ?? laneSpacing(localArea(rings));
  // Rotate so lanes are horizontal.
  const rr = rings.map((r) => r.map((p) => rotate(p, -angle)));
  let minY = Infinity, maxY = -Infinity;
  for (const p of rr[0]) {
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }

  // 1. Cut each lane into the stretches that lie inside the field.
  const rows: { y: number; segs: Seg[] }[] = [];
  for (let y = minY + sp / 2; y < maxY; y += sp) {
    const xs: number[] = [];
    for (const r of rr) {
      for (let i = 0; i < r.length - 1; i++) {
        const [x1, y1] = r[i], [x2, y2] = r[i + 1];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    const segs: Seg[] = [];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      // keep a small headland at each end
      const inset = Math.min(sp / 2, (xs[i + 1] - xs[i]) / 2);
      segs.push([xs[i] + inset, xs[i + 1] - inset]);
    }
    rows.push({ y, segs });
  }

  // 2. Group stretches into sections: runs of lanes where exactly one stretch lines up with the next.
  const overlaps = (a: Seg, b: Seg) => Math.min(a[1], b[1]) > Math.max(a[0], b[0]);
  const sections: Section[] = [];
  let prevRow: { seg: Seg; sec: Section }[] = [];
  for (const row of rows) {
    const cur: { seg: Seg; sec: Section }[] = [];
    for (const seg of row.segs) {
      const above = prevRow.filter((p) => overlaps(p.seg, seg));
      const oneToOne = above.length === 1 && row.segs.filter((s2) => overlaps(above[0].seg, s2)).length === 1;
      let sec: Section;
      if (oneToOne && above[0].sec.open) sec = above[0].sec;
      else {
        sec = { rows: [], open: true };
        sections.push(sec);
      }
      sec.rows.push({ y: row.y, seg });
      cur.push({ seg, sec });
    }
    // sections that didn't carry on into this lane are finished
    for (const p of prevRow) if (!cur.some((c) => c.sec === p.sec)) p.sec.open = false;
    prevRow = cur;
  }

  // 3. Work the sections one by one, nearest first, routing every move inside the field.
  const router = new Router(rr, Math.min(sp / 2, 3));
  // Narrow necks can be tighter than the headland; try again hugging the boundary before giving up.
  let tight: Router | null = null;
  const local: XY[] = [];
  const driveTo = (q: XY) => {
    if (!local.length) return void local.push(q);
    const p = local[local.length - 1];
    const way = router.route(p, q) ?? (tight ??= new Router(rr, 0.3)).route(p, q) ?? [q];
    local.push(...way);
  };
  const todo = new Set(sections);
  while (todo.size) {
    const here = local[local.length - 1];
    let pick = { sec: sections[0], fromEnd: false, startRight: false };
    let bestD = Infinity;
    for (const sec of todo) {
      for (const fromEnd of [false, true]) {
        for (const startRight of [false, true]) {
          const r = fromEnd ? sec.rows[sec.rows.length - 1] : sec.rows[0];
          const d = here ? Math.hypot((startRight ? r.seg[1] : r.seg[0]) - here[0], r.y - here[1]) : Number(fromEnd) + Number(startRight);
          if (d < bestD) {
            bestD = d;
            pick = { sec, fromEnd, startRight };
          }
        }
      }
    }
    todo.delete(pick.sec);
    const lanes = pick.fromEnd ? [...pick.sec.rows].reverse() : pick.sec.rows;
    lanes.forEach((r, i) => {
      const rightToLeft = (i % 2 === 1) !== pick.startRight;
      driveTo([rightToLeft ? r.seg[1] : r.seg[0], r.y]);
      driveTo([rightToLeft ? r.seg[0] : r.seg[1], r.y]);
    });
  }
  if (local.length < 2) {
    // Degenerate (tiny/narrow) field: drive along the long edge.
    local.length = 0;
    local.push(rr[0][0], rr[0][1]);
  }

  const coords: XY[] = [];
  const dist: number[] = [];
  let total = 0;
  local.forEach((p, i) => {
    if (i > 0) {
      const step = Math.hypot(p[0] - local[i - 1][0], p[1] - local[i - 1][1]);
      if (step < 1e-6) return; // skip repeated points
      total += step;
    }
    dist.push(total);
    coords.push(toLonLat(fr, rotate(p, angle)));
  });
  return { coords, dist, length: total, spacing: sp, angle };
}

/**
 * Where along the route fraction t is: `index` is how many route points are already behind,
 * plus the current position and heading (degrees clockwise from north, for icon rotation).
 */
export function pathPoint(path: Pick<FieldPath, 'coords' | 'dist' | 'length'>, t: number): { index: number; pos: XY; bearing: number } {
  const target = Math.max(0, Math.min(1, t)) * path.length;
  const { coords, dist } = path;
  let i = 1;
  while (i < coords.length - 1 && dist[i] < target) i++;
  const seg = dist[i] - dist[i - 1] || 1;
  const k = Math.max(0, Math.min(1, (target - dist[i - 1]) / seg));
  const a = coords[i - 1], b = coords[i];
  const pos: XY = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const kx = Math.cos((a[1] * Math.PI) / 180);
  const bearing = (Math.atan2((b[0] - a[0]) * kx, b[1] - a[1]) * 180) / Math.PI;
  return { index: i, pos, bearing };
}

/** Coordinates of the route up to fraction t, plus the current position and heading. */
export function pathUpTo(path: FieldPath, t: number): { done: XY[]; pos: XY; bearing: number } {
  const { index, pos, bearing } = pathPoint(path, t);
  return { done: [...path.coords.slice(0, index), pos], pos, bearing };
}

// Road network for farm machines: public roads plus farm tracks, with shortest routes.
import type { FeatureCollection, LineString } from 'geojson';
import { metresPerDeg, type XY } from './local';
import { DRIVABLE, type RoadKind } from './roadKinds';

/** A route as lon/lat points with cumulative distance in metres (the shape `pathPoint` walks). */
export interface Polyline {
  coords: XY[];
  dist: number[];
  length: number;
}

/** A road between two neighbouring graph nodes. */
export interface GraphEdge<K extends string = string> {
  to: number;
  kind: K;
  /** Length in metres. */
  len: number;
}

/** Road vertices as nodes (shared vertices are junctions), with edges both ways. */
export interface RoadGraph<K extends string = string> {
  nodes: XY[];
  adj: GraphEdge<K>[][];
  /** Each road segment once, in the direction it was drawn. */
  segments: { from: number; edge: GraphEdge<K> }[];
}

/** Build the graph of the roads whose kind is in `kinds`; `kx`, `ky` are metres per degree. */
export function buildGraph<K extends string>(roads: FeatureCollection<LineString, { kind: string }>, kinds: readonly K[], kx: number, ky: number): RoadGraph<K> {
  const g: RoadGraph<K> = { nodes: [], adj: [], segments: [] };
  const index = new Map<string, number>();
  const node = (c: number[]) => {
    const k = `${c[0]},${c[1]}`;
    let i = index.get(k);
    if (i === undefined) {
      i = g.nodes.length;
      index.set(k, i);
      g.nodes.push([c[0], c[1]]);
      g.adj.push([]);
    }
    return i;
  };
  for (const f of roads.features) {
    const kind = f.properties.kind as K;
    if (!kinds.includes(kind)) continue;
    const cs = f.geometry.coordinates;
    for (let i = 1; i < cs.length; i++) {
      const a = node(cs[i - 1]), b = node(cs[i]);
      if (a === b) continue;
      const [pa, pb] = [g.nodes[a], g.nodes[b]];
      const len = Math.hypot((pb[0] - pa[0]) * kx, (pb[1] - pa[1]) * ky);
      const ab: GraphEdge<K> = { to: b, kind, len };
      g.adj[a].push(ab);
      g.adj[b].push({ to: a, kind, len });
      g.segments.push({ from: a, edge: ab });
    }
  }
  return g;
}

/** Grid cell size in metres for finding the nearest road. */
const CELL_M = 250;

/**
 * Road nodes and segments by grid cell, so the nearest one is found by looking near the point
 * rather than at every road in the region (placement asks on every mouse move).
 */
class RoadGrid {
  readonly nodes = new Map<number, number[]>();
  readonly segments = new Map<number, number[]>();
  readonly segmentEnds: [number, number][] = [];
  readonly segmentKinds: RoadKind[] = [];
  private minX = Infinity;
  private minY = Infinity;
  private maxX = -Infinity;
  private maxY = -Infinity;
  private marks = new Uint32Array(0);
  private mark = 0;

  private static key(cx: number, cy: number) {
    return cx * 1_000_003 + cy;
  }

  /** File item `k` (spanning lon/lat points a to b) under every cell its bounding box touches. */
  add(into: Map<number, number[]>, k: number, a: XY, b: XY, kx: number, ky: number) {
    const x0 = Math.floor((Math.min(a[0], b[0]) * kx) / CELL_M), x1 = Math.floor((Math.max(a[0], b[0]) * kx) / CELL_M);
    const y0 = Math.floor((Math.min(a[1], b[1]) * ky) / CELL_M), y1 = Math.floor((Math.max(a[1], b[1]) * ky) / CELL_M);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const key = RoadGrid.key(x, y);
        const list = into.get(key);
        if (list) list.push(k);
        else into.set(key, [k]);
      }
    this.minX = Math.min(this.minX, x0);
    this.minY = Math.min(this.minY, y0);
    this.maxX = Math.max(this.maxX, x1);
    this.maxY = Math.max(this.maxY, y1);
  }

  /** A fresh "seen" test for segment numbers: true the first time each is asked about. */
  stamp(): (k: number) => boolean {
    if (this.marks.length < this.segmentEnds.length) this.marks = new Uint32Array(this.segmentEnds.length);
    const m = ++this.mark;
    return (k) => (this.marks[k] === m ? false : ((this.marks[k] = m), true));
  }

  /**
   * Visit cells in square rings round `p` until `visit` (which returns the best distance so far)
   * reports something nearer than any cell not yet visited can hold, or the grid is covered.
   */
  search(p: XY, kx: number, ky: number, visit: (cell: number) => number) {
    if (this.minX > this.maxX) return;
    const cx = Math.floor((p[0] * kx) / CELL_M), cy = Math.floor((p[1] * ky) / CELL_M);
    const rings = Math.max(Math.abs(cx - this.minX), Math.abs(cx - this.maxX), Math.abs(cy - this.minY), Math.abs(cy - this.maxY));
    // Distance from p to the edge of its own cell: everything outside ring r is at least this plus r cells away.
    const fx = (p[0] * kx) / CELL_M - cx, fy = (p[1] * ky) / CELL_M - cy;
    const inner = Math.min(fx, 1 - fx, fy, 1 - fy) * CELL_M;
    let best = Infinity;
    for (let r = 0; r <= rings; r++) {
      for (let x = cx - r; x <= cx + r; x++)
        for (let y = cy - r; y <= cy + r; y++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
          best = visit(RoadGrid.key(x, y));
        }
      if (best < inner + r * CELL_M) return;
    }
  }
}

export class RoadNet {
  readonly nodes: XY[];
  private adj: GraphEdge[][];
  /** Nodes of the largest connected network: snapping elsewhere could strand a machine on an isolated track. */
  private main: number[] = [];
  private kx: number;
  private ky: number;
  private grid: RoadGrid | null = null;

  constructor(roads: FeatureCollection<LineString, { kind: string }>, lat: number) {
    [this.kx, this.ky] = metresPerDeg(lat);
    ({ nodes: this.nodes, adj: this.adj } = buildGraph(roads, DRIVABLE, this.kx, this.ky));
    this.main = this.largestComponent();
  }

  /** Metres between two lon/lat points. */
  dist(a: XY, b: XY): number {
    return Math.hypot((b[0] - a[0]) * this.kx, (b[1] - a[1]) * this.ky);
  }

  /** The nearest node on the main network. */
  nearest(p: XY): number {
    const g = this.index();
    let best = -1, bd = Infinity, order = Infinity;
    // Search the grid ring by ring; once the best is nearer than the ring's edge, nothing further out can beat it.
    g.search(p, this.kx, this.ky, (cell) => {
      for (const k of g.nodes.get(cell) ?? []) {
        const i = this.main[k];
        const d = this.dist(p, this.nodes[i]);
        // Ties go to the earlier node in `main`, as a scan in that order would pick.
        if (d < bd || (d === bd && k < order)) [best, bd, order] = [i, d, k];
      }
      return bd;
    });
    return best;
  }

  /** The nearest point on a road of the main network to `p`, how far away it is in metres, and that road's kind. */
  closestPoint(p: XY): { at: XY; dist: number; kind: RoadKind | null } {
    const g = this.index();
    let best: XY = p, bd = Infinity, order = Infinity;
    const seen = g.stamp();
    g.search(p, this.kx, this.ky, (cell) => {
      for (const k of g.segments.get(cell) ?? []) {
        if (!seen(k)) continue; // a long road lies in several cells
        const [u, v] = g.segmentEnds[k];
        const a = this.nodes[u], b = this.nodes[v];
        // Project in metres, so the nearest point is right away from the equator too.
        const [ax, ay, bx, by, px, py] = [a[0] * this.kx, a[1] * this.ky, b[0] * this.kx, b[1] * this.ky, p[0] * this.kx, p[1] * this.ky];
        const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
        const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2)) : 0;
        const q: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const d = this.dist(p, q);
        // Ties go to the segment a scan of `main` would meet first.
        if (d < bd || (d === bd && k < order)) [best, bd, order] = [q, d, k];
      }
      return bd;
    });
    return { at: best, dist: bd, kind: order === Infinity ? null : g.segmentKinds[order] };
  }

  /** The main network's nodes and segments in a grid of cells, built on first use. */
  private index(): RoadGrid {
    if (this.grid) return this.grid;
    const g = new RoadGrid();
    this.main.forEach((i, k) => g.add(g.nodes, k, this.nodes[i], this.nodes[i], this.kx, this.ky));
    // Segments numbered in the order a scan of `main` meets them, each once.
    for (const u of this.main) {
      for (const e of this.adj[u]) {
        if (e.to < u) continue;
        g.add(g.segments, g.segmentEnds.length, this.nodes[u], this.nodes[e.to], this.kx, this.ky);
        g.segmentEnds.push([u, e.to]);
        g.segmentKinds.push(e.kind as RoadKind);
      }
    }
    return (this.grid = g);
  }

  /** Shortest drive from `a` to `b`: straight onto the nearest road, along the network, straight off again. */
  route(a: XY, b: XY): Polyline {
    const pts: XY[] = [a];
    const s = this.nearest(a), t = this.nearest(b);
    if (s >= 0 && t >= 0) for (const i of this.shortest(s, t)) pts.push(this.nodes[i]);
    pts.push(b);
    const coords: XY[] = [];
    const dist: number[] = [];
    let total = 0;
    for (const p of pts) {
      const prev = coords.at(-1);
      if (prev && prev[0] === p[0] && prev[1] === p[1]) continue;
      if (prev) total += this.dist(prev, p);
      coords.push(p);
      dist.push(total);
    }
    if (coords.length === 1) {
      coords.push(coords[0]);
      dist.push(0);
    }
    return { coords, dist, length: total };
  }

  /** Dijkstra with a binary heap; returns node indices from `s` to `t`. */
  private shortest(s: number, t: number): number[] {
    const n = this.nodes.length;
    const d = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const heap: [number, number][] = [];
    const push = (item: [number, number]) => {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    d[s] = 0;
    push([0, s]);
    while (heap.length) {
      const [du, u] = pop();
      if (u === t) break;
      if (du > d[u]) continue;
      for (const e of this.adj[u]) {
        const nd = du + e.len;
        if (nd < d[e.to]) {
          d[e.to] = nd;
          prev[e.to] = u;
          push([nd, e.to]);
        }
      }
    }
    if (s !== t && prev[t] < 0) return [s];
    const out: number[] = [];
    for (let v = t; v >= 0; v = prev[v]) {
      out.push(v);
      if (v === s) break;
    }
    return out.reverse();
  }

  private largestComponent(): number[] {
    const seen = new Uint8Array(this.nodes.length);
    let best: number[] = [];
    for (let i = 0; i < this.nodes.length; i++) {
      if (seen[i]) continue;
      const comp: number[] = [];
      const stack = [i];
      seen[i] = 1;
      while (stack.length) {
        const u = stack.pop()!;
        comp.push(u);
        for (const e of this.adj[u])
          if (!seen[e.to]) {
            seen[e.to] = 1;
            stack.push(e.to);
          }
      }
      if (comp.length > best.length) best = comp;
    }
    return best;
  }
}

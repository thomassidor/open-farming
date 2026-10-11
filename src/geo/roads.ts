// Road network for farm machines: public roads plus farm tracks, with shortest routes.
import type { FeatureCollection, LineString } from 'geojson';
import type { XY } from './local';

/** A route as lon/lat points with cumulative distance in metres (the shape `pathPoint` walks). */
export interface Polyline {
  coords: XY[];
  dist: number[];
  length: number;
}

/** Machines use tracks too; footpaths are left out. */
const DRIVABLE = new Set(['major', 'minor', 'track']);

export class RoadNet {
  readonly nodes: XY[] = [];
  private adj: { to: number; len: number }[][] = [];
  /** Nodes of the largest connected network: snapping elsewhere could strand a machine on an isolated track. */
  private main: number[] = [];
  private kx: number;
  private readonly ky = 110_540;

  constructor(roads: FeatureCollection<LineString, { kind: string }>, lat: number) {
    this.kx = Math.cos((lat * Math.PI) / 180) * 111_320;
    const index = new Map<string, number>();
    const node = (c: number[]) => {
      const k = `${c[0]},${c[1]}`;
      let i = index.get(k);
      if (i === undefined) {
        i = this.nodes.length;
        index.set(k, i);
        this.nodes.push([c[0], c[1]]);
        this.adj.push([]);
      }
      return i;
    };
    for (const f of roads.features) {
      if (!DRIVABLE.has(f.properties.kind)) continue;
      const cs = f.geometry.coordinates;
      for (let i = 1; i < cs.length; i++) {
        const a = node(cs[i - 1]), b = node(cs[i]);
        if (a === b) continue;
        const len = this.dist(this.nodes[a], this.nodes[b]);
        this.adj[a].push({ to: b, len });
        this.adj[b].push({ to: a, len });
      }
    }
    this.main = this.largestComponent();
  }

  /** Metres between two lon/lat points. */
  dist(a: XY, b: XY): number {
    return Math.hypot((b[0] - a[0]) * this.kx, (b[1] - a[1]) * this.ky);
  }

  /** The nearest node on the main network. */
  nearest(p: XY): number {
    let best = -1, bd = Infinity;
    for (const i of this.main) {
      const d = this.dist(p, this.nodes[i]);
      if (d < bd) [best, bd] = [i, d];
    }
    return best;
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

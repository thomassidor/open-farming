// Where field machines come from and how they get there: contractor yards, your own
// machine depot, and road routes out to each field. Pure geometry; the sim only stores the result.
import type { FeatureCollection, Polygon } from 'geojson';
import { TRAVEL } from '../sim/data';
import type { GameState } from '../sim/state';
import { buildingDensity } from './density';
import { fieldPath, pathPoint, type FieldPath } from './fieldLanes';
import type { XY } from './local';
import type { Region } from './region';
import { RoadNet, type Polyline } from './roads';

/** A trip as `startJob` takes it: where the machines set off from and how long they drive. */
export interface Trip {
  from: XY;
  hours: number;
}

/** Buildings closer than this belong to the same yard. */
const YARD_LINK_M = 45;
/** A contractor needs big sheds: total roof area of the yard, and of its largest building. */
const YARD_MIN_M2 = 1800;
const YARD_MIN_BIGGEST_M2 = 700;
/** Out in the country, not in a village. */
const YARD_MAX_TOWN = 0.15;
/** Close enough to a road to drive out from. */
const YARD_MAX_ROAD_M = 250;
/** Keep the yards spread over the region, so every field has one reasonably near. */
const YARD_SPACING_M = 1800;
const MAX_YARDS = 3;

/**
 * Contractor yards: the largest rural farmyards in the region, spread apart.
 * OSM has no tag for "machine contractor", so big sheds in open country stand in for one.
 */
export function contractorYards(buildings: FeatureCollection<Polygon>, bbox: [number, number, number, number], net: RoadNet): XY[] {
  const lat = (bbox[1] + bbox[3]) / 2;
  const kx = Math.cos((lat * Math.PI) / 180) * 111_320, ky = 110_540;
  const town = buildingDensity(buildings, bbox);
  const items = buildings.features.map((b) => {
    const ring = b.geometry.coordinates[0];
    let cx = 0, cy = 0, a = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      cx += ring[i][0];
      cy += ring[i][1];
      a += (ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]) * kx * ky;
    }
    const n = Math.max(1, ring.length - 1);
    return { c: [cx / n, cy / n] as XY, area: Math.abs(a) / 2 };
  });

  // Union buildings whose centres are close, using a grid so this stays linear.
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const grid = new Map<string, number[]>();
  const key = (x: number, y: number) => `${x},${y}`;
  items.forEach((it, i) => {
    const gx = Math.floor((it.c[0] * kx) / YARD_LINK_M), gy = Math.floor((it.c[1] * ky) / YARD_LINK_M);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const j of grid.get(key(gx + dx, gy + dy)) ?? []) {
          const o = items[j];
          if (Math.hypot((o.c[0] - it.c[0]) * kx, (o.c[1] - it.c[1]) * ky) < YARD_LINK_M) parent[find(i)] = find(j);
        }
    const k = key(gx, gy);
    grid.set(k, [...(grid.get(k) ?? []), i]);
  });
  const yards = new Map<number, { area: number; biggest: number; x: number; y: number }>();
  items.forEach((it, i) => {
    const r = find(i);
    const y = yards.get(r) ?? { area: 0, biggest: 0, x: 0, y: 0 };
    y.area += it.area;
    y.biggest = Math.max(y.biggest, it.area);
    y.x += it.c[0] * it.area;
    y.y += it.c[1] * it.area;
    yards.set(r, y);
  });

  const candidates = [...yards.values()]
    .filter((y) => y.area >= YARD_MIN_M2 && y.biggest >= YARD_MIN_BIGGEST_M2)
    .map((y) => ({ p: [y.x / y.area, y.y / y.area] as XY, area: y.area }))
    .filter((y) => town(y.p) < YARD_MAX_TOWN && net.dist(y.p, net.nodes[net.nearest(y.p)]) < YARD_MAX_ROAD_M)
    .sort((a, b) => b.area - a.area);
  const chosen: XY[] = [];
  for (const c of candidates) {
    if (chosen.every((p) => net.dist(p, c.p) >= YARD_SPACING_M)) chosen.push(c.p);
    if (chosen.length === MAX_YARDS) break;
  }
  return chosen;
}

export class Dispatch {
  readonly net: RoadNet;
  readonly yards: XY[];
  private paths = new Map<string, FieldPath>();
  private routes = new Map<string, Polyline>();

  constructor(private region: Region) {
    this.net = new RoadNet(region.roads, region.center[1]);
    this.yards = contractorYards(region.buildings, region.bbox, this.net);
  }

  /** The field's work route (cached). */
  fieldPath(fieldId: string): FieldPath | null {
    let p = this.paths.get(fieldId);
    if (!p) {
      const f = this.region.feature.get(fieldId);
      if (!f) return null;
      p = fieldPath(f.geometry);
      this.paths.set(fieldId, p);
    }
    return p;
  }

  /** A point well inside the field, for markers. */
  fieldMarker(fieldId: string): XY | null {
    const p = this.fieldPath(fieldId);
    return p ? pathPoint(p, 0.5).pos : null;
  }

  /** Where the farm keeps its machines: the machine shed nearest the field, else the farmhouse. */
  depot(s: GameState, fieldId: string): XY | null {
    const to = this.fieldPath(fieldId)?.coords[0];
    if (!to) return null;
    const sheds = s.buildings.filter((b) => b.type === 'machineShed');
    const pool = sheds.length ? sheds : s.buildings.filter((b) => b.type === 'farmhouse');
    let best: XY | null = null;
    for (const b of pool) if (!best || this.net.dist([b.lon, b.lat], to) < this.net.dist(best, to)) best = [b.lon, b.lat];
    return best;
  }

  /** The contractor yard nearest the field. */
  yard(fieldId: string): XY | null {
    const to = this.fieldPath(fieldId)?.coords[0];
    if (!to || !this.yards.length) return null;
    return this.yards.reduce((a, b) => (this.net.dist(a, to) <= this.net.dist(b, to) ? a : b));
  }

  /** The road route from `from` to where work starts on the field (cached). */
  route(from: XY, fieldId: string): Polyline | null {
    const k = `${from[0]},${from[1]}>${fieldId}`;
    let r = this.routes.get(k);
    if (!r) {
      const to = this.fieldPath(fieldId)?.coords[0];
      if (!to) return null;
      r = this.net.route(from, to);
      this.routes.set(k, r);
    }
    return r;
  }

  /** The trip for a new job, or null when there is nowhere to set off from (no farmhouse yet). */
  plan(s: GameState, fieldId: string, contractor: boolean): Trip | null {
    const from = contractor ? this.yard(fieldId) : this.depot(s, fieldId);
    const r = from && this.route(from, fieldId);
    if (!from || !r) return null;
    return { from, hours: TRAVEL.setupHours + r.length / 1000 / TRAVEL.kmPerHour };
  }
}

const cache = new WeakMap<Region, Dispatch>();

/** The dispatcher for a region, built on first use (routing data takes a moment to build). */
export function dispatchFor(region: Region): Dispatch {
  let d = cache.get(region);
  if (!d) {
    d = new Dispatch(region);
    cache.set(region, d);
  }
  return d;
}

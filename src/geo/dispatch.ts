// Where field machines come from and how they get there: contractor yards, your own
// machine depot, and road routes out to each field. Pure geometry; the sim only stores the result.
import { TRAVEL } from '../sim/data';
import type { Farm, Trip } from '../sim/state';
import { buildingDensity } from './density';
import { fieldPath, type FieldPath } from './fieldLanes';
import { frameAt, metresPerDeg, toLocal, toLonLat, type XY } from './local';
import { ringCentre, visualCentre } from './polygon';
import type { Region, RegionBuilding } from './region';
import { insideCircle } from './regions';
import { RoadNet, type Polyline } from './roads';
import { carvedField, driveway } from './farmstead';


/** A driveway's key in the route cache. Driveways are cached, so each one's key is worked out once rather than every frame. */
const driveKeys = new WeakMap<XY[], string>();
function driveKey(drive: XY[]): string {
  let k = driveKeys.get(drive);
  if (k === undefined) driveKeys.set(drive, (k = drive.flat().join(',')));
  return k;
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
 * Contractor yards: the largest rural farmyards on the round map, spread apart.
 * OSM has no tag for "machine contractor", so big sheds in open country stand in for one.
 * The baked buildings reach past the circle; yards out there are left out, so contractors set off from the playable land.
 */
export function contractorYards(buildings: RegionBuilding[], net: RoadNet, center: [number, number], radiusM: number): XY[] {
  const [kx, ky] = metresPerDeg(center[1]);
  const town = buildingDensity(buildings);
  // Centres and areas come baked (`bakeBuildings`), worked out at the centre's latitude as here.
  const items = buildings.map((b) => ({ c: b.centre, area: b.areaM2 }));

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
    const cell = grid.get(k);
    if (cell) cell.push(i);
    else grid.set(k, [i]);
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
    .filter((y) => insideCircle(center, radiusM, y.p))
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
  /** Work routes by the field shape they cover, so a field carved by a farmstead gets its own. */
  private paths = new WeakMap<object, FieldPath>();
  /** Work routes by field shape, then working width. */
  private workPaths = new WeakMap<object, Map<number, FieldPath>>();
  private routes = new Map<string, Polyline>();
  /** Marker spots by the field shape they sit in. */
  private centres = new WeakMap<object, XY>();

  constructor(private region: Region) {
    this.net = new RoadNet(region.roads, region.center[1]);
    this.yards = contractorYards(region.buildings, this.net, region.center, region.radiusM);
  }

  /**
   * The field's work route (cached), round `farm`'s farmstead and driveway when they are on it:
   * the machines work the largest piece of the field that is left.
   */
  fieldPath(fieldId: string, farm?: Readonly<Farm>): FieldPath | null {
    const f = carvedField(this.region, this.net, fieldId, farm)?.main;
    if (!f) return null;
    let p = this.paths.get(f);
    if (!p) this.paths.set(f, (p = fieldPath(f.geometry)));
    return p;
  }

  /**
   * The route a job's machines drive on the map: the field's route in lanes `width` metres apart,
   * the implement's working width, so on the map they work at the speed the sim works them at.
   * Trips are planned to the start of `fieldPath`, so the work starts as near there as it can.
   */
  workPath(fieldId: string, farm: Readonly<Farm> | undefined, width: number): FieldPath | null {
    const f = carvedField(this.region, this.net, fieldId, farm)?.main;
    const base = this.fieldPath(fieldId, farm);
    if (!f || !base) return null;
    // Old jobs may lack a width: they keep the field's own lanes.
    if (!(width > 0)) return base;
    const sp = Math.max(3, width);
    let byWidth = this.workPaths.get(f);
    if (!byWidth) this.workPaths.set(f, (byWidth = new Map()));
    let p = byWidth.get(sp);
    if (!p) byWidth.set(sp, (p = fieldPath(f.geometry, sp, base.coords[0])));
    return p;
  }

  /**
   * Where a field's sign or badge stands: the visual centre of the largest piece left after
   * `farm`'s farmstead, so it sits in the middle of the field even when the field is oddly shaped.
   */
  fieldMarker(fieldId: string, farm?: Readonly<Farm>): XY | null {
    const f = carvedField(this.region, this.net, fieldId, farm)?.main;
    if (!f) return null;
    let c = this.centres.get(f);
    if (!c) {
      const rings = f.geometry.coordinates;
      const [lon0, lat0] = ringCentre(rings[0]);
      const fr = frameAt(lon0, lat0);
      c = toLonLat(fr, visualCentre(rings.map((r) => r.map((p) => toLocal(fr, p)))));
      this.centres.set(f, c);
    }
    return c;
  }

  /** Where the farm keeps its machines: the machine shed nearest the field, else the farmhouse. */
  depot(farm: Readonly<Farm>, fieldId: string): XY | null {
    const to = this.fieldPath(fieldId, farm)?.coords[0];
    if (!to) return null;
    const sheds = farm.buildings.filter((b) => b.type === 'machineShed');
    const pool = sheds.length ? sheds : farm.buildings.filter((b) => b.type === 'farmhouse');
    let best: XY | null = null;
    for (const b of pool) if (!best || this.net.dist([b.lon, b.lat], to) < this.net.dist(best, to)) best = [b.lon, b.lat];
    return best;
  }

  /** The contractor yard nearest the field by road; across a fjord the nearest as the crow flies can be a long way round. */
  yard(fieldId: string, farm?: Readonly<Farm>): XY | null {
    if (!this.fieldPath(fieldId, farm) || !this.yards.length) return null;
    const len = (y: XY) => this.route(y, fieldId, farm)?.length ?? Infinity;
    return this.yards.reduce((a, b) => (len(a) <= len(b) ? a : b));
  }

  /**
   * The road route from `from` to where work starts on `farm`'s field (cached). Machines leaving
   * the farmhouse go down its driveway to the road first.
   */
  route(from: XY, fieldId: string, farm?: Readonly<Farm>): Polyline | null {
    const to = this.fieldPath(fieldId, farm)?.coords[0];
    if (!to) return null;
    const house = farm?.buildings.find((b) => b.type === 'farmhouse' && b.lon === from[0] && b.lat === from[1]);
    const drive = house ? driveway(this.net, house) : null;
    const k = `${from[0]},${from[1]}>${to[0]},${to[1]}${drive ? `|${driveKey(drive)}` : ''}`;
    let r = this.routes.get(k);
    if (!r) {
      r = drive ? this.viaDrive(from, drive, to) : this.net.route(from, to);
      this.routes.set(k, r);
    }
    return r;
  }

  /** From the farmhouse out along its driveway, then by road. */
  private viaDrive(from: XY, drive: XY[], to: XY): Polyline {
    const road = this.net.route(drive[1], to);
    const head = [from, drive[0], drive[1]];
    const coords: XY[] = [...head, ...road.coords.slice(1)];
    const lead = this.net.dist(from, drive[0]) + this.net.dist(drive[0], drive[1]);
    const dist = [0, this.net.dist(from, drive[0]), lead, ...road.dist.slice(1).map((d) => d + lead)];
    return { coords, dist, length: lead + road.length };
  }

  /** The trip for a new job, or null when there is nowhere to set off from (no farmhouse yet). */
  plan(farm: Readonly<Farm>, fieldId: string, contractor: boolean): Trip | null {
    const from = contractor ? this.yard(fieldId, farm) : this.depot(farm, fieldId);
    const r = from && this.route(from, fieldId, farm);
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

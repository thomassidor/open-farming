// The farmstead on the ground: the gravel yard it takes out of its field (round the farmhouse, its courtyard
// and the sides kept for wings), the driveway out to the nearest road, and the farm's fields with
// both carved out, so crops, grazing and field work stay off the yard. Pure geometry, cached.
import * as turf from '@turf/turf';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import type { WingSide } from '../sim/data';
import type { Building, Farm } from '../sim/state';
import { frameAt, rotate, toLocal, toLonLat, type XY } from './local';
import { courtyardFootprint, yardOutline } from './placement';

export { yardOutline };
import type { Region } from './region';
import { ROAD_HALF_WIDTH_M } from './roadKinds';
import type { RoadNet } from './roads';

/** No driveway is laid when the yard is this close to a road already (metres). */
export const DRIVE_MIN_M = 6;
/** How wide a driveway is (metres), for drawing and for the strip it takes out of a field. */
export const DRIVE_WIDTH_M = 4;

/** Where a farmhouse stands, and the sides it keeps for wings. */
export interface HouseSpot {
  lon: number;
  lat: number;
  rotation: number;
  slots?: readonly WingSide[];
}

const key = (h: HouseSpot) => `${h.lon},${h.lat},${h.rotation},${(h.slots ?? []).join('+')}`;

/** The nearest point of a polygon's outline to `p`, worked out in metres around `p`. */
function nearestOnOutline(poly: Polygon, p: XY): { at: XY; dist: number } {
  const fr = frameAt(p[0], p[1]);
  let best: XY = p, bd = Infinity;
  const ring = poly.coordinates[0].map((c) => toLocal(fr, c));
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = [ring[i - 1], ring[i]];
    const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const t = len2 ? Math.max(0, Math.min(1, (-a[0] * (b[0] - a[0]) - a[1] * (b[1] - a[1])) / len2)) : 0;
    const q: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = Math.hypot(q[0], q[1]);
    if (d < bd) [best, bd] = [q, d];
  }
  return { at: toLonLat(fr, best), dist: bd };
}

const drives = new WeakMap<RoadNet, Map<string, XY[] | null>>();

/**
 * The driveway from a farmstead to the nearest road: a straight track from the edge of its yard to
 * the closest point on a drivable road, or null when the yard already sits by a road.
 */
export function driveway(net: RoadNet, house: HouseSpot): XY[] | null {
  let cache = drives.get(net);
  if (!cache) drives.set(net, (cache = new Map()));
  const k = key(house);
  if (!cache.has(k)) cache.set(k, layDriveway(net, house));
  return cache.get(k)!;
}

/** Work out a driveway afresh (`driveway` caches it): for the placement preview, which moves with the mouse. */
export function layDriveway(net: RoadNet, house: HouseSpot): XY[] | null {
  // Head for the road nearest the courtyard, then start from the edge of the yard facing it.
  const middle = turf.centroid(courtyardFootprint(house)).geometry.coordinates as XY;
  const road = net.closestPoint(middle);
  const edge = nearestOnOutline(yardOutline(house), road.at);
  return road.dist === Infinity || edge.dist < DRIVE_MIN_M ? null : [edge.at, road.at];
}

/**
 * A driveway as drawn: stopping at the edge of the road rather than its centreline, so the gravel
 * doesn't run out over the tarmac. Machines still drive the whole of it.
 */
export function drivewayLine(net: RoadNet, drive: XY[]): XY[] {
  const [from, to] = drive;
  const kind = net.closestPoint(to).kind;
  const len = net.dist(from, to);
  // Keep at least a metre of track, in case the yard sits right by the road.
  const cut = Math.min(kind ? ROAD_HALF_WIDTH_M[kind] : 0, len - 1);
  if (!(cut > 0)) return drive;
  const t = 1 - cut / len;
  return [from, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]];
}

/** What a farmstead takes out of the fields: its yard, and a strip for its driveway. */
export function farmsteadCut(net: RoadNet, house: HouseSpot): Polygon[] {
  const out = [yardOutline(house)];
  const drive = driveway(net, house);
  if (drive) {
    // A rectangle along the drive, half its width either side, in metres around its start.
    const fr = frameAt(drive[0][0], drive[0][1]);
    const [x, y] = toLocal(fr, drive[1]);
    const len = Math.hypot(x, y);
    const a = Math.atan2(y, x);
    const h = DRIVE_WIDTH_M / 2;
    const corners: XY[] = ([[0, -h], [len, -h], [len, h], [0, h]] as XY[]).map((c) => toLonLat(fr, rotate(c, a)));
    out.push({ type: 'Polygon', coordinates: [[...corners, corners[0]]] });
  }
  return out;
}

/** A field with the farm's farmstead carved out: the whole of what is left, and its largest piece. */
export interface CarvedField {
  shape: Feature<Polygon | MultiPolygon>;
  /** The largest piece, for work routes and grazing, which need one polygon. */
  main: Feature<Polygon>;
}

const carved = new WeakMap<Region, Map<string, CarvedField>>();

/** The farmhouse of a farm, if it has one. */
const houseOf = (farm: Readonly<Farm> | undefined): Building | undefined => farm?.buildings.find((b) => b.type === 'farmhouse');

/**
 * A field as it is farmed: the region's shape, less the farm's farmstead plot and driveway where
 * they cross it. Fields away from the farmstead are the region's shape as it is.
 */
export function carvedField(region: Region, net: RoadNet, fieldId: string, farm?: Readonly<Farm>): CarvedField | null {
  const f = region.feature.get(fieldId);
  if (!f) return null;
  const house = houseOf(farm);
  const k = `${fieldId}|${house ? key(house) : ''}`;
  let cache = carved.get(region);
  if (!cache) carved.set(region, (cache = new Map()));
  let c = cache.get(k);
  if (!c) {
    c = { shape: f, main: f };
    if (house) {
      const box = turf.bbox(f);
      const cuts = farmsteadCut(net, house).filter((p) => {
        const b = turf.bbox(p);
        return !(b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3]);
      });
      if (cuts.length) {
        const left = turf.difference(turf.featureCollection([f, ...cuts.map((p) => turf.feature(p))]));
        if (left) {
          const g = left.geometry;
          const pieces = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
          const biggest = pieces.reduce((a, b) => (turf.area(turf.polygon(b)) > turf.area(turf.polygon(a)) ? b : a));
          c = { shape: { ...left, properties: f.properties }, main: { type: 'Feature', geometry: { type: 'Polygon', coordinates: biggest }, properties: f.properties } };
        }
      }
    }
    cache.set(k, c);
  }
  return c;
}

const yards = new WeakMap<Region, Map<string, Feature<Polygon | MultiPolygon> | null>>();

/** A farmstead's gravel yard as drawn: its outline, kept within the farmhouse's field (cached). */
export function yardShape(region: Region, house: HouseSpot & { fieldId: string }): Feature<Polygon | MultiPolygon> | null {
  let cache = yards.get(region);
  if (!cache) yards.set(region, (cache = new Map()));
  const k = `${house.fieldId}|${key(house)}`;
  if (!cache.has(k)) {
    const field = region.feature.get(house.fieldId);
    const yard = turf.feature(yardOutline(house));
    cache.set(k, field ? turf.intersect(turf.featureCollection([yard, field])) : yard);
  }
  return cache.get(k)!;
}

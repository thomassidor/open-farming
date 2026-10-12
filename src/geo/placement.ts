import * as turf from '@turf/turf';
import type { Feature, MultiLineString, Polygon } from 'geojson';
import { BUILDINGS, COURTYARD, WING_SIDES, WING_SIZE, WING_SLOTS, type BuildingType, type WingSide } from '../sim/data';
import type { Building } from '../sim/state';
import { frameAt, rotate, toLonLat, type XY } from './local';
import type { Region } from './region';

/** Where something stands: centre lon/lat and rotation (degrees, anti-clockwise). */
interface Spot {
  lon: number;
  lat: number;
  rotation: number;
}

/** A `w` × `h` metre rectangle centred `at` metres from a spot, in the spot's turned frame. */
function rect(spot: Spot, w: number, h: number, at: XY = [0, 0]): Polygon {
  const fr = frameAt(spot.lon, spot.lat);
  const a = (spot.rotation * Math.PI) / 180;
  const corners: XY[] = [
    [at[0] - w / 2, at[1] - h / 2],
    [at[0] + w / 2, at[1] - h / 2],
    [at[0] + w / 2, at[1] + h / 2],
    [at[0] - w / 2, at[1] + h / 2],
  ].map((p) => toLonLat(fr, rotate(p as XY, a)));
  return { type: 'Polygon', coordinates: [[...corners, corners[0]]] };
}

/** Rectangle footprint for a building centred at lon/lat, rotated `rotationDeg` counter-clockwise. */
export function footprint(type: BuildingType, lon: number, lat: number, rotationDeg: number): Polygon {
  const [w, h] = BUILDINGS[type].size;
  return rect({ lon, lat, rotation: rotationDeg }, w, h);
}

export function buildingFootprint(b: Building): Polygon {
  return footprint(b.type, b.lon, b.lat, b.rotation);
}

/** The gravel courtyard in front of a farmhouse standing at `house`. */
export function courtyardFootprint(house: Spot): Polygon {
  return rect(house, COURTYARD.w, COURTYARD.h, [COURTYARD.x, COURTYARD.y]);
}

/** Where the wing on `side` stands by a farmhouse at `house`: its centre and rotation. */
export function wingSpot(house: Spot, side: WingSide): Spot {
  const slot = WING_SLOTS[side];
  const [lon, lat] = toLonLat(frameAt(house.lon, house.lat), rotate([slot.x, slot.y], (house.rotation * Math.PI) / 180));
  return { lon, lat, rotation: house.rotation + slot.turn };
}

/** The footprint of a wing on `side` of a farmhouse at `house`. */
export function wingFootprint(house: Spot, side: WingSide): Polygon {
  const s = wingSpot(house, side);
  return rect(s, WING_SIZE[0], WING_SIZE[1]);
}

/** What a building's footprint may not touch: the farm's buildings, and its farmhouse's courtyard and the sides kept for wings. */
function obstacles(existing: Building[]): Polygon[] {
  return existing.flatMap((b) =>
    b.type === 'farmhouse' ? [buildingFootprint(b), courtyardFootprint(b), ...(b.slots ?? []).map((side) => wingFootprint(b, side))] : [buildingFootprint(b)],
  );
}

/** Why a shape can't stand in a field: it must lie inside it, clear of `others` and of the roads. */
function shapeError(region: Region, field: Feature<Polygon>, shape: Polygon, others: Polygon[], what: string): string | null {
  const fp = turf.feature(shape);
  if (!turf.booleanWithin(fp, field)) return `The ${what} must fit inside the field.`;
  for (const o of others) if (turf.booleanIntersects(fp, turf.feature(o))) return 'Too close to another building.';
  const box = turf.bbox(fp);
  for (const r of region.roads.features) {
    const rb = r.bbox ?? turf.bbox(r); // precomputed by loadRegion
    if (rb[2] < box[0] || rb[0] > box[2] || rb[3] < box[1] || rb[1] > box[3]) continue;
    if (turf.booleanIntersects(fp, r)) return 'You cannot build on a road.';
  }
  return null;
}

/**
 * Returns the owned field id the footprint fits in, or an error message. A farmhouse brings its
 * courtyard, and the `wings` it already has when it is moved: they must all fit too.
 *
 * The map's placement mode runs this to colour the ghost, and `apply` runs it again for every
 * placeBuilding or moveBuilding command, through `regionContext` (`geo/context.ts`). `existing`
 * leaves out the building being moved, and a moved farmhouse's wings.
 */
export function validatePlacement(
  region: Region,
  ownedFieldIds: string[],
  existing: Building[],
  type: BuildingType,
  lon: number,
  lat: number,
  rotationDeg: number,
  wings: WingSide[] = [],
): { fieldId: string } | { error: string } {
  const pt = turf.point([lon, lat]);
  const fieldId = ownedFieldIds.find((id) => {
    const f = region.feature.get(id);
    return f && turf.booleanPointInPolygon(pt, f);
  });
  if (!fieldId) return { error: 'Build on a field you own.' };
  const field = region.feature.get(fieldId)!;
  const others = obstacles(existing);
  const spot = { lon, lat, rotation: rotationDeg };
  const error =
    shapeError(region, field, footprint(type, lon, lat, rotationDeg), others, 'building') ??
    (type === 'farmhouse' ? shapeError(region, field, courtyardFootprint(spot), others, 'courtyard') : null) ??
    (type === 'farmhouse' ? wings.map((side) => shapeError(region, field, wingFootprint(spot, side), others, 'wings')).find((e) => e) : null);
  return error ? { error } : { fieldId };
}

/**
 * Where a wing on `side` of `house` stands, or why it can't: inside the farmhouse's field, clear
 * of the roads and of every building but the farmhouse and its other wings, which it joins onto.
 */
export function validateWing(region: Region, existing: Building[], house: Building, side: WingSide): Spot | { error: string } {
  const field = region.feature.get(house.fieldId);
  if (!field) return { error: 'Build on a field you own.' };
  const others = obstacles(existing.filter((b) => b.id !== house.id && !b.wing));
  const error = shapeError(region, field, wingFootprint(house, side), others, 'wing');
  return error ? { error: error === 'The wing must fit inside the field.' ? 'No room on that side: the wing would reach past the field.' : error } : wingSpot(house, side);
}

/**
 * A field's outline drawn `insetM` metres inside its edge, as lines: where a shelterbelt grows. Null
 * if the field is too narrow to draw it inside.
 */
export function insetOutline(field: Feature<Polygon>, insetM: number): MultiLineString | null {
  const inner = turf.buffer(field, -insetM, { units: 'meters' });
  if (!inner) return null;
  const g = inner.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.length ? { type: 'MultiLineString', coordinates: polys.flat() } : null;
}

/**
 * The sides of a farmhouse at `house` (in `fieldId`) with room for a wing: inside the field and
 * clear of roads and of `existing`, which leaves out the farmhouse itself. These sides are kept
 * for wings, so nothing else is built there.
 */
export function wingRoom(region: Region, existing: Building[], house: { fieldId: string; lon: number; lat: number; rotation: number }): WingSide[] {
  const h: Building = { id: 'new-farmhouse', type: 'farmhouse', ...house };
  return WING_SIDES.filter((side) => !('error' in validateWing(region, existing, h, side)));
}

/** Random point inside a polygon (rejection sampling with a supplied RNG). */
export function randomPointIn(poly: Feature<Polygon>, rnd: () => number): XY {
  const [w, s, e, n] = turf.bbox(poly);
  for (let i = 0; i < 60; i++) {
    const p: XY = [w + (e - w) * rnd(), s + (n - s) * rnd()];
    if (turf.booleanPointInPolygon(p, poly)) return p;
  }
  const c = turf.pointOnFeature(poly).geometry.coordinates;
  return [c[0], c[1]];
}

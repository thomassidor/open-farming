import * as turf from '@turf/turf';
import type { Feature, Polygon } from 'geojson';
import { BUILDINGS, type BuildingType } from '../sim/data';
import type { Building } from '../sim/state';
import { frameAt, rotate, toLonLat, type XY } from './local';
import type { Region } from './region';

/** Rectangle footprint for a building centred at lon/lat, rotated `rotationDeg` counter-clockwise. */
export function footprint(type: BuildingType, lon: number, lat: number, rotationDeg: number): Polygon {
  const [w, h] = BUILDINGS[type].size;
  const fr = frameAt(lon, lat);
  const a = (rotationDeg * Math.PI) / 180;
  const corners: XY[] = [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map((p) => toLonLat(fr, rotate(p as XY, a)));
  return { type: 'Polygon', coordinates: [[...corners, corners[0]]] };
}

export function buildingFootprint(b: Building): Polygon {
  return footprint(b.type, b.lon, b.lat, b.rotation);
}

/**
 * Returns the owned field id the footprint fits in, or an error message.
 *
 * The sim has no geometry, so `placeBuilding` and `moveBuilding` trust their caller: the map's
 * placement mode (`map/interaction.ts`) runs this check and only reports spots that pass it.
 * Any other way of placing a building must call this first.
 */
export function validatePlacement(
  region: Region,
  ownedFieldIds: string[],
  existing: Building[],
  type: BuildingType,
  lon: number,
  lat: number,
  rotationDeg: number,
): { fieldId: string } | { error: string } {
  const fp = turf.feature(footprint(type, lon, lat, rotationDeg));
  const pt = turf.point([lon, lat]);
  const fieldId = ownedFieldIds.find((id) => {
    const f = region.feature.get(id);
    return f && turf.booleanPointInPolygon(pt, f);
  });
  if (!fieldId) return { error: 'Build on a field you own.' };
  const field = region.feature.get(fieldId)!;
  if (!turf.booleanWithin(fp, field)) return { error: 'The building must fit inside the field.' };
  for (const b of existing) {
    if (turf.booleanIntersects(fp, turf.feature(buildingFootprint(b)))) return { error: 'Too close to another building.' };
  }
  const box = turf.bbox(fp);
  for (const r of region.roads.features) {
    const rb = r.bbox ?? turf.bbox(r); // precomputed by loadRegion
    if (rb[2] < box[0] || rb[0] > box[2] || rb[3] < box[1] || rb[1] > box[3]) continue;
    if (turf.booleanIntersects(fp, r)) return { error: 'You cannot build on a road.' };
  }
  return { fieldId };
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

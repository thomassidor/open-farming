// The land beyond the round map, dimmed so the playable area reads at a glance.
import * as turf from '@turf/turf';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import type { Region } from '../geo/region';
import { metresPerDeg } from '../geo/local';
import { insideCircle } from '../geo/regions';

/** Opacity of the dim during play, and while choosing a home field. */
export const OUTSIDE_DIM = { play: 0.35, picking: 0.6 };

const STEPS = 96;
/**
 * Fields reaching past this are joined to the hole: the 96-gon's edges cut up to
 * R·(1 − cos(π/96)) ≈ 1.9 m inside the radius, and a field there must not be dimmed.
 */
const BORDER_SLACK_M = 3;

/** Masks already built, by region id: the union takes a noticeable moment and the result only depends on baked data. */
const masks = new Map<string, Feature<Polygon | MultiPolygon>>();

/**
 * A world-sized polygon with the playable land as its hole: the circle, joined with the border
 * fields that reach past it, so the dim never cuts through a field.
 */
export function outsideMask(region: Region): Feature<Polygon | MultiPolygon> {
  let mask = masks.get(region.id);
  if (!mask) {
    mask = buildMask(region);
    masks.set(region.id, mask);
  }
  return mask;
}

function buildMask(region: Region): Feature<Polygon | MultiPolygon> {
  const { center, radiusM } = region;
  const circle = circlePolygon(center, radiusM);
  const inner = radiusM - BORDER_SLACK_M;
  const border = region.fields.features.filter((f) => f.geometry.coordinates[0].some((c) => !insideCircle(center, inner, c)));
  const land = border.length ? (turf.union(turf.featureCollection([circle, ...border])) ?? circle) : circle;
  const world = turf.polygon([
    [
      [-180, -85],
      [180, -85],
      [180, 85],
      [-180, 85],
      [-180, -85],
    ],
  ]);
  return turf.difference(turf.featureCollection([world, land])) ?? world;
}

/** The round map as a polygon, in the same flat projection as insideCircle, so the hole and the rules agree. */
function circlePolygon([lon, lat]: [number, number], radiusM: number): Feature<Polygon> {
  const [kx, ky] = metresPerDeg(lat);
  const ring: number[][] = [];
  for (let i = 0; i < STEPS; i++) {
    const a = (i / STEPS) * 2 * Math.PI;
    ring.push([lon + (radiusM * Math.cos(a)) / kx, lat + (radiusM * Math.sin(a)) / ky]);
  }
  ring.push(ring[0]);
  return turf.polygon([ring]);
}

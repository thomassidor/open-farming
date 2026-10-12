// The land beyond the round map, dimmed so the playable area reads at a glance.
import * as turf from '@turf/turf';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import type { Region } from '../geo/region';
import { insideCircle } from '../geo/regions';

/** Opacity of the dim during play, and while choosing a home field. */
export const OUTSIDE_DIM = { play: 0.35, picking: 0.6 };

/**
 * A world-sized polygon with the playable land as its hole: the circle, joined with the border
 * fields that reach past it, so the dim never cuts through a field.
 */
export function outsideMask(region: Region): Feature<Polygon | MultiPolygon> {
  const { center, radiusM } = region;
  const circle = turf.circle(center, radiusM / 1000, { steps: 96, units: 'kilometers' });
  const border = region.fields.features.filter((f) => f.geometry.coordinates[0].some((c) => !insideCircle(center, radiusM, c)));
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

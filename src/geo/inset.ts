// Hedge outlines: a polygon buffer, which brings a large geometry library (jsts) with it. Only the
// map's hedges use it, so MapView loads this module when the first hedge is drawn rather than
// with the page.
import * as turf from '@turf/turf';
import type { Feature, MultiLineString, Polygon } from 'geojson';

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

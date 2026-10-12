import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson';
import type { FieldInfo } from '../sim/state';

export interface FieldProps {
  id: string;
  ha: number;
  soil: number;
  realCrop: string;
}

export interface RegionData {
  id: string;
  name: string;
  /** `[w, s, e, n]` around everything kept: the circle and the border fields that reach past it. */
  bbox: [number, number, number, number];
  center: [number, number];
  /** Radius of the round map around `center`; a field is in it when a point inside it is. */
  radiusM: number;
  attribution: string;
  fields: FeatureCollection<Polygon, FieldProps>;
  roads: FeatureCollection<LineString, { kind: string; name: string | null }>;
  buildings: FeatureCollection<Polygon>;
  water: FeatureCollection<Polygon>;
  woods: FeatureCollection<Polygon>;
}

export interface Region extends RegionData {
  info: Map<string, FieldInfo>;
  feature: Map<string, Feature<Polygon, FieldProps>>;
}

export async function loadRegion(id: string): Promise<Region> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/regions/${id}.json`);
  if (!res.ok) throw new Error(`Could not load region ${id} (${res.status})`);
  return regionFromData(await res.json());
}

/** A region from its baked data: field facts and shapes by id, and road bounding boxes. Takes over `data`. */
export function regionFromData(data: RegionData): Region {
  // Bounding boxes up front, so placement checks can skip far-away roads without writing to shared data.
  for (const r of data.roads.features) r.bbox = turf.bbox(r);
  const info = new Map<string, FieldInfo>();
  const feature = new Map<string, Feature<Polygon, FieldProps>>();
  for (const f of data.fields.features) {
    const p = f.properties;
    feature.set(p.id, f);
    info.set(p.id, {
      id: p.id,
      ha: p.ha,
      soil: p.soil,
      realCrop: p.realCrop,
      perimeterM: turf.length(turf.polygonToLine(f) as Feature<LineString>, { units: 'meters' }),
    });
  }
  return { ...data, info, feature };
}

const waterCache = new WeakMap<Region, Map<string, boolean>>();

/**
 * Whether natural water (a pond or lake from OSM) lies on or touches a field, so animals there can
 * drink. Worked out when a field is asked about and cached, as testing every field at load is slow.
 */
export function fieldHasWater(region: Region, fieldId: string): boolean {
  let cache = waterCache.get(region);
  if (!cache) waterCache.set(region, (cache = new Map()));
  let hit = cache.get(fieldId);
  if (hit === undefined) {
    const f = region.feature.get(fieldId);
    hit = false;
    if (f) {
      const [w, s, e, n] = turf.bbox(f);
      for (const pond of region.water.features) {
        const b = (pond.bbox ??= turf.bbox(pond));
        if (b[2] < w || b[0] > e || b[3] < s || b[1] > n) continue;
        if (turf.booleanIntersects(f, pond)) {
          hit = true;
          break;
        }
      }
    }
    cache.set(fieldId, hit);
  }
  return hit;
}

/** Numeric feature id used for MapLibre feature-state. */
export function numericId(fieldId: string): number {
  return Number(fieldId.slice(1));
}

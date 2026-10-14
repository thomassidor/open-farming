import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson';
import type { FieldInfo } from '../sim/state';
import { metresPerDeg, type XY } from './local';
import { ringArea, ringCentre } from './polygon';
import { decodeSea, type SeaFile, type SeaMask } from './sea';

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
  buildings: RegionBuilding[];
  water: FeatureCollection<Polygon>;
  woods: FeatureCollection<Polygon>;
  /** The sea (`scripts/sea.ts`); missing in files baked before it and where there is none. */
  sea?: SeaFile;
}

/**
 * A building from OpenStreetMap, as the game uses it: where its outline starts (the density grid
 * counts that point), its centre and its floor area in m² (worked out at the region's centre
 * latitude). Their outlines are never drawn, so the bake keeps only these.
 */
export interface RegionBuilding {
  first: XY;
  centre: XY;
  areaM2: number;
}

/** A building as baked: `[firstLon, firstLat, centreLon, centreLat, areaM2]`. */
export type BakedBuilding = [number, number, number, number, number];

/** A region file as fetched: buildings baked as tuples, or as outlines in files from before that. */
export type RegionFile = Omit<RegionData, 'buildings'> & { buildings: BakedBuilding[] | FeatureCollection<Polygon> };

export interface Region extends Omit<RegionData, 'sea'> {
  /** The sea, decoded, or null without any. */
  sea: SeaMask | null;
  info: Map<string, FieldInfo>;
  feature: Map<string, Feature<Polygon, FieldProps>>;
}

/** What the game keeps of each building outline (see `RegionBuilding`), for the bake. */
export function bakeBuildings(outlines: Feature<Polygon>[], center: [number, number]): BakedBuilding[] {
  const [kx, ky] = metresPerDeg(center[1]);
  return outlines.map((b) => {
    const ring = b.geometry.coordinates[0];
    const c = ringCentre(ring);
    return [ring[0][0], ring[0][1], c[0], c[1], ringArea(ring, kx, ky, c)];
  });
}

/** Where region `id`'s baked data is served (the page and the game host's worker both fetch it). */
export function regionUrl(id: string): string {
  return new URL(`${import.meta.env.BASE_URL}data/regions/${id}.json`, location.href).href;
}

/**
 * Start downloading a region's data without waiting for it, while the start screen shows that
 * place, so starting a farm there finds it in the browser's cache.
 */
export function prefetchRegion(id: string) {
  void fetch(regionUrl(id), { priority: 'low' } as RequestInit).catch(() => {});
}

export async function loadRegion(id: string): Promise<Region> {
  const res = await fetch(regionUrl(id));
  if (!res.ok) throw new Error(`Could not load region ${id} (${res.status})`);
  return regionFromData(await res.json());
}

/** A region from its baked data: field facts and shapes by id, and road bounding boxes. Takes over `data`. */
export function regionFromData(file: RegionFile): Region {
  const baked = Array.isArray(file.buildings) ? file.buildings : bakeBuildings(file.buildings.features, file.center);
  const buildings = baked.map(([x0, y0, cx, cy, areaM2]): RegionBuilding => ({ first: [x0, y0], centre: [cx, cy], areaM2 }));
  const data: RegionData = { ...file, buildings };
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
  return { ...data, sea: decodeSea(file.sea), info, feature };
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

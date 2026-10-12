import { metresPerDeg } from './local';

export interface RegionDef {
  id: string;
  name: string;
  /** Where in Denmark it is, for the start screen. */
  area: string;
  /** Middle of the round map, [lon, lat]. */
  center: [number, number];
  /** Radius of the round map; a field is in it when a point inside the field is within this distance. */
  radiusM: number;
}

/** 50% more land than the old 5 × 5 km boxes: π·r² ≈ 37.5 km². */
export const REGION_RADIUS_M = 3450;

// Coastal villages sit off-centre so the circle covers farmland, not sea.
export const REGIONS: Record<string, RegionDef> = {
  'village-a': { id: 'village-a', name: 'Village A', area: 'Zealand', center: [9.92, 55.26], radiusM: REGION_RADIUS_M },
  village-b: { id: 'village-b', name: 'Village B', area: 'Zealand', center: [10.18, 55.305], radiusM: REGION_RADIUS_M },
  'toroe-huse': { id: 'toroe-huse', name: 'Torø Huse', area: 'Near Assens, Funen', center: [9.925, 55.255], radiusM: REGION_RADIUS_M },
  'village-c': { id: 'village-c', name: 'Village C', area: 'West Jutland', center: [9.355, 56.32], radiusM: REGION_RADIUS_M },
  oesterlars: { id: 'oesterlars', name: 'Østerlars', area: 'Bornholm', center: [14.967, 55.1645], radiusM: REGION_RADIUS_M },
};

export const DEFAULT_REGION = 'village-a';

/** The square `[w, s, e, n]` around a circle, widened by `marginM` on every side. */
export function circleBbox([lon, lat]: [number, number], radiusM: number, marginM = 0): [number, number, number, number] {
  const [kx, ky] = metresPerDeg(lat);
  const dx = (radiusM + marginM) / kx, dy = (radiusM + marginM) / ky;
  return [lon - dx, lat - dy, lon + dx, lat + dy];
}

/** Whether `[lon, lat]` lies within `radiusM` of `center`. */
export function insideCircle(center: [number, number], radiusM: number, [lon, lat]: number[]): boolean {
  const [kx, ky] = metresPerDeg(center[1]);
  return Math.hypot((lon - center[0]) * kx, (lat - center[1]) * ky) <= radiusM;
}

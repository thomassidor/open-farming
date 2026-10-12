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
  'kirke-hyllinge': { id: 'kirke-hyllinge', name: 'Kirke Hyllinge', area: 'Hornsherred, Zealand', center: [11.88, 55.705], radiusM: REGION_RADIUS_M },
  jyllinge: { id: 'jyllinge', name: 'Jyllinge', area: 'Roskilde Fjord, Zealand', center: [12.14, 55.75], radiusM: REGION_RADIUS_M },
  'toroe-huse': { id: 'toroe-huse', name: 'Torø Huse', area: 'Near Assens, Funen', center: [9.925, 55.255], radiusM: REGION_RADIUS_M },
  'morup-moelle': { id: 'morup-moelle', name: 'Morup Mølle', area: 'Near Lemvig, West Jutland', center: [8.355, 56.82], radiusM: REGION_RADIUS_M },
  oesterlars: { id: 'oesterlars', name: 'Østerlars', area: 'Bornholm', center: [14.967, 55.1645], radiusM: REGION_RADIUS_M },
};

export const DEFAULT_REGION = 'kirke-hyllinge';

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

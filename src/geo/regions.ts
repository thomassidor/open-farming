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
  // Eskebjerg's circle is larger, so it reaches Sejerø Bugt to the north-west.
  eskebjerg: { id: 'eskebjerg', name: 'Eskebjerg', area: 'Near Kalundborg, Zealand', center: [11.29, 55.713], radiusM: 4500 },
  'noerre-rubjerg': { id: 'noerre-rubjerg', name: 'Nørre Rubjerg', area: 'Near Lønstrup, North Jutland', center: [9.803, 57.433], radiusM: REGION_RADIUS_M },
  hejsager: { id: 'hejsager', name: 'Hejsager', area: 'Near Haderslev, South Jutland', center: [9.58, 55.215], radiusM: REGION_RADIUS_M },
  'toroe-huse': { id: 'toroe-huse', name: 'Torø Huse', area: 'Near Assens, Funen', center: [9.925, 55.255], radiusM: REGION_RADIUS_M },
  roloekke: { id: 'roloekke', name: 'Roløkke', area: 'Near Nakskov, Lolland', center: [11.1189, 54.9156], radiusM: REGION_RADIUS_M },
  oesterlars: { id: 'oesterlars', name: 'Østerlars', area: 'Bornholm', center: [14.967, 55.1645], radiusM: REGION_RADIUS_M },
};

export const DEFAULT_REGION = 'toroe-huse';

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

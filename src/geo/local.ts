// A tiny local tangent-plane projection: good enough for field-sized geometry.

export type XY = [number, number];

export interface LocalFrame {
  lon0: number;
  lat0: number;
  kx: number;
  ky: number;
}

/** Metres per degree of longitude and latitude at latitude `lat` (spherical, fine at field scale). */
export function metresPerDeg(lat: number): [number, number] {
  return [Math.cos((lat * Math.PI) / 180) * 111_320, 110_540];
}

export function frameAt(lon0: number, lat0: number): LocalFrame {
  const [kx, ky] = metresPerDeg(lat0);
  return { lon0, lat0, kx, ky };
}

export function toLocal(fr: LocalFrame, [lon, lat]: number[]): XY {
  return [(lon - fr.lon0) * fr.kx, (lat - fr.lat0) * fr.ky];
}

export function toLonLat(fr: LocalFrame, [x, y]: XY): XY {
  return [fr.lon0 + x / fr.kx, fr.lat0 + y / fr.ky];
}

export function rotate([x, y]: XY, a: number): XY {
  const c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

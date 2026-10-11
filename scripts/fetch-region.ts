/**
 * Bakes real-world data for a region into a static JSON file the game loads at runtime.
 *
 *   npx tsx scripts/fetch-region.ts [regionId]
 *
 * Sources:
 *  - Field polygons: Landbrugsstyrelsen "Marker" (open WFS at geodata.fvm.dk)
 *  - Roads, buildings, water, woods: OpenStreetMap via Overpass
 *
 * Only geometry, area and crop type are kept — owner identifiers (CVR, journal no.) are dropped.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, Polygon, LineString } from 'geojson';
import { REGIONS } from '../src/geo/regions';

const regionId = process.argv[2] ?? 'kirke-hyllinge';
const region = REGIONS[regionId];
if (!region) throw new Error(`Unknown region ${regionId}`);
const [w, s, e, n] = region.bbox;

const MARKER_LAYER = 'Marker:Marker_2026';
const OVERPASS = 'https://overpass-api.de/api/interpreter';

async function fetchJson(url: string, init?: RequestInit): Promise<any> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, init);
    if (res.ok) return JSON.parse(decode(new Uint8Array(await res.arrayBuffer())));
    console.warn(`  ${res.status} from ${url.slice(0, 60)}… (attempt ${attempt})`);
    await new Promise((r) => setTimeout(r, 5000 * attempt));
  }
  throw new Error(`Failed to fetch ${url}`);
}

/** geodata.fvm.dk serves Latin-1 despite claiming UTF-8; fall back when bytes aren't valid UTF-8. */
function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Small deterministic hash → [0,1) so soil quality is stable across re-bakes. */
function hash01(x: number, y: number): number {
  let h = Math.imul(Math.floor(x * 1e5), 374761393) ^ Math.imul(Math.floor(y * 1e5), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise so neighbouring fields have similar soil. */
function soilNoise(lon: number, lat: number): number {
  const scale = 120; // ~ cells per degree
  const gx = lon * scale, gy = lat * scale * 1.8;
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const fx = gx - x0, fy = gy - y0;
  const sm = (t: number) => t * t * (3 - 2 * t);
  const a = hash01(x0, y0), b = hash01(x0 + 1, y0), c = hash01(x0, y0 + 1), d = hash01(x0 + 1, y0 + 1);
  const top = a + (b - a) * sm(fx), bot = c + (d - c) * sm(fx);
  return top + (bot - top) * sm(fy);
}

function polygonsOf(f: Feature): Feature<Polygon>[] {
  const g = f.geometry;
  if (!g) return [];
  if (g.type === 'Polygon') return [turf.polygon(g.coordinates)];
  if (g.type === 'MultiPolygon') return g.coordinates.map((c) => turf.polygon(c));
  return [];
}

async function fetchFields(): Promise<Feature<Polygon>[]> {
  const url =
    `https://geodata.fvm.dk/geoserver/ows?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=${MARKER_LAYER}&outputFormat=application/json&srsName=EPSG:4326` +
    `&bbox=${s},${w},${n},${e},urn:ogc:def:crs:EPSG::4326`;
  console.log('Fetching fields…');
  const fc: FeatureCollection = await fetchJson(url);
  const box = turf.bboxPolygon(region.bbox);
  const out: Feature<Polygon>[] = [];
  let i = 0;
  for (const f of fc.features) {
    for (const poly of polygonsOf(f)) {
      const clipped = turf.intersect(turf.featureCollection([poly, box]));
      if (!clipped) continue;
      for (const p of polygonsOf(clipped)) {
        const simple = turf.simplify(p, { tolerance: 0.000008, highQuality: true });
        const ha = turf.area(simple) / 10_000;
        if (ha < 0.3) continue; // skip slivers
        const [cx, cy] = turf.centroid(simple).geometry.coordinates;
        const soil = Math.round((0.45 + 0.55 * soilNoise(cx, cy)) * 100) / 100;
        out.push({
          type: 'Feature',
          id: i,
          geometry: roundCoords(simple.geometry),
          properties: {
            id: `f${i++}`,
            ha: Math.round(ha * 100) / 100,
            soil,
            realCrop: (f.properties as any)?.Afgroede ?? '',
          },
        });
      }
    }
  }
  console.log(`  ${out.length} fields`);
  return out;
}

function roundCoords<T extends Polygon | LineString>(g: T): T {
  const r = (v: number) => Math.round(v * 1e7) / 1e7;
  const map = (c: any): any => (typeof c[0] === 'number' ? [r(c[0]), r(c[1])] : c.map(map));
  return { ...g, coordinates: map(g.coordinates) };
}

async function fetchOsm() {
  const q = `[out:json][timeout:90];
(
  way["highway"](${s},${w},${n},${e});
  way["building"](${s},${w},${n},${e});
  way["natural"="water"](${s},${w},${n},${e});
  way["landuse"="forest"](${s},${w},${n},${e});
  way["natural"="wood"](${s},${w},${n},${e});
);
out geom;`;
  console.log('Fetching OSM…');
  const data = await fetchJson(OVERPASS, {
    method: 'POST',
    body: 'data=' + encodeURIComponent(q),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'open-farming/0.1' },
  });
  const roads: Feature<LineString>[] = [];
  const buildings: Feature<Polygon>[] = [];
  const water: Feature<Polygon>[] = [];
  const woods: Feature<Polygon>[] = [];
  for (const el of data.elements) {
    if (el.type !== 'way' || !el.geometry) continue;
    const coords = el.geometry.map((p: any) => [p.lon, p.lat]);
    const t = el.tags ?? {};
    const closed = coords.length > 3 && coords[0][0] === coords.at(-1)[0] && coords[0][1] === coords.at(-1)[1];
    if (t.highway) {
      roads.push({
        type: 'Feature',
        geometry: roundCoords({ type: 'LineString', coordinates: coords }),
        properties: { kind: roadKind(t.highway), name: t.name ?? null },
      });
    } else if (closed) {
      const f: Feature<Polygon> = {
        type: 'Feature',
        geometry: roundCoords({ type: 'Polygon', coordinates: [coords] }),
        properties: {},
      };
      if (t.building) buildings.push(f);
      else if (t.natural === 'water') water.push(f);
      else woods.push(f);
    }
  }
  console.log(`  ${roads.length} roads, ${buildings.length} buildings, ${water.length} water, ${woods.length} woods`);
  return { roads, buildings, water, woods };
}

function roadKind(h: string): string {
  if (['motorway', 'trunk', 'primary', 'secondary'].includes(h)) return 'major';
  if (['tertiary', 'unclassified', 'residential', 'living_street'].includes(h)) return 'minor';
  if (['track', 'service'].includes(h)) return 'track';
  return 'path';
}

const fields = await fetchFields();
const osm = await fetchOsm();
const out = {
  id: regionId,
  name: region.name,
  bbox: region.bbox,
  center: region.center,
  generated: new Date().toISOString(),
  attribution: 'Marker © Landbrugsstyrelsen · © OpenStreetMap contributors',
  fields: turf.featureCollection(fields),
  roads: turf.featureCollection(osm.roads),
  buildings: turf.featureCollection(osm.buildings),
  water: turf.featureCollection(osm.water),
  woods: turf.featureCollection(osm.woods),
};
mkdirSync('public/data/regions', { recursive: true });
const path = `public/data/regions/${regionId}.json`;
writeFileSync(path, JSON.stringify(out));
console.log(`Wrote ${path}`);

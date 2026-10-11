// Day and night: darken the map after sunset and switch on house windows, street lamps and car lights.
// Every light has a darkness threshold `th`, so lights come on one by one at dusk.
import type { Map as MLMap } from 'maplibre-gl';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import { BUILDINGS } from '../sim/data';
import type { Building } from '../sim/state';

const LAMP_SPACING = 32; // metres between street lamps
const LAMP_SIDE = 5; // metres from the road centre
const LIT_HOUSES = 0.72; // share of houses with a light on
const WINDOW_COLORS = ['#ffd27a', '#ffe2a3', '#ffb85c', '#fff0c8'];

/** Stable pseudo-random number in [0, 1) for an index. */
function hash(i: number) {
  let h = Math.imul(i ^ 0x2c1b3c6d, 0x297a2d39);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function metresPerDeg(lat: number): [number, number] {
  return [Math.cos((lat * Math.PI) / 180) * 111_320, 110_540];
}

/** Lamps along the bigger roads wherever there are houses nearby. */
export function streetLamps(roads: FeatureCollection<LineString, { kind: string }>, density: (p: number[]) => number): FeatureCollection<Point> {
  const out: Feature<Point>[] = [];
  roads.features.forEach((f, fi) => {
    const kind = f.properties.kind;
    if (kind !== 'major' && kind !== 'minor') return;
    const cs = f.geometry.coordinates;
    const [kx, ky] = metresPerDeg(cs[0][1]);
    let carry = hash(fi) * LAMP_SPACING; // stagger so lamps on joining roads don't line up
    let side = hash(fi + 7) < 0.5 ? 1 : -1;
    for (let i = 1; i < cs.length; i++) {
      const a = cs[i - 1], b = cs[i];
      const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky;
      const len = Math.hypot(dx, dy);
      if (len === 0) continue;
      let d = LAMP_SPACING - carry;
      for (; d <= len; d += LAMP_SPACING) {
        const t = d / len;
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const town = density(p);
        if (town > 0.12 || (kind === 'major' && town > 0.05)) {
          const ox = (dy / len) * LAMP_SIDE * side, oy = (-dx / len) * LAMP_SIDE * side;
          // lamps switch on almost together, a street at a time
          out.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p[0] + ox / kx, p[1] + oy / ky] }, properties: { th: 0.28 + hash(fi) * 0.12 } });
        }
        side = -side;
      }
      carry = len - (d - LAMP_SPACING);
    }
  });
  return { type: 'FeatureCollection', features: out };
}

function glowFor(ring: number[][], i: number, th: number, color?: string): Feature<Point> {
  let cx = 0, cy = 0;
  const pts = ring.length > 1 ? ring.slice(0, -1) : ring;
  for (const p of pts) {
    cx += p[0];
    cy += p[1];
  }
  cx /= pts.length;
  cy /= pts.length;
  const [kx, ky] = metresPerDeg(cy);
  let area = 0;
  for (let j = 0; j < pts.length; j++) {
    const p = pts[j], q = pts[(j + 1) % pts.length];
    area += (p[0] - cx) * kx * (q[1] - cy) * ky - (q[0] - cx) * kx * (p[1] - cy) * ky;
  }
  const r = Math.min(16, Math.max(4, Math.sqrt(Math.abs(area / 2)) * 0.9));
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [cx, cy] },
    properties: { r, th, color: color ?? WINDOW_COLORS[Math.floor(hash(i + 3) * WINDOW_COLORS.length)] },
  };
}

/** A warm glow on most of the region's houses. */
export function houseLights(buildings: FeatureCollection<Polygon>): FeatureCollection<Point> {
  const out: Feature<Point>[] = [];
  buildings.features.forEach((b, i) => {
    if (hash(i) < LIT_HOUSES) out.push(glowFor(b.geometry.coordinates[0], i, 0.08 + hash(i + 11) * 0.6));
  });
  return { type: 'FeatureCollection', features: out };
}

/** The player's own buildings: the farmhouse windows glow, the rest have a cool yard light. */
export function farmLights(buildings: Building[], footprint: (b: Building) => Polygon): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: buildings.map((b, i) => {
      const home = BUILDINGS[b.type].type === 'farmhouse';
      return glowFor(footprint(b).coordinates[0], i, home ? 0.15 : 0.35, home ? '#ffd27a' : '#e6eeff');
    }),
  };
}

/** Night layers: a shade over the ground, then house, farm and street lights, plus car lights under the cars. */
export function addNightLayers(m: MLMap, mpp: (z: number) => number, before: string, carsLayer: string, carGlowSize: unknown) {
  // Lights scale with the map like real objects, but a little larger when zoomed out so towns still twinkle.
  const metres = (r: number | unknown[]) => [
    'interpolate',
    ['exponential', 2],
    ['zoom'],
    11,
    ['max', 1, ['*', r, 4 / mpp(11)]],
    15,
    ['*', r, 1.3 / mpp(15)],
    18,
    ['*', r, 1 / mpp(18)],
    22,
    ['*', r, 1 / mpp(22)],
  ];
  const now = { duration: 0, delay: 0 }; // opacity follows the clock every frame; no extra easing
  // A fill over the whole world rather than a background layer, which would hide the imagery.
  m.addSource('night-shade', {
    type: 'geojson',
    data: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] },
  });
  m.addLayer(
    { id: 'night-shade', type: 'fill', source: 'night-shade', layout: { visibility: 'none' }, paint: { 'fill-color': '#08122e', 'fill-opacity': 0, 'fill-opacity-transition': now, 'fill-antialias': false } },
    before,
  );
  const glow = (id: string, source: string, radius: unknown, color: unknown, opacity: number, blur = 1) =>
    m.addLayer(
      {
        id,
        type: 'circle',
        source,
        layout: { visibility: 'none' },
        paint: {
          'circle-radius': radius as any,
          'circle-color': color as any,
          'circle-blur': blur,
          'circle-opacity': 0,
          'circle-opacity-transition': now,
          'circle-pitch-alignment': 'map',
        },
        metadata: { nightOpacity: opacity },
      },
      before,
    );
  glow('night-houses', 'night-houses', metres(['get', 'r']), ['get', 'color'], 0.6);
  glow('night-farm', 'night-farm', metres(['get', 'r']), ['get', 'color'], 0.55);
  glow('night-lamps', 'night-lamps', metres(9), '#ffc977', 0.5);
  glow('night-lamps-core', 'night-lamps', metres(1.4), '#fff4d6', 0.95, 0.4);
  m.addLayer(
    {
      id: 'night-cars',
      type: 'symbol',
      source: 'traffic',
      minzoom: 12.5,
      layout: {
        visibility: 'none',
        'icon-image': 'car-glow',
        'icon-rotate': ['get', 'bearing'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': carGlowSize as any,
      },
      paint: { 'icon-opacity': 0, 'icon-opacity-transition': now },
      metadata: { nightOpacity: 1 },
    },
    carsLayer,
  );
}

export const NIGHT_LAYERS = ['night-shade', 'night-houses', 'night-farm', 'night-lamps', 'night-lamps-core', 'night-cars'];
const LIGHT_LAYERS = ['night-houses', 'night-farm', 'night-lamps', 'night-lamps-core'];
const SHADE = 0.68;
/** Sprites stay readable at night but dim into the dark. */
const SPRITE_DIM = 0.4;
/** Darkness over which a single light brightens once its threshold is passed. */
const SWITCH_ON = 0.08;

const applied = new WeakMap<MLMap, number>();

/** Set how dark it is, 0 (day) to 1 (night). Lights are hidden by day, so they cost nothing then. */
export function setDarkness(m: MLMap, darkness: number, spriteLayers: string[]) {
  const d = Math.round(darkness * 50) / 50;
  if (applied.get(m) === d) return;
  applied.set(m, d);
  const visibility = d > 0 ? 'visible' : 'none';
  for (const id of NIGHT_LAYERS) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', visibility);
  if (d === 0) {
    for (const id of spriteLayers) if (m.getLayer(id)) m.setPaintProperty(id, 'icon-opacity', 1);
    return;
  }
  m.setPaintProperty('night-shade', 'fill-opacity', SHADE * d);
  for (const id of LIGHT_LAYERS) {
    const full = (m.getLayer(id) as any).metadata?.nightOpacity ?? 1;
    m.setPaintProperty(id, 'circle-opacity', ['*', full, ['min', 1, ['max', 0, ['/', ['-', d, ['get', 'th']], SWITCH_ON]]]]);
  }
  m.setPaintProperty('night-cars', 'icon-opacity', 0.8 * Math.min(1, Math.max(0, (d - 0.2) / 0.2)));
  for (const id of spriteLayers) if (m.getLayer(id)) m.setPaintProperty(id, 'icon-opacity', 1 - SPRITE_DIM * d);
}

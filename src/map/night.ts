// Day and night: darken the map after sunset and switch on house windows, street lamps and car lights.
// Every light has a darkness threshold `th`, so lights come on one by one at dusk.
import type { Map as MLMap } from 'maplibre-gl';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type { Building } from '../sim/state';
import type { RegionBuilding } from '../geo/region';
import { LIGHTS_HASH, hash01 } from '../geo/hash';
import { metresPerDeg } from '../geo/local';
import { ringArea, ringCentre } from '../geo/polygon';
import { isPublicRoad } from '../geo/roadKinds';
import { LIGHT_BOOST } from './scale';
import { LightLayer, type LightGroup } from './lights';

const LAMP_SPACING = 32; // metres between street lamps
const LAMP_SIDE = 5; // metres from the road centre
const LIT_HOUSES = 0.72; // share of houses with a light on
const WINDOW_COLORS = ['#ffd27a', '#ffe2a3', '#ffb85c', '#fff0c8'];

/** Stable pseudo-random number in [0, 1) for an index, so the same houses light up every night. */
const hash = (i: number) => hash01(i, LIGHTS_HASH);

/** Lamps along the bigger roads wherever there are houses nearby. */
export function streetLamps(roads: FeatureCollection<LineString, { kind: string }>, density: (p: number[]) => number): FeatureCollection<Point> {
  const out: Feature<Point>[] = [];
  roads.features.forEach((f, fi) => {
    const kind = f.properties.kind;
    if (!isPublicRoad(kind)) return;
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

/** A glow at a building's centre `c`, sized from its floor area. */
function glowFor(c: [number, number], areaM2: number, i: number, th: number, color?: string): Feature<Point> {
  const r = Math.min(16, Math.max(4, Math.sqrt(areaM2) * 0.9));
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: c },
    properties: { r, th, color: color ?? WINDOW_COLORS[Math.floor(hash(i + 3) * WINDOW_COLORS.length)] },
  };
}

/** A warm glow on most of the region's houses. */
export function houseLights(buildings: RegionBuilding[]): FeatureCollection<Point> {
  const out: Feature<Point>[] = [];
  buildings.forEach((b, i) => {
    if (hash(i) < LIT_HOUSES) out.push(glowFor(b.centre, b.areaM2, i, 0.08 + hash(i + 11) * 0.6));
  });
  return { type: 'FeatureCollection', features: out };
}

/** The player's own buildings: the farmhouse windows glow, the rest have a cool yard light. */
export function farmLights(buildings: Building[], footprint: (b: Building) => Polygon): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: buildings.map((b, i) => {
      // Lived-in rooms (the farmhouse, the farmhand's flat, the shop) glow warm; the rest have a yard light.
      const home = b.type === 'farmhouse' || b.type === 'farmhand' || b.type === 'farmShop';
      const ring = footprint(b).coordinates[0];
      const c = ringCentre(ring);
      const [kx, ky] = metresPerDeg(c[1]);
      return glowFor(c, ringArea(ring, kx, ky, c), i, home ? 0.15 : 0.35, home ? '#ffd27a' : '#e6eeff');
    }),
  };
}

/** The night lights, bottom first: house windows, the farm's lights, street lamps with a bright core. */
export const LIGHT_GROUPS: LightGroup[] = [
  { radius: 'r', color: 'color', opacity: 0.6, blur: 1 },
  { radius: 'r', color: 'color', opacity: 0.55, blur: 1 },
  { radius: 9, color: '#ffc977', opacity: 0.5, blur: 1 },
  { radius: 1.4, color: '#fff4d6', opacity: 0.95, blur: 0.4 },
];
/** `LIGHT_GROUPS` indexes. */
export const LIGHTS = { houses: 0, farm: 1, lamps: 2, lampCores: 3 } as const;

/** The night lights' layer. Lights scale with the map like real objects, but a little larger when zoomed out so towns still twinkle. */
export function nightLights(lat: number, centre: [number, number]): LightLayer {
  return new LightLayer('night-lights', lat, centre, LIGHT_BOOST, LIGHT_GROUPS);
}

/** Night layers under `before`: a shade over the ground, then the lights. Car lights are drawn under the cars by their sprite layer. */
export function addNightLayers(m: MLMap, before: string, lights: LightLayer) {
  // A fill over the whole world rather than a background layer, which would hide the imagery.
  m.addSource('night-shade', {
    type: 'geojson',
    data: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] },
  });
  m.addLayer(
    { id: 'night-shade', type: 'fill', source: 'night-shade', layout: { visibility: 'none' }, paint: { 'fill-color': '#08122e', 'fill-opacity': 0, 'fill-opacity-transition': { duration: 0, delay: 0 }, 'fill-antialias': false } },
    before,
  );
  m.addLayer(lights, before);
}

const SHADE = 0.68;
/** Sprites stay readable at night but dim into the dark. */
const SPRITE_DIM = 0.4;

const applied = new WeakMap<MLMap, number>();

/** How the moving sprites follow the dark: `dim` is their opacity, `glow` their car lights'. */
export type SpriteDimmer = (dim: number, glow: number) => void;

/**
 * Set how dark it is, 0 (day) to 1 (night). The shade is hidden by day and the lights draw nothing,
 * so they cost nothing then. Only paint values and uniforms change here: switching a layer's
 * visibility makes MapLibre reload its source, so that happens only at dusk and dawn.
 */
export function setDarkness(m: MLMap, darkness: number, lights: LightLayer, sprites: SpriteDimmer) {
  const d = Math.round(darkness * 200) / 200;
  if (applied.get(m) === d) return;
  applied.set(m, d);
  const visibility = d > 0 ? 'visible' : 'none';
  if (m.getLayoutProperty('night-shade', 'visibility') !== visibility) m.setLayoutProperty('night-shade', 'visibility', visibility);
  lights.setDarkness(d);
  if (d === 0) {
    sprites(1, 0);
    return;
  }
  m.setPaintProperty('night-shade', 'fill-opacity', SHADE * d);
  sprites(1 - SPRITE_DIM * d, 0.8 * Math.min(1, Math.max(0, (d - 0.2) / 0.2)));
}

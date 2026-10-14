/**
 * The sea around a region, from OpenStreetMap's coastline: shared by `fetch-region.ts` and `fetch-sea.ts`.
 * See `bakeSea` in src/geo/sea.ts for how the coastline becomes a grid of sea cells.
 */
import { circleBbox, type RegionDef } from '../src/geo/regions';
import { bakeSea, type SeaFile } from '../src/geo/sea';

/** The sea is kept this far past the circle, so boats and fish show just outside the play area too. */
export const SEA_MARGIN_M = 1500;
/** Coastline is fetched this much further out, so the nearest coastline to every cell is among it. */
const COAST_SEARCH_M = 4000;
const CELL_M = 25;
/** The main Overpass server, then mirrors: the main one often turns big queries away when busy. */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

/** Fetch the coastline around `region` and bake its sea, or null when there is none nearby. */
export async function fetchSea(region: RegionDef): Promise<SeaFile | null> {
  const [w, s, e, n] = circleBbox(region.center, region.radiusM, COAST_SEARCH_M);
  const q = `[out:json][timeout:90];
way["natural"="coastline"](${s},${w},${n},${e});
out geom;`;
  console.log('Fetching coastline…');
  let data: any;
  for (let attempt = 0; !data; attempt++) {
    const url = OVERPASS[attempt % OVERPASS.length];
    const res = await fetch(url, {
      method: 'POST',
      body: 'data=' + encodeURIComponent(q),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'barley-and-bay/0.1' },
    }).catch(() => null);
    if (res?.ok) data = await res.json();
    else {
      console.warn(`  ${res?.status ?? 'no answer'} from ${new URL(url).host} (attempt ${attempt + 1})`);
      if (attempt === 2 * OVERPASS.length - 1) throw new Error('Failed to fetch coastline');
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    }
  }
  const lines: number[][][] = data.elements
    .filter((el: any) => el.type === 'way' && el.geometry)
    .map((el: any) => el.geometry.map((p: any) => [p.lon, p.lat]));
  const sea = bakeSea(lines, circleBbox(region.center, region.radiusM, SEA_MARGIN_M), CELL_M);
  const count = sea ? sea.runs.reduce((t, n, i) => t + (i % 2 ? n : 0), 0) : 0;
  console.log(`  ${lines.length} coastline ways, ${((count * CELL_M * CELL_M) / 1e6).toFixed(1)} km² of sea`);
  return sea;
}

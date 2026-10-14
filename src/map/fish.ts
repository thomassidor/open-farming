// Fish leaping in the bay, now and then, where the player is looking. Purely visual: clicking one
// sends the `catchFish` command, and the sim decides what was caught.
import type { Feature, Point } from 'geojson';
import { assetMetresPerPx } from '../assets';
import { metresPerDeg, type XY } from '../geo/local';
import { cellPoint, openSeaCells, type SeaMask } from '../geo/sea';
import { mpp } from './scale';

interface Jump {
  id: number;
  at: XY;
  /** Degrees clockwise from north: the way the fish leaps. */
  bearing: number;
  /** Seconds since it broke the water. */
  age: number;
  /** Caught: only the splash is left. */
  caught: boolean;
  /** Metres it travels in one leap. */
  leapM: number;
}

/** Real seconds between fish, at random within this range, while sea is in view. */
const EVERY_S: [number, number] = [20, 45];
/** Two leaps, each this long, then the rings fade. */
const LEAP_S = 1.1;
const LEAPS = 2;
const RINGS_S = 1.2;
/** Screen pixels a fish travels in one leap, at the zoom it leapt at. */
const LEAP_PX = 22;
/** Fish leap clear of the shore. */
const SHORE_M = 40;
/** Fish only leap where they can be seen and clicked: at this zoom or closer. */
export const FISH_MIN_ZOOM = 13.5;

const FISH_K = assetMetresPerPx('fish');
const SPLASH_K = assetMetresPerPx('splash');

/** The fish leaping in view. `features()` gives one point per fish or splash, with its size (`k`) and picture. */
export class Fish {
  version = 0;
  private jumps: Jump[] = [];
  private cells: number[];
  private kx: number;
  private ky: number;
  private nextId = 1;
  private wait = randomWait();

  constructor(private sea: SeaMask | null) {
    this.cells = sea ? openSeaCells(sea, SHORE_M) : [];
    [this.kx, this.ky] = metresPerDeg(sea?.origin[1] ?? 56);
  }

  /** Move on by `dt` real seconds; a new fish may leap inside `view` (`[w, s, e, n]`) when zoomed in far enough. */
  step(dt: number, view: [number, number, number, number], zoom: number, daylight: boolean) {
    if (!this.cells.length) return;
    const before = this.jumps.length;
    for (const j of this.jumps) j.age += dt;
    this.jumps = this.jumps.filter((j) => j.age < (j.caught ? RINGS_S : LEAP_S * LEAPS + RINGS_S));
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = randomWait();
      if (daylight && zoom >= FISH_MIN_ZOOM) this.leap(view, LEAP_PX * mpp(zoom, view[1]));
    }
    if (this.jumps.length || before) this.version++;
  }

  /** A fish was clicked: it is gone with a splash. */
  caught(id: number) {
    const j = this.jumps.find((x) => x.id === id);
    if (!j || j.caught) return;
    j.at = this.spot(j);
    j.caught = true;
    j.age = 0;
    this.version++;
  }

  features(): Feature<Point>[] {
    const out: Feature<Point>[] = [];
    for (const j of this.jumps) {
      const pt = (coordinates: XY, props: Record<string, unknown>): Feature<Point> => ({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties: props });
      if (j.caught) {
        out.push(pt(j.at, { splash: 'splash', k: SPLASH_K * (1 + 1.5 * (j.age / RINGS_S)) }));
        continue;
      }
      const leaping = j.age < LEAP_S * LEAPS;
      // Rings where the fish last went in, spreading as they fade.
      const sinceIn = leaping ? j.age % LEAP_S : j.age - LEAP_S * LEAPS;
      const ringsAt = leaping ? this.along(j, Math.floor(j.age / LEAP_S)) : this.along(j, LEAPS);
      out.push(pt(ringsAt, { splash: 'splash', k: SPLASH_K * (0.5 + sinceIn / RINGS_S) }));
      if (leaping) {
        // Up and over: the fish grows as it rises towards the viewer and shrinks as it falls back.
        const t = (j.age % LEAP_S) / LEAP_S;
        out.push(pt(this.spot(j), { icon: 'fish', k: FISH_K * (0.7 + 0.6 * Math.sin(Math.PI * t)), bearing: j.bearing + (t - 0.5) * 50, pick: 'fish', fishId: j.id }));
      }
    }
    return out;
  }

  private leap([w, s, e, n]: [number, number, number, number], leapM: number) {
    // Keep clear of the screen's edges, where a fish is easy to miss.
    const mx = (e - w) * 0.1, my = (n - s) * 0.1;
    const inView = this.cells.filter((i) => {
      const [lon, lat] = cellPoint(this.sea!, i);
      return lon > w + mx && lon < e - mx && lat > s + my && lat < n - my;
    });
    if (!inView.length) return;
    const at = cellPoint(this.sea!, inView[Math.floor(Math.random() * inView.length)], Math.random(), Math.random());
    this.jumps.push({ id: this.nextId++, at, bearing: Math.random() * 360, age: 0, caught: false, leapM });
  }

  /** Where a leaping fish is now. */
  private spot(j: Jump): XY {
    return this.along(j, Math.min(j.age, LEAP_S * LEAPS) / LEAP_S);
  }

  /** `leaps` leaps along the fish's way from where it first broke the water. */
  private along(j: Jump, leaps: number): XY {
    const a = (j.bearing * Math.PI) / 180, d = leaps * j.leapM;
    return [j.at[0] + (Math.sin(a) * d) / this.kx, j.at[1] + (Math.cos(a) * d) / this.ky];
  }
}

function randomWait(): number {
  return EVERY_S[0] + Math.random() * (EVERY_S[1] - EVERY_S[0]);
}

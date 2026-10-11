import * as turf from '@turf/turf';
import type { RivalSeed } from '../sim/rivals';
import { landPrice, startBudget } from '../sim/economy';
import type { Region } from './region';

/** Fields big enough to be a neighbour's home farm (and within the start budget). */
const HOME_HA: [number, number] = [6, 25];
/** Neighbours' homes keep at least this far from each other and the player's home, where the parish allows. */
const SPACING_KM = 1.2;
/** How many nearby fields each neighbour may take on over the years. */
const PROSPECTS = 25;

/**
 * Where the neighbours farm: a home field each, spread around the player but not too far off, and
 * the fields nearest to it they may buy or lease later. Deterministic for a given seed, so the sim
 * stays reproducible: the result is passed into `addRivals` like any other command argument.
 */
export function rivalSeeds(region: Pick<Region, 'info' | 'feature'>, playerHomeId: string, n: number, seed: number): RivalSeed[] {
  if (n <= 0) return [];
  const centre = new Map<string, [number, number]>();
  for (const [id, f] of region.feature) centre.set(id, turf.centroid(f).geometry.coordinates as [number, number]);
  const km = (a: string, b: string) => turf.distance(centre.get(a)!, centre.get(b)!, { units: 'kilometers' });
  const rng = mulberry(seed);

  const homes = [playerHomeId];
  // Seeded jitter on each candidate, so different games put the neighbours in different places.
  const candidates = [...region.info.values()]
    .filter((f) => f.id !== playerHomeId && f.ha >= HOME_HA[0] && f.ha <= HOME_HA[1] && landPrice(f.ha, f.soil) <= startBudget())
    .map((f) => ({ id: f.id, jitter: rng() * 1.5 }));
  for (let i = 0; i < n; i++) {
    const spaced = (spacing: number) => candidates.filter((c) => !homes.includes(c.id) && homes.every((h) => km(h, c.id) >= spacing));
    let pool = spaced(SPACING_KM);
    for (let spacing = SPACING_KM / 2; !pool.length && spacing > 0.05; spacing /= 2) pool = spaced(spacing);
    if (!pool.length) break;
    // Nearest to the player (plus jitter) among the well-spaced fields: neighbours, not strangers.
    pool.sort((a, b) => km(playerHomeId, a.id) + a.jitter - (km(playerHomeId, b.id) + b.jitter) || a.id.localeCompare(b.id));
    homes.push(pool[0].id);
  }

  return homes.slice(1).map((home) => ({
    home: region.info.get(home)!,
    prospects: [...region.info.values()]
      .filter((f) => !homes.includes(f.id))
      .map((f) => ({ f, d: km(home, f.id) }))
      .sort((a, b) => a.d - b.d || a.f.id.localeCompare(b.f.id))
      .slice(0, PROSPECTS)
      .map((x) => x.f),
  }));
}

/** A small local mulberry32, so placing neighbours doesn't touch the game's random stream. */
function mulberry(seed: number): () => number {
  let a = seed | 0;
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

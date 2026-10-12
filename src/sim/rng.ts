// Random streams (docs/multiplayer.md, "Random streams"). The world's stream, `World.rng`, rolls
// only what every farm shares: the weather and the market. Everything that happens to one farm
// draws from that farm's own stream (`Farm.rng`), so what one farm does never changes the
// weather, the prices or another farm's luck.

/** Anything carrying a mulberry32 state: the world, or a farm. */
export interface Seeded {
  rng: number;
}

/** mulberry32 step on the state's rng so simulation is deterministic and saveable. */
export function rand(s: Seeded): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Roughly normal(0,1) using the sum of uniforms. */
export function randn(s: Seeded): number {
  return (rand(s) + rand(s) + rand(s) + rand(s) - 2) * 1.732;
}

/** Anything with a farm's stream: a `Farm`. */
export interface FarmSeeded {
  /** The farm's id, which no world has: the type keeps the world's stream out of `farmRand`. */
  id: string;
  rng: number;
}

/**
 * The next number (0–1) from a farm's own stream: breakdowns, births, its events, goals and
 * contracts, and a neighbour's crop choices and land deals. The same generator as `rand`; the
 * name says which stream it is, and lint keeps farm modules to this one.
 */
export function farmRand(farm: FarmSeeded): number {
  return rand(farm);
}

/**
 * The starting state of a named stream, fixed by the game's seed: `streamSeed(seed, 'p1')` for a
 * player's farm. FNV-1a over the name, mixed with the seed, so streams for different names differ.
 */
export function streamSeed(seed: number, name: string): number {
  let h = (0x811c9dc5 ^ seed) | 0;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

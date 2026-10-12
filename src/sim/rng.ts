// Random streams (docs/multiplayer.md, "Random streams"). The world's stream, `GameState.rng`,
// rolls only what every farm shares: the weather and the market. Everything that happens to one
// farm draws from that farm's own stream (`GameState.farmRng` for the player, `Rival.rng` for a
// neighbour), so what one farm does never changes the weather, the prices or another farm's luck.

/** Anything carrying a mulberry32 state: the world (`GameState`), or a neighbour with a stream of its own. */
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

/** Anything carrying the player farm's stream. Becomes the farm itself once the state has farms. */
export interface FarmSeeded {
  farmRng: number;
}

/** The next number (0–1) from the player farm's own stream: breakdowns, births, its events, goals and contracts. */
export function farmRand(s: FarmSeeded): number {
  const stream = { rng: s.farmRng };
  const x = rand(stream);
  s.farmRng = stream.rng;
  return x;
}

/**
 * The starting state of a named stream, fixed by the game's seed: `streamSeed(seed, 'p1')` for the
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

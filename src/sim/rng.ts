/** Anything carrying a mulberry32 state: the game itself, or a neighbour with a stream of its own. */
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

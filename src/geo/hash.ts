// Stable integer hashes for things that must look the same every time without a random
// stream: texture noise, which houses have a light on, baked soil quality.
// Each user keeps its own mixing constants, so existing textures, lights and region files don't change.

/** Constants for `hash01`: xor `seed` in, multiply by `m1`, shift `s1`, multiply by `m2`, shift `s2`. */
export interface HashMix {
  seed: number;
  m1: number;
  s1: number;
  m2: number;
  s2: number;
}

/** The mix behind the asset textures (`assets/draw.ts`). */
export const TEXTURE_HASH: HashMix = { seed: 0x9e3779b9, m1: 0x85ebca6b, s1: 13, m2: 0xc2b2ae35, s2: 16 };
/** The mix behind the night lights (`map/night.ts`). */
export const LIGHTS_HASH: HashMix = { seed: 0x2c1b3c6d, m1: 0x297a2d39, s1: 15, m2: 0x85ebca6b, s2: 13 };

/** Deterministic number in [0, 1) for an integer `i`. */
export function hash01(i: number, mix: HashMix = TEXTURE_HASH): number {
  let h = Math.imul(i ^ mix.seed, mix.m1);
  h ^= h >>> mix.s1;
  h = Math.imul(h, mix.m2);
  return ((h ^ (h >>> mix.s2)) >>> 0) / 4294967296;
}

/** Deterministic number in [0, 1) for an integer grid cell, e.g. value noise. */
export function hash2(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

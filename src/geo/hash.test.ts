import { describe, expect, it } from 'vitest';
import { LIGHTS_HASH, TEXTURE_HASH, hash01, hash2 } from './hash';

// The hashes each module used before they were shared. Outputs must stay bit-identical,
// or textures, night lights and re-baked soil would change.
function textureHash(i: number) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function lightsHash(i: number) {
  let h = Math.imul(i ^ 0x2c1b3c6d, 0x297a2d39);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
function soilHash(x: number, y: number): number {
  let h = Math.imul(Math.floor(x * 1e5), 374761393) ^ Math.imul(Math.floor(y * 1e5), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

describe('hash', () => {
  it('matches the texture and night-light hashes it replaced', () => {
    for (let i = -500; i < 20_000; i += 7) {
      expect(hash01(i)).toBe(textureHash(i));
      expect(hash01(i, TEXTURE_HASH)).toBe(textureHash(i));
      expect(hash01(i, LIGHTS_HASH)).toBe(lightsHash(i));
    }
  });

  it('matches the soil hash of the region baker', () => {
    for (let x = 1420; x < 1440; x++) for (let y = 12000; y < 12030; y += 3) expect(hash2(Math.floor(x * 1e5), Math.floor(y * 1e5))).toBe(soilHash(x, y));
  });

  it('stays in [0, 1)', () => {
    for (let i = 0; i < 5000; i++) {
      const v = hash01(i * 7919, LIGHTS_HASH);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

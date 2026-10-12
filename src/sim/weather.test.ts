import { describe, expect, it } from 'vitest';
import { nextSnow } from './weather';

describe('lying snow', () => {
  it('builds up over snowy days and holds through frost', () => {
    let c = nextSnow(0, 'snow', -1);
    expect(c).toBeGreaterThan(0.3);
    c = nextSnow(c, 'snow', -2);
    expect(c).toBeGreaterThan(0.8);
    expect(nextSnow(c, 'frost', -4)).toBe(c);
    expect(nextSnow(c, 'cloud', -0.5)).toBe(c);
    expect(nextSnow(1, 'snow', -3)).toBe(1);
  });

  it('thaws over a few mild days, faster in rain', () => {
    let c = 1;
    let days = 0;
    while (c > 0 && days < 30) {
      c = nextSnow(c, 'cloud', 3);
      days++;
    }
    expect(days).toBeGreaterThan(1);
    expect(days).toBeLessThan(6);
    expect(nextSnow(1, 'rain', 3)).toBeLessThan(nextSnow(1, 'cloud', 3));
    expect(nextSnow(0, 'sun', 12)).toBe(0);
  });
});

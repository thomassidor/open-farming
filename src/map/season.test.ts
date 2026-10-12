import { describe, expect, it } from 'vitest';
import { SUMMER_DAY, rimeAt, seasonLook } from './season';

describe('seasonLook', () => {
  it('leaves the summer photo as it is', () => {
    const l = seasonLook(SUMMER_DAY);
    expect(l.saturation).toBeCloseTo(0);
    expect(l.hue).toBeCloseTo(0);
    expect(l.wash + l.fieldSnow + l.woodsOpacity + l.ice).toBeCloseTo(0);
  });

  it('greys the land in winter and turns it golden in autumn', () => {
    expect(seasonLook(20).saturation).toBeLessThan(-0.3);
    expect(seasonLook(240).hue).toBeLessThan(-8);
    expect(seasonLook(290).woodsOpacity).toBeGreaterThan(0.3);
    expect(seasonLook(140).saturation).toBeGreaterThan(0);
  });

  it('turns smoothly over the new year', () => {
    const a = seasonLook(364.9);
    const b = seasonLook(0.1);
    expect(Math.abs(a.saturation - b.saturation)).toBeLessThan(0.01);
    for (let d = 0; d < 365; d += 0.5) {
      expect(Math.abs(seasonLook(d + 0.5).saturation - seasonLook(d).saturation)).toBeLessThan(0.02);
    }
  });

  it('whitens the fields under snow and keeps the woods dark', () => {
    const l = seasonLook(20, 1);
    expect(l.fieldSnow).toBeGreaterThan(0.6);
    expect(l.saturation).toBeLessThan(-0.8);
    expect(l.woodsOpacity).toBeGreaterThan(seasonLook(20).woodsOpacity);
  });
});

describe('rimeAt', () => {
  it('lies at dawn on a frosty day and is gone by midday', () => {
    expect(rimeAt(true, 7)).toBe(1);
    expect(rimeAt(true, 10)).toBeGreaterThan(0);
    expect(rimeAt(true, 12)).toBe(0);
    expect(rimeAt(false, 7)).toBe(0);
  });
});

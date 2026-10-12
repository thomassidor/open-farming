import { describe, expect, it } from 'vitest';
import { CAR_BOOST, LIGHT_BOOST, SPRITE_BOOST, metresExpr, mpp } from './scale';

const LAT = 55.255;

describe('scale', () => {
  it('uses 512 px tiles', () => {
    expect(mpp(0, 0)).toBeCloseTo(78271.52, 2);
    expect(mpp(16, LAT) * 2).toBeCloseTo(mpp(15, LAT), 9);
  });

  it('builds true-size and boosted zoom expressions', () => {
    expect(metresExpr(LAT, 0.25)).toEqual(['interpolate', ['exponential', 2], ['zoom'], 10, 0.25 / mpp(10, LAT), 24, 0.25 / mpp(24, LAT)]);
    const cars = metresExpr(LAT, 0.2, CAR_BOOST);
    expect(cars[3]).toBe(13);
    expect(cars[4]).toBe((0.2 * 8) / mpp(13, LAT));
    const sprites = metresExpr(LAT, ['get', 'k'], SPRITE_BOOST);
    expect(sprites[4]).toEqual(['*', ['get', 'k'], 14 / mpp(13, LAT)]);
    expect(sprites.at(-1)).toEqual(['*', ['get', 'k'], 1 / mpp(22, LAT)]);
  });

  it('keeps the most zoomed-out stop from vanishing', () => {
    expect(metresExpr(LAT, ['get', 'r'], LIGHT_BOOST, 1)[4]).toEqual(['max', 1, ['*', ['get', 'r'], 4 / mpp(11, LAT)]]);
    expect(metresExpr(LAT, 0.001, LIGHT_BOOST, 1)[4]).toBe(1);
  });
});

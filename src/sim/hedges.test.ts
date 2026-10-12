// Shelterbelts (læhegn): planted in the dormant season, grown over a few years, then sheltering the crop.
import { describe, expect, it } from 'vitest';
import { plantHedge, removeHedge, leaseField } from './commands';
import { hedgeCost } from './rules';
import { effectiveHa, expectedYield, flowerHa, hedgeHa, weatherHit } from './crops';
import { areaPaymentFor, price } from './economy';
import { beneficialShare } from './protection';
import { DIFFICULTY, HEDGE } from './data';
import { tickHours } from './tick';
import { toDate } from './calendar';
import { PASTURE, farm, fresh } from './testkit';

/** Move the clock on to a month (the game starts on 1 March). */
function toMonth(s: ReturnType<typeof farm>, month: number) {
  while (toDate(s.world.hour).month !== month) tickHours(s, 24);
}

describe('shelterbelts', () => {
  it('are planted on land you own, in the dormant season, once learned', () => {
    expect(plantHedge(fresh().world, fresh().farms.p1, 'f1')).toMatch(/farm book/);
    const s = farm();
    expect(leaseField(s, s.farms.p1, PASTURE)).toBeNull();
    expect(plantHedge(s.world, s.farms.p1, 'f2')).toMatch(/own/);
    toMonth(s, 6);
    expect(plantHedge(s.world, s.farms.p1, 'f1')).toMatch(/November to March/);
    toMonth(s, 11);
    const before = s.farms.p1.money;
    const f = s.farms.p1.fields.f1;
    expect(plantHedge(s.world, s.farms.p1, 'f1')).toBeNull();
    expect(before - s.farms.p1.money).toBe(hedgeCost(f));
    expect(plantHedge(s.world, s.farms.p1, 'f1')).toMatch(/already/);
  });

  it('grow over the years and take a strip of the field', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    const ha = effectiveHa(s.farms.p1, f);
    expect(plantHedge(s.world, s.farms.p1, 'f1')).toBeNull();
    expect(effectiveHa(s.farms.p1, f)).toBeCloseTo(ha - hedgeHa(f) / 2, 6);
    tickHours(s, 24 * 365);
    expect(f.hedge).toBeCloseTo(1 / HEDGE.yearsToGrow, 1);
    tickHours(s, 24 * 365 * HEDGE.yearsToGrow);
    expect(f.hedge).toBe(1);
    expect(removeHedge(s.world, s.farms.p1, 'f1')).toBeNull();
    expect(f.hedge).toBeNull();
  });

  it('once grown, soften a storm, feed the bees, keep pests down and earn a payment', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'winterWheat', growth: 1, health: 1 });
    s.world.weather = { ...s.world.weather, kind: 'storm' };
    expect(weatherHit(s.world, f)).toBe('storm');
    expect(f.health).toBeCloseTo(1 - DIFFICULTY.cozy.stormLodging, 6);
    const flowers = flowerHa(s.farms.p1);
    const share = beneficialShare(s.farms.p1);
    const pay = areaPaymentFor([f]);
    f.hedge = 1;
    f.health = 1;
    weatherHit(s.world, f);
    expect(f.health).toBeCloseTo(1 - DIFFICULTY.cozy.stormLodging * (1 - HEDGE.shelter), 6);
    expect(flowerHa(s.farms.p1)).toBeGreaterThan(flowers);
    expect(beneficialShare(s.farms.p1)).toBeGreaterThan(share);
    expect(areaPaymentFor([f]) - pay).toBe(Math.round(f.perimeterM * HEDGE.paymentPerMetre));
  });

  it('pay for themselves within about ten years on a cereal field', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    Object.assign(f, { status: 'growing', crop: 'springBarley', growth: 0.5, health: 1 });
    const bare = { yield: expectedYield(s.farms.p1, f), pay: areaPaymentFor([f]) };
    f.hedge = 1;
    const sheltered = { yield: expectedYield(s.farms.p1, f), pay: areaPaymentFor([f]) };
    const perYear = (sheltered.yield - bare.yield) * price(s.world, 'barley') + sheltered.pay - bare.pay;
    expect(perYear).toBeGreaterThan(0);
    const payback = hedgeCost(f) / perYear + HEDGE.yearsToGrow / 2; // it grows into its full benefit
    expect(payback).toBeGreaterThan(5);
    expect(payback).toBeLessThan(12);
  });
});

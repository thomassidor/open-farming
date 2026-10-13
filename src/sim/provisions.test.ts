import { describe, expect, it } from 'vitest';
import { buildFence, buyAnimals, buyField, endFeedDeal, signFeedDeal } from './commands';
import { startJob } from './jobs';
import { tickHours } from './tick';
import { canWork } from './weather';
import { jobBlocker, quoteJob } from './work';
import { waterShare } from './animals';
import { BUILDINGS, FEED, SPECIES, WATER } from './data';
import { eatFromField, feedDaysLeft, troughDraw, troughLevel, waterDaysLeft } from './provisions';
import { PASTURE, farm, fresh, runUntil, waterField } from './testkit';
import type { FieldInfo, GameState } from './state';

/** A pasture big enough for 20 cows. */
const MEADOW: FieldInfo = { ...PASTURE, ha: 12 };

/** A fenced pasture (f2) with `count` beef cows on it; `troughs` troughs and no well. */
function pasture(count: number, troughs = 1, grass = true): GameState {
  const s = farm();
  const p = s.farms.p1;
  p.money = 5e6;
  expect(buyField(s, p, MEADOW)).toBeNull();
  expect(buildFence(s.world, p, 'f2')).toBeNull();
  waterField(s, 'f2', troughs * BUILDINGS.trough.water!, 'p1', false);
  Object.assign(p.fields.f2, grass ? { status: 'grass', crop: 'grass', growth: 0.8 } : { status: 'stubble', crop: null, growth: 0 });
  expect(buyAnimals(s.world, p, 'beef', count, { kind: 'field', id: 'f2' })).toBeNull();
  return s;
}

describe('water in the troughs', () => {
  it('runs a trough stocked to its limit dry in three weeks, and two troughs last twice as long', () => {
    const s = pasture(20);
    const p = s.farms.p1;
    const f = p.fields.f2;
    expect(waterDaysLeft(p, f)).toBeCloseTo(BUILDINGS.trough.lasts!);
    const two = pasture(20, 2).farms.p1;
    expect(waterDaysLeft(two, two.fields.f2)).toBeCloseTo(2 * BUILDINGS.trough.lasts!);
    tickHours(s, 24 * (BUILDINGS.trough.lasts! - 1));
    expect(waterShare(p, 'f2')).toBe(1);
    expect(p.log.some((e) => /run dry in a few days/.test(e.msg))).toBe(true);
    tickHours(s, 24);
    expect(troughLevel(p, 'f2')).toBe(0);
    expect(waterShare(p, 'f2')).toBe(0);
    const h = p.herds[0];
    const before = h.health;
    tickHours(s, 24 * 2);
    expect(h.health).toBeLessThan(before - WATER.healthLoss);
  });

  it('refills the troughs with the water tank, or a contractor, in any weather but a storm', () => {
    const s = pasture(20);
    const p = s.farms.p1;
    tickHours(s, 24 * 10);
    expect(troughLevel(p, 'f2')).toBeLessThan(0.6);
    s.world.weather = { ...s.world.weather, kind: 'snow', soilMoisture: 0.95 };
    expect(canWork(s.world.weather, 'water')).toBe(true);
    expect(canWork(s.world.weather, 'plow')).toBe(false);
    expect(quoteJob(s.world, p, p.fields.f2, 'water', false).reason).toMatch(/water tank/);
    expect(startJob(s.world, p, 'f2', 'water', true)).toBeNull();
    runUntil(s, () => !p.fields.f2.jobId, 3);
    expect(troughLevel(p, 'f2')).toBeCloseTo(1, 1);
    expect(jobBlocker(s.world, p, p.fields.f2, 'water')).toMatch(/full/);
  });

  it('keeps the troughs full with a well, and leaves them be where a pond or natural water serves', () => {
    const s = pasture(20);
    const p = s.farms.p1;
    p.buildings.push({ id: 'w', type: 'well', fieldId: 'f2', lon: 0, lat: 0, rotation: 0 });
    tickHours(s, 24 * 40);
    expect(troughLevel(p, 'f2')).toBe(1);
    expect(waterDaysLeft(p, p.fields.f2)).toBe(Infinity);
    expect(jobBlocker(s.world, p, p.fields.f2, 'water')).toMatch(/well/);

    const t = pasture(20);
    t.farms.p1.buildings.push({ id: 'pond', type: 'pond', fieldId: 'f2', lon: 0, lat: 0, rotation: 0 });
    expect(troughDraw(t.farms.p1, t.farms.p1.fields.f2)).toBe(0);
    t.farms.p1.fields.f2.naturalWater = true;
    tickHours(t, 24 * 30);
    expect(troughLevel(t.farms.p1, 'f2')).toBe(1);
  });
});

describe('feed out in the fields', () => {
  it('feeds nothing on good grass, and nothing bought by itself once the grass is gone', () => {
    const s = pasture(10, 1, false);
    const p = s.farms.p1;
    p.storage.hay = 0;
    const h = p.herds[0];
    tickHours(s, 24 * 5);
    expect(h.health).toBeLessThan(0.9);
    expect(Object.values(p.ledger).some((y) => y['Feed'])).toBe(false);
    expect(feedDaysLeft(p, p.fields.f2)).toBe(0);
  });

  it('carts feed out from the stores, buys the rest, and the animals eat it', () => {
    const s = pasture(10, 1, false);
    const p = s.farms.p1;
    const daily = 10 * SPECIES.beef.feedPerDay;
    p.storage.hay = daily * 5;
    p.storage.silage = daily * 5;
    expect(quoteJob(s.world, p, p.fields.f2, 'feed', false).reason).toMatch(/trailer/);
    const q = quoteJob(s.world, p, p.fields.f2, 'feed', true);
    expect(q.feed!.tonnes).toBeCloseTo(daily * FEED.deliverDays);
    expect(q.feed!.bought.hay).toBeCloseTo(daily * (FEED.deliverDays - 10));
    expect(startJob(s.world, p, 'f2', 'feed', true)).toBeNull();
    expect(p.storage.hay + p.storage.silage).toBe(0);
    runUntil(s, () => !p.fields.f2.jobId, 3);
    const days = feedDaysLeft(p, p.fields.f2);
    expect(days).toBeGreaterThan(FEED.deliverDays - 3);
    expect(days).toBeLessThanOrEqual(FEED.deliverDays);
    expect(jobBlocker(s.world, p, p.fields.f2, 'feed')).toMatch(/feed here for/);
    tickHours(s, 24 * 3);
    expect(p.herds[0].health).toBe(1);
  });

  it('eats silage first, so dairy cows still milk better on it out in the field', () => {
    const f = { feed: { silage: 1, hay: 1 } } as Parameters<typeof eatFromField>[0];
    expect(eatFromField(f, 'hay', 0.5)).toEqual({ fed: 1, silage: 1 });
    expect(eatFromField(f, 'hay', 1)).toEqual({ fed: 1, silage: 0.5 });
    expect(f.feed).toEqual({ hay: 0.5 });
    expect(eatFromField(f, 'hay', 1).fed).toBeCloseTo(0.5);
  });

  it('lets a feed merchant keep the fields topped up for a monthly fee', () => {
    const s = pasture(10, 1, false);
    const p = s.farms.p1;
    expect(signFeedDeal(s.world, fresh().farms.p1)).toMatch(/Feed contract/);
    expect(signFeedDeal(s.world, p)).toBeNull();
    expect(signFeedDeal(s.world, p)).toMatch(/already/);
    p.buildings.push({ id: 'w', type: 'well', fieldId: 'f2', lon: 0, lat: 0, rotation: 0 });
    tickHours(s, 24 * 45); // past a 1st of the month, so at least one month's fee
    expect(p.herds[0].health).toBe(1);
    expect(feedDaysLeft(p, p.fields.f2)).toBeGreaterThan(FEED.dealTopUpDays - 1);
    const year = Object.values(p.ledger).reduce((a, y) => a + (y['Contractors'] ?? 0), 0);
    expect(year).toBeLessThan(-FEED.dealMonthly - 2 * FEED.dealPerT);
    expect(endFeedDeal(s.world, p)).toBeNull();
    expect(endFeedDeal(s.world, p)).toMatch(/no feed contract/);
  });
});

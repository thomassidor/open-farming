// Balance guards: the ratios that keep the game calm and fair. If a tuning change breaks one,
// re-check the feel of the game before widening a band.
import { describe, expect, it } from 'vitest';
import { buildFence, buyAnimals, buyField, deliverContract, sell } from './commands';
import { startJob } from './jobs';
import { tickHours } from './tick';
import { annualLease, contractorPerHa, maxLoan } from './economy';
import { effectiveHa, soilFactor } from './crops';
import { farmNetWorth, yearResult } from './finance';
import { npcFarms, ownershipErrors } from './state';
import { inWindow, toDate } from './calendar';
import { COMMODITIES, HONEY, SPRAYS, CROPS, type CropId } from './data';
import { PASTURE, farm, fresh, grow, race, runUntil, waterField } from './testkit';

describe('balance guards', () => {
  /** Margin per hectare from the data alone: an ideal crop at base price, less seed and the contractor's harvest. */
  function margin(crop: CropId, soil: number): number {
    const c = CROPS[crop];
    return c.baseYield * soilFactor(soil, c.soilWeight) * COMMODITIES[c.product].basePrice - c.seedCostPerHa - contractorPerHa('harvest', crop);
  }

  /** One season of barley after rapeseed, done by contractors, net per hectare after a lease. */
  function leasedBarleyPerHa(seed: number): number {
    const s = farm(seed);
    const f = s.farms.p1.fields.f1;
    f.history = ['winterRapeseed'];
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', true)).toBeNull();
    runUntil(s, () => f.status === 'plowed', 10);
    expect(startJob(s.world, s.farms.p1, 'f1', 'spread', true)).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(startJob(s.world, s.farms.p1, 'f1', 'sow', true, 'springBarley')).toBeNull();
    // A sensible farmer sprays the weeds once they show.
    runUntil(s, () => f.weeds > 0.15 && !f.jobId, 60);
    expect(startJob(s.world, s.farms.p1, 'f1', 'spray', true, null, null, { product: 'herbicide' })).toBeNull();
    runUntil(s, () => f.status === 'ripe', 220);
    expect(startJob(s.world, s.farms.p1, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => f.status === 'stubble', 20);
    expect(sell(s.world, s.farms.p1, 'barley', s.farms.p1.storage.barley)).toBeNull();
    runUntil(s, () => toDate(s.world.hour).month === 12, 200);
    tickHours(s, 1);
    const net = yearResult(s.farms.p1, 1);
    return (net - annualLease(f.value)) / effectiveHa(s.farms.p1, f);
  }

  it('dairy pays modestly, not a money printer', () => {
    const s = farm();
    s.farms.p1.money = 5e6;
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    expect(buildFence(s.world, s.farms.p1, 'f2')).toBeNull();
    waterField(s, 'f2');
    expect(buyAnimals(s.world, s.farms.p1, 'cow', 10, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 365);
    let net = 0;
    for (const y of Object.values(s.farms.p1.ledger)) net += (y['Milk'] ?? 0) + (y['Dairy costs'] ?? 0) + (y['Feed'] ?? 0);
    const perCow = net / 10;
    expect(perCow).toBeGreaterThan(2_000);
    expect(perCow).toBeLessThan(8_000);
  });

  it('leased barley after a break crop pays a living, not a fortune', () => {
    // Averaged over a few seeds, so one year's price luck doesn't decide it.
    const perHa = [11, 12, 13, 14].map(leasedBarleyPerHa).reduce((a, b) => a + b, 0) / 4;
    expect(perHa).toBeGreaterThan(1_500); // about 1,800–2,700 kr/ha after a 3.5% lease, depending on prices
    expect(perHa).toBeLessThan(8_000);
  });

  it('a relaxed farm with a sensible rotation stays solvent for ten years, with no setbacks', () => {
    const s = farm(21);
    s.farms.p1.money = 300_000;
    const rotation: CropId[] = ['springBarley', 'winterRapeseed', 'winterWheat'];
    let next = 0;
    for (let day = 0; day < 365 * 10; day++) {
      const f = s.farms.p1.fields.f1;
      if (!f.jobId) {
        const crop = rotation[next % rotation.length];
        if (f.status === 'ripe') startJob(s.world, s.farms.p1, 'f1', 'harvest', true);
        else if (f.status === 'stubble') startJob(s.world, s.farms.p1, 'f1', 'plow', true);
        else if (f.status === 'plowed' && inWindow(toDate(s.world.hour).dayOfYear, CROPS[crop].sowWindow)) {
          if (f.nitrogen < 0.8) startJob(s.world, s.farms.p1, 'f1', 'spread', true);
          else if (startJob(s.world, s.farms.p1, 'f1', 'sow', true, crop) === null) next++;
        }
      }
      for (const c of ['barley', 'wheat', 'rapeseed'] as const) if (s.farms.p1.storage[c] > 0) sell(s.world, s.farms.p1, c, s.farms.p1.storage[c]);
      for (const c of s.farms.p1.contracts) if (c.accepted) deliverContract(s.world, s.farms.p1, c.id);
      tickHours(s, 24);
    }
    expect(s.farms.p1.money).toBeGreaterThan(300_000);
    for (const y of Object.values(s.farms.p1.ledger)) expect(y['Vet']).toBeUndefined();
    expect(s.farms.p1.log.some((e) => /hailstorm/i.test(e.msg))).toBe(false);
  });

  // Balance guard: a neighbour should grow steadily, roughly like a decent player, and not go broke.
  it('grows its net worth at a sensible pace over ten years', () => {
    for (const seed of [21, 22, 23]) {
      const s = race(seed, 4);
      const start = npcFarms(s).map((r) => farmNetWorth(s.world, r));
      tickHours(s, 24 * 365 * 10);
      npcFarms(s).forEach((r, i) => {
        const growth = farmNetWorth(s.world, r) / start[i];
        expect(growth, `${r.controller.temper} farm, seed ${seed}`).toBeGreaterThan(1.3);
        expect(growth, `${r.controller.temper} farm, seed ${seed}`).toBeLessThan(6);
        expect(r.money).toBeGreaterThan(-maxLoan(r));
      });
      expect(ownershipErrors(s)).toEqual([]);
    }
  }, 30_000);

  // Balance guard: a farm on the basics alone, with contractors, should be choosing its first nodes within two years.
  it('a basics-only farm earns enough know-how for a few nodes in two years', () => {
    const s = fresh(21);
    const rotation: CropId[] = ['springBarley', 'winterWheat'];
    let next = 0;
    for (let day = 0; day < 365 * 2; day++) {
      const f = s.farms.p1.fields.f1;
      if (!f.jobId) {
        const crop = rotation[next % rotation.length];
        if (f.status === 'ripe') startJob(s.world, s.farms.p1, 'f1', 'harvest', true);
        else if (f.status === 'stubble') startJob(s.world, s.farms.p1, 'f1', 'plow', true);
        else if (f.status === 'plowed' && inWindow(toDate(s.world.hour).dayOfYear, CROPS[crop].sowWindow) && startJob(s.world, s.farms.p1, 'f1', 'sow', true, crop) === null) next++;
      }
      for (const c of ['barley', 'wheat'] as const) if (s.farms.p1.storage[c] > 0) sell(s.world, s.farms.p1, c, s.farms.p1.storage[c]);
      tickHours(s, 24);
    }
    expect(s.farms.p1.progress.points).toBeGreaterThanOrEqual(5);
    expect(s.farms.p1.progress.level).toBeGreaterThanOrEqual(2);
  });

  it('gives each new crop a sensible margin against spring barley', () => {
    const barley = margin('springBarley', 0.7);
    expect(margin('winterRye', 0.7) / barley).toBeGreaterThan(0.8);
    expect(margin('winterRye', 0.7) / barley).toBeLessThan(1.2);
    expect(margin('winterRye', 0.45)).toBeGreaterThan(margin('springBarley', 0.45)); // rye is for poor soil
    expect(margin('fieldBeans', 0.7) / barley).toBeGreaterThan(0.7);
    expect(margin('sugarBeet', 0.7) / barley).toBeGreaterThan(1.5);
    expect(margin('sugarBeet', 0.7) / barley).toBeLessThan(2.5);
    expect(margin('maize', 0.7) / barley).toBeGreaterThan(0.6);
    expect(margin('maize', 0.7) / barley).toBeLessThan(1.2);
  });

  it('untreated weeds, pests and disease cost a little on Relaxed and about twice that on Challenging', () => {
    const lost = (difficulty: 'cozy' | 'hard', spray: boolean) => {
      let sum = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const s = farm(seed);
        s.world.difficulty = difficulty;
        s.farms.p1.money = 5e6;
        grow(s, 'springBarley', { spray });
        sum += s.farms.p1.fields.f1.damage;
      }
      return sum / 6;
    };
    const cozy = lost('cozy', false);
    expect(cozy).toBeGreaterThan(0.02);
    expect(cozy).toBeLessThan(0.15);
    expect(lost('hard', false) / cozy).toBeGreaterThan(1.6);
    expect(lost('hard', false) / cozy).toBeLessThan(2.4);
    // Spraying the weeds early saves more than the herbicide costs.
    const saved = (cozy - lost('cozy', true)) * CROPS.springBarley.baseYield * COMMODITIES.barley.basePrice;
    expect(saved).toBeGreaterThan(SPRAYS.herbicide.perHa);
  });

  it('laying hens, dairy goats and beehives pay modestly', () => {
    const s = farm();
    s.farms.p1.money = 5e6;
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    expect(buildFence(s.world, s.farms.p1, 'f2')).toBeNull();
    waterField(s, 'f2');
    expect(buyAnimals(s.world, s.farms.p1, 'hen', 200, { kind: 'field', id: 'f2' })).toBeNull();
    expect(buyAnimals(s.world, s.farms.p1, 'goat', 10, { kind: 'field', id: 'f2' })).toBeNull();
    expect(buyAnimals(s.world, s.farms.p1, 'bees', 10, { kind: 'field', id: 'f1' })).toBeNull(); // no fence needed
    s.farms.p1.fields.f1.status = 'growing';
    s.farms.p1.fields.f1.crop = 'wildflowers';
    s.farms.p1.fields.f1.growth = 0.3;
    tickHours(s, 24 * 365);
    const sum = (...cats: string[]) => Object.values(s.farms.p1.ledger).reduce((a, y) => a + cats.reduce((b, c) => b + (y[c] ?? 0), 0), 0);
    const perHen = sum('Eggs', 'Egg costs') / 200;
    expect(perHen).toBeGreaterThan(60);
    expect(perHen).toBeLessThan(300);
    const perGoat = sum('Goat milk', 'Goat dairy costs') / 10;
    expect(perGoat).toBeGreaterThan(500);
    expect(perGoat).toBeLessThan(1_500);
    const hives = s.farms.p1.herds.find((h) => h.species === 'bees')!.count;
    const perHive = (sum('Honey') - hives * HONEY.winterFeed) / hives;
    expect(perHive).toBeGreaterThan(300);
    expect(perHive).toBeLessThan(2_500);
  });
});

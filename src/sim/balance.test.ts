// Balance guards: the ratios that keep the game calm and fair. If a tuning change breaks one,
// re-check the feel of the game before widening a band.
import { describe, expect, it } from 'vitest';
import { buildFence, buyAnimals, buyField, deliverContract, placeBuilding, sell, sellAnimals } from './commands';
import { startJob } from './jobs';
import { tickHours } from './tick';
import { annualLease, contractorPerHa, maxLoan } from './economy';
import { effectiveHa, soilFactor } from './crops';
import { farmNetWorth, yearResult } from './finance';
import { npcFarms, ownershipErrors, type Farm } from './state';
import { inWindow, toDate } from './calendar';
import {
  COMMODITIES,
  DIFFICULTY,
  HONEY,
  LEVELS,
  MACHINES,
  haPerHour,
  MILESTONE_SPECS,
  FISH,
  FISHING,
  FUEL,
  FUEL_PER_HA,
  REPAIR_SHARE,
  SPECIES,
  SPRAYS,
  CROPS,
  TREE,
  type CropId,
  type JobKind,
  type MachineType,
  type NodeId,
  type Species,
  PASTURE_AU_PER_HA,
} from './data';
import { PASTURE, farm, feedFields, fresh, grow, race, runUntil, waterField } from './testkit';

describe('balance guards', () => {
  /** Everything a farm has earned from farming so far: its results, less support payments and goal grants. */
  function operating(p: Farm): number {
    return Object.keys(p.ledger).reduce((a, y) => {
      const l = p.ledger[Number(y)];
      return a + yearResult(p, Number(y)) - (l['Grants'] ?? 0) - (l['Subsidies'] ?? 0) - (l['Farm visits'] ?? 0);
    }, 0);
  }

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
    feedFields(s);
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

  /** Know-how to learn a node and everything it needs, each once. */
  function pathCost(id: NodeId, seen = new Set<NodeId>()): number {
    if (seen.has(id)) return 0;
    seen.add(id);
    return TREE[id].cost + TREE[id].requires.reduce((a, r) => a + pathCost(r, seen), 0);
  }
  const startPoints = fresh().farms.p1.progress.points;
  const bookCost = (Object.keys(TREE) as NodeId[]).reduce((a, id) => a + TREE[id].cost, 0);

  // Balance guard: the deepest nodes are late-game. Even a perfect first year (every 1-point milestone and
  // all three goals) can't buy one.
  it('keeps the top of the farm book out of reach in the first year', () => {
    const firstYear = startPoints + MILESTONE_SPECS.filter((m) => m.points === 1).length + 3;
    for (const id of ['organic', 'dairy', 'farmhand', 'farmOffice'] as NodeId[]) {
      expect(pathCost(id), id).toBeGreaterThan(firstYear);
    }
  });

  // Balance guard: the whole book is a goal for many years. Finishing it takes most of the late milestones,
  // with about two goals met a year over nine years.
  it('makes the whole farm book a long-term goal', () => {
    const lifetime = startPoints + MILESTONE_SPECS.reduce((a, m) => a + m.points, 0) + 2 * 9;
    expect(bookCost / lifetime).toBeGreaterThan(0.8);
    expect(bookCost / lifetime).toBeLessThan(0.97);
    expect(LEVELS.at(-1)!.at).toBeLessThanOrEqual(lifetime);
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
    expect(margin('winterRapeseed', 0.7) / barley).toBeGreaterThan(1.3);
    expect(margin('winterRapeseed', 0.7) / barley).toBeLessThan(1.9);
    expect(margin('potatoes', 0.7) / barley).toBeGreaterThan(2);
    expect(margin('potatoes', 0.7) / barley).toBeLessThan(2.8);
  });

  it('gives every cereal a place: wheat on good soil, rye and oats on poor', () => {
    const barley = margin('springBarley', 0.7);
    expect(margin('winterWheat', 0.7) / barley).toBeGreaterThan(1.2);
    expect(margin('winterWheat', 0.7) / barley).toBeLessThan(1.4);
    expect(margin('winterRye', 0.45)).toBeGreaterThan(margin('winterWheat', 0.45));
    expect(margin('winterWheat', 0.7)).toBeGreaterThan(margin('winterRye', 0.7));
    expect(margin('oats', 0.45)).toBeGreaterThan(margin('springBarley', 0.45));
    expect(margin('springBarley', 0.7)).toBeGreaterThan(margin('oats', 0.7));
  });

  it('hay sold off the field pays about what barley does, not twice as much', () => {
    const hay = (seed: number) => {
      const s = farm(seed);
      const p = s.farms.p1;
      const f = p.fields.f1;
      p.money = 5e6;
      Object.assign(f, { status: 'grass', crop: 'grass', growth: 0.1 });
      for (let day = 0; day < 365; day++) {
        if (!f.jobId && f.growth >= 0.95) startJob(s.world, p, 'f1', 'mow', true);
        if (p.storage.hay > 0) sell(s.world, p, 'hay', p.storage.hay);
        tickHours(s, 24);
      }
      if (p.storage.hay > 0) sell(s.world, p, 'hay', p.storage.hay);
      return operating(p) / effectiveHa(p, f);
    };
    const barleyCycle = (seed: number) => {
      const s = farm(seed);
      const p = s.farms.p1;
      p.money = 5e6;
      p.fields.f1.history = ['winterRapeseed'];
      grow(s, 'springBarley', { spray: true });
      expect(startJob(s.world, p, 'f1', 'harvest', true)).toBeNull();
      runUntil(s, () => p.fields.f1.status === 'stubble', 40);
      sell(s.world, p, 'barley', p.storage.barley);
      return operating(p) / effectiveHa(p, p.fields.f1);
    };
    const perHa = [11, 12, 13].map(hay).reduce((a, b) => a + b, 0) / 3;
    const barley = [11, 12, 13].map(barleyCycle).reduce((a, b) => a + b, 0) / 3;
    expect(perHa / barley).toBeGreaterThan(0.6);
    expect(perHa / barley).toBeLessThan(1.3);
  });

  it('a cereal year’s diesel costs about what a flat 100 kr a hectare a job did', () => {
    const litres = (['plow', 'sow', 'spread', 'spray', 'harvest'] as const).reduce((a, k) => a + FUEL_PER_HA[k], 0);
    expect(litres * FUEL.basePrice).toBeGreaterThan(425);
    expect(litres * FUEL.basePrice).toBeLessThan(575);
  });

  it('owning machines pays back in six to ten years on a mid-sized farm', () => {
    /** Years for a set of machines to pay for itself against the contractor, wear repaired at the difficulty's rate. */
    const payback = (set: MachineType[], jobs: [Exclude<JobKind, 'water' | 'feed'>, MachineType][], ha: number, wearRate: number) => {
      const tractor = MACHINES.tractorSmall;
      let saved = 0;
      for (const [kind, type] of jobs) {
        const m = MACHINES[type];
        const hoursPerHa = 1 / haPerHour(m, m.needsTractor ? tractor.pull : 1);
        const wear = (m.price + (m.needsTractor ? tractor.price : 0)) * REPAIR_SHARE * wearRate * hoursPerHa;
        saved += contractorPerHa(kind) - FUEL_PER_HA[kind] * FUEL.basePrice - wear;
      }
      return set.reduce((a, t) => a + MACHINES[t].price, 0) / (saved * ha);
    };
    const basics = (rate: number) => payback(['tractorSmall', 'plow', 'seeder'], [['plow', 'plow'], ['sow', 'seeder']], 30, rate);
    const combine = (rate: number) => payback(['combine'], [['harvest', 'combine']], 80, rate);
    for (const rate of [DIFFICULTY.cozy.wearRate, DIFFICULTY.hard.wearRate]) {
      expect(basics(rate)).toBeGreaterThan(6);
      expect(basics(rate)).toBeLessThan(11);
      expect(combine(rate)).toBeGreaterThan(6);
      expect(combine(rate)).toBeLessThan(12);
    }
    // Contractors stay the better deal on a small farm.
    expect(payback(['tractorSmall', 'plow', 'seeder'], [['plow', 'plow'], ['sow', 'seeder']], 10, DIFFICULTY.cozy.wearRate)).toBeGreaterThan(20);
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
    feedFields(s);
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

  /** Net per head in a herd's second year, selling the young back down to the starting count each month. */
  function perHead(sp: Species, count: number, where: 'field' | 'building'): number {
    const s = farm(7);
    const p = s.farms.p1;
    p.money = 1e8;
    expect(buyField(s, p, PASTURE)).toBeNull();
    expect(buildFence(s.world, p, 'f2')).toBeNull();
    waterField(s, 'f2', 400);
    feedFields(s);
    let loc: { kind: 'field' | 'building'; id: string } = { kind: 'field', id: 'f2' };
    if (where === 'building') {
      const type = SPECIES[sp].housedIn!;
      expect(placeBuilding(s.world, p, type, 'f1', 9.92, 55.255, 0)).toBeNull();
      loc = { kind: 'building', id: p.buildings.find((b) => b.type === type)!.id };
    }
    expect(buyAnimals(s.world, p, sp, count, loc)).toBeNull();
    const h = p.herds.find((x) => x.species === sp)!;
    for (let day = 0; day < 730; day++) {
      if (toDate(s.world.hour).day === 1 && h.count > count) sellAnimals(s.world, p, h.id, h.count - count);
      tickHours(s, 24);
    }
    if (h.count > count) sellAnimals(s.world, p, h.id, h.count - count);
    const year = toDate(s.world.hour).year - 1;
    const l = p.ledger[year];
    return (yearResult(p, year) - (l['Grants'] ?? 0) - (l['Subsidies'] ?? 0) - (l['Farm visits'] ?? 0)) / count;
  }

  it('pigs and sheep pay modestly, young sold as weaners and lambs', () => {
    const pig = perHead('pig', 200, 'building');
    expect(pig).toBeGreaterThan(700);
    expect(pig).toBeLessThan(2_000);
    const pigOut = perHead('pig', 30, 'field');
    expect(pigOut).toBeLessThan(3_000);
    const ewe = perHead('sheep', 40, 'field');
    expect(ewe).toBeGreaterThan(400);
    expect(ewe).toBeLessThan(1_200);
  });

  it('free-range hens earn more than housed ones, but not a fortune per hectare', () => {
    const housed = perHead('hen', 1000, 'building');
    expect(housed).toBeGreaterThan(40);
    expect(housed).toBeLessThan(110);
    const free = perHead('hen', 300, 'field');
    expect(free).toBeGreaterThan(housed);
    expect(free).toBeLessThan(170);
    // A pasture full of hens (with the overstock allowed) earns no more than about 20,000 kr/ha.
    const perHa = (free * PASTURE_AU_PER_HA * 1.5) / SPECIES.hen.au;
    expect(perHa).toBeLessThan(22_000);
  });

  it('fish from the bay are a treat, not a living', () => {
    // Every day's catch for a whole year, which takes a player watching the sea all game long.
    const average = Object.values(FISH).reduce((t, f) => t + f.chance * ((f.value[0] + f.value[1]) / 2), 0);
    expect(Object.values(FISH).reduce((t, f) => t + f.chance, 0)).toBeCloseTo(1);
    expect(FISHING.perDay * average * 365).toBeLessThan(120_000);
    expect(Math.max(...Object.values(FISH).map((f) => f.value[1]))).toBeLessThanOrEqual(300);
  });
});

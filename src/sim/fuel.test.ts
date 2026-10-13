import { describe, expect, it } from 'vitest';
import { apply } from './apply';
import { buyMachine, demolishBuilding, placeBuilding } from './commands';
import { BUILDINGS, FUEL, FUEL_PER_HA } from './data';
import { DRIFT_MAX, DRIFT_MIN, fuelPrice } from './economy';
import { toDate } from './calendar';
import { buyFuel, fuelCapacity, jobLitres, planFuel } from './fuel';
import { startJob } from './jobs';
import { quoteJob } from './work';
import { newGame, PLAYER } from './state';
import { tickHours } from './tick';
import { HOME, farm, fresh, testContext } from './testkit';
import { effectiveHa } from './crops';

/** A farm with a tractor and a plough, ready to plough its home field. */
function ploughing() {
  const s = farm();
  const p1 = s.farms.p1;
  p1.money = 5_000_000;
  for (const m of ['tractorSmall', 'plow'] as const) expect(buyMachine(s.world, p1, m)).toBeNull();
  return s;
}

describe('diesel', () => {
  it('comes with the farmhouse: its yard tank starts full', () => {
    const s = fresh();
    expect(s.farms.p1.fuel).toBe(BUILDINGS.farmhouse.fuel);
    expect(fuelCapacity(s.farms.p1)).toBe(BUILDINGS.farmhouse.fuel);
  });

  it('burns by the hectare, ploughing more than spraying', () => {
    expect(jobLitres('plow', null, 10)).toBe(FUEL_PER_HA.plow * 10);
    expect(jobLitres('spray', null, 10)).toBeLessThan(jobLitres('plow', null, 10));
    expect(jobLitres('harvest', 'potatoes', 10)).toBeGreaterThan(jobLitres('harvest', 'winterWheat', 10));
    expect(jobLitres('harvest', 'winterWheat', 10, true)).toBe((FUEL_PER_HA.harvest + FUEL.baleLitres) * 10);
    expect(jobLitres('water', null, 10)).toBe(FUEL.tripLitres);
  });

  it('takes a job’s fuel from the tank, so own work costs nothing more while it lasts', () => {
    const s = ploughing();
    const p1 = s.farms.p1;
    const q = quoteJob(s.world, p1, p1.fields.f1, 'plow', false);
    expect(q.cost).toBe(0);
    const litres = FUEL_PER_HA.plow * effectiveHa(p1, p1.fields.f1);
    expect(q.fuel).toMatchObject({ litres, bought: 0 });
    const money = p1.money;
    const fuel = p1.fuel;
    expect(startJob(s.world, p1, 'f1', 'plow', false)).toBeNull();
    expect(p1.money).toBe(money);
    expect(p1.fuel).toBeCloseTo(fuel - litres);
  });

  it('buys what the tank lacks on the spot, for more than the day’s price, and says so', () => {
    const s = ploughing();
    const p1 = s.farms.p1;
    p1.fuel = 50;
    const litres = FUEL_PER_HA.plow * effectiveHa(p1, p1.fields.f1);
    const q = quoteJob(s.world, p1, p1.fields.f1, 'plow', false);
    const spot = Math.round((litres - 50) * Math.round(fuelPrice(s.world) * FUEL.shortfallFactor * 100) / 100);
    expect(q.fuel).toMatchObject({ fromTank: 50, cost: spot });
    expect(q.fuel!.bought).toBeCloseTo(litres - 50);
    expect(q.cost).toBe(spot);
    expect(spot).toBeGreaterThan((litres - 50) * fuelPrice(s.world));
    const money = p1.money;
    expect(startJob(s.world, p1, 'f1', 'plow', false)).toBeNull();
    expect(p1.fuel).toBe(0);
    expect(p1.money).toBe(money - spot);
    expect(Object.values(p1.ledger).some((y) => y.Fuel === -spot)).toBe(true);
    expect(p1.log.at(-1)!.msg).toMatch(/ran short/);
  });

  it('leaves contractors to bring their own', () => {
    const s = ploughing();
    const p1 = s.farms.p1;
    const fuel = p1.fuel;
    expect(quoteJob(s.world, p1, p1.fields.f1, 'plow', true).fuel).toBeUndefined();
    expect(startJob(s.world, p1, 'f1', 'plow', true)).toBeNull();
    expect(p1.fuel).toBe(fuel);
  });

  it('is bought into the tanks at the day’s price, up to what they hold', () => {
    const s = fresh();
    const p1 = s.farms.p1;
    p1.fuel = 500;
    const money = p1.money;
    expect(buyFuel(s.world, p1, 600)).toBeNull();
    expect(p1.fuel).toBe(1100);
    expect(p1.money).toBe(money - Math.round(600 * fuelPrice(s.world)));
    expect(buyFuel(s.world, p1, 1000)).toMatch(/only 400 L more/);
    expect(buyFuel(s.world, p1, 0)).toMatch(/how much/);
    expect(buyFuel(s.world, p1, -5)).toMatch(/how much/);
    expect(buyFuel(s.world, p1, NaN)).toMatch(/how much/);
    p1.money = 0;
    expect(buyFuel(s.world, p1, 100)).toBe('Not enough money.');
    p1.fuel = fuelCapacity(p1);
    expect(buyFuel(s.world, p1, 1)).toMatch(/full/);
  });

  it('needs a farmhouse to keep it in', () => {
    const s = newGame('test', 1);
    const ctx = testContext([HOME]);
    expect(apply(s, PLAYER, { type: 'startFarm', fieldId: 'f1' }, ctx)).toBeNull();
    expect(apply(s, PLAYER, { type: 'buyFuel', litres: 100 }, ctx)).toMatch(/farmhouse/);
    expect(apply(s, PLAYER, { type: 'buyFuel', litres: 'lots' } as never, ctx)).toBe('That action isn’t possible.');
  });

  it('can be stocked up in a diesel tank, which stays while it holds what the others can’t', () => {
    const s = farm();
    const p1 = s.farms.p1;
    p1.money = 5_000_000;
    expect(placeBuilding(s.world, p1, 'fuelTank', 'f1', 9.921, 55.255, 0)).toBeNull();
    expect(fuelCapacity(p1)).toBe(BUILDINGS.farmhouse.fuel! + BUILDINGS.fuelTank.fuel!);
    expect(buyFuel(s.world, p1, fuelCapacity(p1) - p1.fuel)).toBeNull();
    const tank = p1.buildings.find((b) => b.type === 'fuelTank')!;
    expect(demolishBuilding(s.world, p1, tank.id)).toMatch(/Use some diesel first/);
    p1.fuel = BUILDINGS.farmhouse.fuel!;
    expect(demolishBuilding(s.world, p1, tank.id)).toBeNull();
  });

  it('is locked behind the Fuel store in the farm book', () => {
    const s = fresh();
    s.farms.p1.money = 5_000_000;
    expect(placeBuilding(s.world, s.farms.p1, 'fuelTank', 'f1', 9.921, 55.255, 0)).toMatch(/Fuel store/);
  });

  it('drifts within its bounds, dearer in May than in November', () => {
    const s = farm(7);
    const may: number[] = [];
    const nov: number[] = [];
    for (let day = 0; day < 365 * 6; day++) {
      tickHours(s, 24);
      const p = fuelPrice(s.world);
      expect(p).toBeGreaterThanOrEqual(FUEL.basePrice * (1 - FUEL.seasonal) * DRIFT_MIN - 0.01);
      expect(p).toBeLessThanOrEqual(FUEL.basePrice * (1 + FUEL.seasonal) * DRIFT_MAX + 0.01);
      const { month } = toDate(s.world.hour);
      if (month === 5) may.push(p);
      if (month === 11) nov.push(p);
    }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(avg(may)).toBeGreaterThan(avg(nov));
    expect(s.world.fuelHistory.length).toBe(52);
  });

  it('plans fuel without changing anything', () => {
    const s = fresh();
    const p1 = s.farms.p1;
    const before = JSON.stringify(p1);
    expect(planFuel(s.world, p1, 99_999).bought).toBe(99_999 - p1.fuel);
    expect(JSON.stringify(p1)).toBe(before);
  });
});

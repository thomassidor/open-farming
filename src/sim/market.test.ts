// Buildings and land, the market, contracts and organic premiums, and the year's goals and events.
import { describe, expect, it } from 'vitest';
import { newGame } from './state';
import { acceptContract, buildFence, buyField, buyMachine, deliverContract, demolishBuilding, moveBuilding, placeBuilding, startOrganic, stopOrganic } from './commands';
import { fieldPrice, machinePrice, relocateCost } from './rules';
import { startJob } from './jobs';
import { tickHours } from './tick';
import { DRIFT_MAX, DRIFT_MIN, addMoney, landPrice, areaPayment, fenceCost, gradeLabel, organicStatus, price, salePrice, storageCapacity, store, updateMarket } from './economy';
import { harvestQuality } from './crops';
import { OFFER_DAYS } from './contracts';
import { goalEvent } from './goals';
import { toDate } from './calendar';
import { AREA_PAYMENT_PER_HA, MACHINES, DIFFICULTY, ECO_BONUS_PER_HA, ECONOMY, ORGANIC, QUALITY } from './data';
import { HOME, PASTURE, farm, runUntil } from './testkit';

describe('buildings, land and the market', () => {
  it('will not demolish a building whose machines or produce have nowhere to go', () => {
    const s = farm();
    s.farms.p1.money = 1e8;
    expect(placeBuilding(s.world, s.farms.p1, 'machineShed', 'f1', 9.92, 55.255, 0)).toBeNull();
    const shed = s.farms.p1.buildings.at(-1)!.id;
    for (let i = 0; i < 9; i++) expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    expect(demolishBuilding(s.world, s.farms.p1, shed)).toMatch(/machines/i);
    expect(placeBuilding(s.world, s.farms.p1, 'silo', 'f1', 9.92, 55.255, 0)).toBeNull();
    const silo = s.farms.p1.buildings.at(-1)!.id;
    s.farms.p1.storage.barley = storageCapacity(s.farms.p1) - 10;
    expect(demolishBuilding(s.world, s.farms.p1, silo)).toMatch(/produce/i);
    s.farms.p1.storage.barley = 0;
    expect(demolishBuilding(s.world, s.farms.p1, silo)).toBeNull();
  });

  it('moves a building for a fee, keeping what is inside', () => {
    const s = farm();
    s.farms.p1.money = 1e7;
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    expect(placeBuilding(s.world, s.farms.p1, 'machineShed', 'f1', 9.92, 55.255, 0)).toBeNull();
    const shed = s.farms.p1.buildings.at(-1)!;
    expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    const before = s.farms.p1.money;
    expect(moveBuilding(s.world, s.farms.p1, shed.id, 'f2', 9.93, 55.265, 30)).toBeNull();
    expect(before - s.farms.p1.money).toBe(relocateCost('machineShed'));
    expect(shed).toMatchObject({ fieldId: 'f2', lon: 9.93, lat: 55.265, rotation: 30 });
    expect(s.farms.p1.machines).toHaveLength(1);
    // the farmhouse costs nothing to build, but moving it is not free
    expect(relocateCost('farmhouse')).toBeGreaterThan(0);
  });

  it('charges fences by the metre', () => {
    expect(fenceCost(1000)).toBe(1000 * ECONOMY.fencePerMetre);
    const s = farm();
    const before = s.farms.p1.money;
    expect(buildFence(s.world, s.farms.p1, 'f1')).toBeNull();
    expect(before - s.farms.p1.money).toBe(fenceCost(HOME.perimeterM));
    expect(buildFence(s.world, s.farms.p1, 'f1')).toMatch(/already/i);
  });

  it('keeps market drift within bounds over many years', () => {
    const s = newGame('test', 7);
    for (let i = 0; i < 365 * 20; i++) updateMarket(s.world);
    for (const v of [...Object.values(s.world.priceDrift), s.world.livestockDrift]) {
      expect(v).toBeGreaterThanOrEqual(DRIFT_MIN);
      expect(v).toBeLessThanOrEqual(DRIFT_MAX);
    }
  });
});

describe('market and contracts', () => {
  it('grades a harvest by health and fertility, and pays more for premium grain', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1, health: 1, nitrogen: 1.2, rotation: 1.1 });
    expect(harvestQuality(f)).toBeGreaterThanOrEqual(QUALITY.premium);
    f.nitrogen = 0;
    expect(harvestQuality(f)).toBeLessThan(QUALITY.feedGrade);
    f.nitrogen = 1.2;
    expect(startJob(s.world, s.farms.p1, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => f.status === 'stubble', 10);
    expect(gradeLabel(s.farms.p1.quality.barley)).toBe('Premium');
    expect(salePrice(s.world, s.farms.p1, 'barley')).toBeGreaterThan(price(s.world, 'barley'));
    // mixing in a feed-grade batch pulls the average down
    store(s.world, s.farms.p1, 'barley', s.farms.p1.storage.barley, 0.8);
    expect(s.farms.p1.quality.barley).toBeLessThan(1);
  });

  it('offers contracts, takes deliveries, and charges the penalty on what is missing', () => {
    const s = farm();
    expect(s.farms.p1.contracts.length).toBeGreaterThanOrEqual(2);
    expect(s.farms.p1.contracts.every((c) => !c.accepted && c.pricePerT > price(s.world, c.commodity))).toBe(true);
    const c = s.farms.p1.contracts[0];
    expect(acceptContract(s.world, s.farms.p1, c.id)).toBeNull();
    expect(deliverContract(s.world, s.farms.p1, c.id)).toMatch(/nothing/i);
    s.farms.p1.storage[c.commodity] = c.tonnes / 2;
    const before = s.farms.p1.money;
    expect(deliverContract(s.world, s.farms.p1, c.id)).toBeNull();
    expect(s.farms.p1.money - before).toBeCloseTo((c.tonnes / 2) * c.pricePerT);
    // the open offers lapse after a month; the signed one waits for its deadline
    tickHours(s, 24 * (OFFER_DAYS + 2));
    expect(s.farms.p1.contracts.filter((x) => !x.accepted)).toHaveLength(0);
    expect(s.farms.p1.contracts).toContain(c);
    const fine = Math.round((c.tonnes / 2) * c.pricePerT * DIFFICULTY.cozy.contractPenalty);
    runUntil(s, () => !s.farms.p1.contracts.includes(c), 300);
    expect(s.farms.p1.ledger[1]['Contract penalties']).toBeCloseTo(-fine);
  });

  it('pays the EU area payment on 1 December, with a bonus for green cover', () => {
    const s = farm();
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    const expected = (HOME.ha + PASTURE.ha) * AREA_PAYMENT_PER_HA + PASTURE.ha * ECO_BONUS_PER_HA;
    expect(areaPayment(s.farms.p1)).toBe(expected);
    runUntil(s, () => toDate(s.world.hour).month === 12, 300);
    tickHours(s, 1);
    expect(s.farms.p1.ledger[1]['Subsidies']).toBeGreaterThan(0);
  });

  it('organic farms use no fertiliser and sell at a premium once converted', () => {
    const s = farm();
    expect(startOrganic(s.world, s.farms.p1)).toBeNull();
    expect(startJob(s.world, s.farms.p1, 'f1', 'spread', true)).toMatch(/organic/i);
    s.farms.p1.storage.wheat = 10;
    const conventional = price(s.world, 'wheat');
    s.world.hour += 365 * 24 * ORGANIC.conversionYears;
    expect(organicStatus(s.world, s.farms.p1)).toBe('certified');
    expect(salePrice(s.world, s.farms.p1, 'wheat') / price(s.world, 'wheat')).toBeCloseTo(ORGANIC.cropPremium);
    expect(conventional).toBeGreaterThan(0);
    expect(stopOrganic(s.world, s.farms.p1)).toBeNull();
    expect(organicStatus(s.world, s.farms.p1)).toBe('none');
  });

  it('keeps a year of weekly prices', () => {
    const s = farm();
    tickHours(s, 24 * 500);
    expect(s.world.priceHistory.wheat.length).toBe(52);
  });
});

describe('goals and events', () => {
  it('sets three goals and pays a grant when one is met', () => {
    const s = farm();
    expect(s.farms.p1.goals).toHaveLength(3);
    expect(new Set(s.farms.p1.goals.map((g) => g.kind)).size).toBe(3);
    s.farms.p1.goals = [{ ...s.farms.p1.goals[0], kind: 'harvest', target: 20, progress: 0, done: false }];
    goalEvent(s.world, s.farms.p1, { kind: 'harvest', tonnes: 25 });
    expect(s.farms.p1.goals[0].done).toBe(true);
    expect(s.farms.p1.ledger[1]['Grants']).toBe(s.farms.p1.goals[0].reward);
    goalEvent(s.world, s.farms.p1, { kind: 'harvest', tonnes: 25 }); // paid once only
    expect(s.farms.p1.ledger[1]['Grants']).toBe(s.farms.p1.goals[0].reward);
  });

  it('settles the profit goal at new year and sets new goals', () => {
    const s = farm();
    s.farms.p1.goals = [{ id: 'gx', kind: 'profit', text: 'End the year with a profit', target: 1, progress: 0, reward: 40_000, done: false }];
    addMoney(s.world, s.farms.p1, 100_000, 'Crop sales');
    runUntil(s, () => toDate(s.world.hour).year === 2, 370);
    expect(s.farms.p1.ledger[2]['Grants']).toBe(40_000);
    expect(s.farms.p1.goals).toHaveLength(3);
    expect(s.farms.p1.goals.every((g) => !g.done || g.kind !== 'profit')).toBe(true);
  });

  it('dealer sales and retiring neighbours make things cheaper while they last', () => {
    const s = farm();
    s.farms.p1.offers = [
      { id: 'o1', kind: 'machines', discount: 0.15, until: s.world.hour + 48 },
      { id: 'o2', kind: 'land', discount: 0.1, until: s.world.hour + 48 },
    ];
    expect(machinePrice(s.world, s.farms.p1, 'plow')).toBe(Math.round(MACHINES.plow.price * 0.85));
    expect(fieldPrice(s.world, s.farms.p1, PASTURE)).toBe(Math.round(landPrice(PASTURE.ha, PASTURE.soil) * 0.9));
    const before = s.farms.p1.money;
    expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    expect(before - s.farms.p1.money).toBe(Math.round(MACHINES.plow.price * 0.85));
    tickHours(s, 72);
    expect(s.farms.p1.offers).toHaveLength(0);
    expect(machinePrice(s.world, s.farms.p1, 'plow')).toBe(MACHINES.plow.price);
  });
});

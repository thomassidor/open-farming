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
    s.money = 1e8;
    expect(placeBuilding(s, 'machineShed', 'f1', 9.92, 55.255, 0)).toBeNull();
    const shed = s.buildings.at(-1)!.id;
    for (let i = 0; i < 9; i++) expect(buyMachine(s, 'plow')).toBeNull();
    expect(demolishBuilding(s, shed)).toMatch(/machines/i);
    expect(placeBuilding(s, 'silo', 'f1', 9.92, 55.255, 0)).toBeNull();
    const silo = s.buildings.at(-1)!.id;
    s.storage.barley = storageCapacity(s) - 10;
    expect(demolishBuilding(s, silo)).toMatch(/produce/i);
    s.storage.barley = 0;
    expect(demolishBuilding(s, silo)).toBeNull();
  });

  it('moves a building for a fee, keeping what is inside', () => {
    const s = farm();
    s.money = 1e7;
    expect(buyField(s, PASTURE)).toBeNull();
    expect(placeBuilding(s, 'machineShed', 'f1', 9.92, 55.255, 0)).toBeNull();
    const shed = s.buildings.at(-1)!;
    expect(buyMachine(s, 'plow')).toBeNull();
    const before = s.money;
    expect(moveBuilding(s, shed.id, 'f2', 9.93, 55.265, 30)).toBeNull();
    expect(before - s.money).toBe(relocateCost('machineShed'));
    expect(shed).toMatchObject({ fieldId: 'f2', lon: 9.93, lat: 55.265, rotation: 30 });
    expect(s.machines).toHaveLength(1);
    // the farmhouse costs nothing to build, but moving it is not free
    expect(relocateCost('farmhouse')).toBeGreaterThan(0);
  });

  it('charges fences by the metre', () => {
    expect(fenceCost(1000)).toBe(1000 * ECONOMY.fencePerMetre);
    const s = farm();
    const before = s.money;
    expect(buildFence(s, 'f1')).toBeNull();
    expect(before - s.money).toBe(fenceCost(HOME.perimeterM));
    expect(buildFence(s, 'f1')).toMatch(/already/i);
  });

  it('keeps market drift within bounds over many years', () => {
    const s = newGame('test', 7);
    for (let i = 0; i < 365 * 20; i++) updateMarket(s);
    for (const v of [...Object.values(s.priceDrift), s.livestockDrift]) {
      expect(v).toBeGreaterThanOrEqual(DRIFT_MIN);
      expect(v).toBeLessThanOrEqual(DRIFT_MAX);
    }
  });
});

describe('market and contracts', () => {
  it('grades a harvest by health and fertility, and pays more for premium grain', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1, health: 1, nitrogen: 1.2, rotation: 1.1 });
    expect(harvestQuality(f)).toBeGreaterThanOrEqual(QUALITY.premium);
    f.nitrogen = 0;
    expect(harvestQuality(f)).toBeLessThan(QUALITY.feedGrade);
    f.nitrogen = 1.2;
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => f.status === 'stubble', 10);
    expect(gradeLabel(s.quality.barley)).toBe('Premium');
    expect(salePrice(s, 'barley')).toBeGreaterThan(price(s, 'barley'));
    // mixing in a feed-grade batch pulls the average down
    store(s, 'barley', s.storage.barley, 0.8);
    expect(s.quality.barley).toBeLessThan(1);
  });

  it('offers contracts, takes deliveries, and charges the penalty on what is missing', () => {
    const s = farm();
    expect(s.contracts.length).toBeGreaterThanOrEqual(2);
    expect(s.contracts.every((c) => !c.accepted && c.pricePerT > price(s, c.commodity))).toBe(true);
    const c = s.contracts[0];
    expect(acceptContract(s, c.id)).toBeNull();
    expect(deliverContract(s, c.id)).toMatch(/nothing/i);
    s.storage[c.commodity] = c.tonnes / 2;
    const before = s.money;
    expect(deliverContract(s, c.id)).toBeNull();
    expect(s.money - before).toBeCloseTo((c.tonnes / 2) * c.pricePerT);
    // the open offers lapse after a month; the signed one waits for its deadline
    tickHours(s, 24 * (OFFER_DAYS + 2));
    expect(s.contracts.filter((x) => !x.accepted)).toHaveLength(0);
    expect(s.contracts).toContain(c);
    const fine = Math.round((c.tonnes / 2) * c.pricePerT * DIFFICULTY.cozy.contractPenalty);
    runUntil(s, () => !s.contracts.includes(c), 300);
    expect(s.ledger[1]['Contract penalties']).toBeCloseTo(-fine);
  });

  it('pays the EU area payment on 1 December, with a bonus for green cover', () => {
    const s = farm();
    expect(buyField(s, PASTURE)).toBeNull();
    const expected = (HOME.ha + PASTURE.ha) * AREA_PAYMENT_PER_HA + PASTURE.ha * ECO_BONUS_PER_HA;
    expect(areaPayment(s)).toBe(expected);
    runUntil(s, () => toDate(s.hour).month === 12, 300);
    tickHours(s, 1);
    expect(s.ledger[1]['Subsidies']).toBeGreaterThan(0);
  });

  it('organic farms use no fertiliser and sell at a premium once converted', () => {
    const s = farm();
    expect(startOrganic(s)).toBeNull();
    expect(startJob(s, 'f1', 'spread', true)).toMatch(/organic/i);
    s.storage.wheat = 10;
    const conventional = price(s, 'wheat');
    s.hour += 365 * 24 * ORGANIC.conversionYears;
    expect(organicStatus(s)).toBe('certified');
    expect(salePrice(s, 'wheat') / price(s, 'wheat')).toBeCloseTo(ORGANIC.cropPremium);
    expect(conventional).toBeGreaterThan(0);
    expect(stopOrganic(s)).toBeNull();
    expect(organicStatus(s)).toBe('none');
  });

  it('keeps a year of weekly prices', () => {
    const s = farm();
    tickHours(s, 24 * 500);
    expect(s.priceHistory.wheat.length).toBe(52);
  });
});

describe('goals and events', () => {
  it('sets three goals and pays a grant when one is met', () => {
    const s = farm();
    expect(s.goals).toHaveLength(3);
    expect(new Set(s.goals.map((g) => g.kind)).size).toBe(3);
    s.goals = [{ ...s.goals[0], kind: 'harvest', target: 20, progress: 0, done: false }];
    goalEvent(s, { kind: 'harvest', tonnes: 25 });
    expect(s.goals[0].done).toBe(true);
    expect(s.ledger[1]['Grants']).toBe(s.goals[0].reward);
    goalEvent(s, { kind: 'harvest', tonnes: 25 }); // paid once only
    expect(s.ledger[1]['Grants']).toBe(s.goals[0].reward);
  });

  it('settles the profit goal at new year and sets new goals', () => {
    const s = farm();
    s.goals = [{ id: 'gx', kind: 'profit', text: 'End the year with a profit', target: 1, progress: 0, reward: 40_000, done: false }];
    addMoney(s, 100_000, 'Crop sales');
    runUntil(s, () => toDate(s.hour).year === 2, 370);
    expect(s.ledger[2]['Grants']).toBe(40_000);
    expect(s.goals).toHaveLength(3);
    expect(s.goals.every((g) => !g.done || g.kind !== 'profit')).toBe(true);
  });

  it('dealer sales and retiring neighbours make things cheaper while they last', () => {
    const s = farm();
    s.offers = [
      { id: 'o1', kind: 'machines', discount: 0.15, until: s.hour + 48 },
      { id: 'o2', kind: 'land', discount: 0.1, until: s.hour + 48 },
    ];
    expect(machinePrice(s, 'plow')).toBe(Math.round(MACHINES.plow.price * 0.85));
    expect(fieldPrice(s, PASTURE)).toBe(Math.round(landPrice(PASTURE.ha, PASTURE.soil) * 0.9));
    const before = s.money;
    expect(buyMachine(s, 'plow')).toBeNull();
    expect(before - s.money).toBe(Math.round(MACHINES.plow.price * 0.85));
    tickHours(s, 72);
    expect(s.offers).toHaveLength(0);
    expect(machinePrice(s, 'plow')).toBe(MACHINES.plow.price);
  });
});

import { describe, expect, it } from 'vitest';
import { SAVE_VERSION, newGame, rivalOwner, type FieldInfo, type GameState } from './state';
import { acceptContract, buildFence, buyAnimals, buyField, leaseField, buyMachine, deliverContract, demolishBuilding, fieldPrice, machinePrice, moveBuilding, placeBuilding, relocateCost, repairCost, repairMachine, resaleValue, repayLoan, sell, sellAnimals, takeLoan, setSowReminder, startFarm, startOrganic, stopOrganic } from './commands';
import { contractorWait, jobBlocker, jobPhase, jobStint, jobWorking, quoteJob, startJob } from './jobs';
import { tickHour, tickHours } from './tick';
import { canWork, nextMoisture } from './weather';
import { DRIFT_MAX, DRIFT_MIN, MONTHS_KEPT, addMoney, annualLease, landPrice, areaPayment, maxLoan, startBudget, fenceCost, gradeLabel, organicStatus, price, salePrice, storageCapacity, store, updateMarket } from './economy';
import { dailyCrops, effectiveHa, expectedYield, harvestQuality, limeFactor, pollinationFactor, rotationFactor, soilFactor } from './crops';
import { outbreakReduction } from './protection';
import { OFFER_DAYS } from './contracts';
import { goalEvent, yearResult } from './goals';
import { CATEGORY_GROUPS, WEEKS_KEPT, sampleFinance, statement } from './finance';
import { inWindow, monthIndex, toDate } from './calendar';
import { AREA_PAYMENT_PER_HA, COMMODITIES, CONTRACTOR_PER_HA, CONTRACTOR_POTATO_HARVEST_PER_HA, HONEY, LIME, SPRAYS, SPREADS, WILDFLOWER_BONUS_PER_HA, CROPS, MACHINES, type CropId, DIFFICULTY, ECO_BONUS_PER_HA, ECONOMY, FERTILISER_PER_HA, MANURE_PER_HA, N_MAX, ORGANIC, QUALITY, SPECIES, WEANER_PRICE, WET_SOIL } from './data';
import { manureCapacity, spaceFor } from './animals';
import { deserialize, serialize } from '../save/persistence';
import { checkMilestones, learnNode, unlockAll, isUnlocked, MILESTONES, LEVELS, farmLevel } from './progress';
import { addRivals, chooseCrop, playerNetWorth, rivalMaxLoan, rivalNetWorth, standings, type RivalSeed } from './rivals';

const HOME: FieldInfo = { id: 'f1', ha: 10, soil: 0.8, perimeterM: 1300, realCrop: 'Vårbyg' };
const PASTURE: FieldInfo = { id: 'f2', ha: 5, soil: 0.6, perimeterM: 900, realCrop: 'Permanent græs, normalt udbytte' };

/** A farm that has learned the whole farm book, as most tests are about farming, not progression. */
function farm(seed = 42): GameState {
  const s = newGame('test', seed);
  unlockAll(s);
  expect(startFarm(s, HOME)).toBeNull();
  debtFree(s);
  expect(placeBuilding(s, 'farmhouse', 'f1', 9.92, 55.255, 0)).toBeNull();
  return s;
}

/** Most tests are about farming, not the start loan: as if the home field were paid for, with the savings in hand. */
function debtFree(s: GameState) {
  s.money = ECONOMY.startMoney;
  s.loan = 0;
  s.startLoanLeft = 0;
}

/** Run until the predicate holds, failing after `maxDays`. */
function runUntil(s: GameState, pred: () => boolean, maxDays: number) {
  for (let i = 0; i < maxDays * 24; i++) {
    if (pred()) return;
    tickHours(s, 1);
  }
  throw new Error('condition not reached');
}

describe('calendar', () => {
  it('starts on 1 March, year 1', () => {
    const d = toDate(6);
    expect(d).toMatchObject({ year: 1, month: 3, day: 1, hour: 6 });
  });

  it('has no leap days, so sow windows keep their dates every year', () => {
    const day = (n: number) => toDate(n * 24 + 12);
    // 1 March of year 2 is 365 days after the start; 5 May is 65 days after that
    expect(day(364)).toMatchObject({ year: 2, month: 2, day: 28 });
    expect(day(365)).toMatchObject({ year: 2, month: 3, day: 1 });
    const may5 = day(365 + 65);
    expect(may5).toMatchObject({ year: 2, month: 5, day: 5, dayOfYear: 125 });
    expect(inWindow(may5.dayOfYear, CROPS.springBarley.sowWindow)).toBe(true);
  });
});

describe('crop lifecycle', () => {
  it('ploughs, sows barley in spring, grows, harvests into storage and sells', () => {
    const s = farm();
    expect(s.fields.f1.status).toBe('stubble');
    expect(startJob(s, 'f1', 'plow', true)).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'plowed', 10);
    expect(startJob(s, 'f1', 'sow', true, 'springBarley')).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'growing', 10);
    expect(s.fields.f1.sowFactor).toBe(1);

    runUntil(s, () => s.fields.f1.status === 'ripe', 220);
    const ripe = toDate(s.hour);
    expect(ripe.month).toBeGreaterThanOrEqual(7);
    expect(ripe.month).toBeLessThanOrEqual(9);

    const expected = expectedYield(s, s.fields.f1);
    // 10 ha * 6 t/ha * soil factor ~1.06 * health
    expect(expected).toBeGreaterThan(45);
    expect(expected).toBeLessThan(70);

    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'stubble', 10);
    const stored = s.storage.barley;
    expect(stored).toBeGreaterThan(0);
    expect(stored).toBeLessThanOrEqual(storageCapacity(s));

    const before = s.money;
    expect(sell(s, 'barley', stored)).toBeNull();
    expect(s.money).toBeGreaterThan(before);
    expect(s.storage.barley).toBe(0);
  });

  it('penalises sowing out of season and without ploughing', () => {
    const s = farm();
    s.hour += 24 * 120; // late June
    expect(startJob(s, 'f1', 'sow', true, 'winterWheat')).toBeNull();
    expect(s.fields.f1.sowFactor).toBeCloseTo(0.55 * 0.85);
  });

  it('a poor grass sowing thins the first cut only', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { crop: 'grass', status: 'grass', growth: 1, health: 1, sowFactor: 1 });
    const full = expectedYield(s, f);
    f.sowFactor = 0.55 * 0.85;
    expect(expectedYield(s, f)).toBeCloseTo(full * 0.55 * 0.85);
    expect(startJob(s, 'f1', 'mow', true)).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.sowFactor).toBe(1);
  });

  it('reminds you once, in the morning, when a sowing window opens', () => {
    const s = farm();
    // 1 March: winter wheat is out of season until its autumn window
    expect(inWindow(toDate(s.hour).dayOfYear, CROPS.winterWheat.sowWindow)).toBe(false);
    expect(setSowReminder(s, 'f1', 'winterWheat', true)).toBeNull();
    runUntil(s, () => s.log.some((e) => e.kind === 'reminder' && e.fieldId), 300);
    const d = toDate(s.hour);
    expect(d.hour).toBe(6);
    expect(inWindow(d.dayOfYear, CROPS.winterWheat.sowWindow)).toBe(true);
    expect(s.log.at(-1)).toMatchObject({ kind: 'reminder', fieldId: 'f1' });
    expect(s.reminders).toHaveLength(0);
  });

  it('own machines need the right implement and a tractor', () => {
    const s = farm();
    expect(startJob(s, 'f1', 'plow', false)).toMatch(/plough/i);
    expect(buyMachine(s, 'plow')).toBeNull();
    expect(startJob(s, 'f1', 'plow', false)).toMatch(/tractor/i);
    expect(buyMachine(s, 'tractorSmall')).toBeNull();
    expect(startJob(s, 'f1', 'plow', false)).toBeNull();
    expect(s.machines.every((m) => m.jobId)).toBe(true);
    runUntil(s, () => s.fields.f1.status === 'plowed', 10);
    expect(s.machines.every((m) => !m.jobId)).toBe(true);
  });

  it('credits work exactly in the hours the map animates it', () => {
    const s = farm();
    s.hour += 10; // 16:00, so the job runs through an evening and a morning
    expect(startJob(s, 'f1', 'plow', true)).toBeNull();
    const job = s.jobs[s.fields.f1.jobId!];
    for (let i = 0; i < 48 && s.jobs[job.id]; i++) {
      const before = job.progress;
      const working = jobStint(s, job, 1).work > 0;
      tickHours(s, 1);
      expect(job.progress > before || !s.jobs[job.id]).toBe(working);
    }
  });

  it('waits overnight, drives out in the morning, then works', () => {
    const s = farm();
    s.hour += 16; // 22:00
    expect(startJob(s, 'f1', 'plow', true, null, { from: [9.94, 55.255], hours: 0.6 })).toBeNull();
    const job = s.jobs[s.fields.f1.jobId!];
    runUntil(s, () => toDate(s.hour).hour === 5, 1);
    expect(jobPhase(s, job, 0.5)).toEqual({ kind: 'queued' });
    tickHours(s, 1);
    // a fine morning: early in the first hour they are on the road, later at work
    s.weather = { ...s.weather, kind: 'sun', soilMoisture: 0.3 };
    expect(jobPhase(s, job, 0.3)).toMatchObject({ kind: 'driving' });
    expect(jobPhase(s, job, 0.9)).toMatchObject({ kind: 'working' });
    tickHours(s, 1);
    expect(job.travelH).toBe(0);
    expect(job.progress).toBeCloseTo(job.rate * 0.4);
  });
});

describe('economy', () => {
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

describe('animals', () => {
  it('needs a fence and grows the herd on pasture', () => {
    const s = farm();
    expect(buyField(s, PASTURE)).toBeNull();
    expect(s.fields.f2.status).toBe('grass');
    expect(buyAnimals(s, 'sheep', 10, { kind: 'field', id: 'f2' })).toMatch(/fence/i);
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'sheep', 10, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 60); // past 1 April
    expect(s.herds[0].count).toBeGreaterThan(10);
    expect(s.herds[0].health).toBeGreaterThan(0.7);
  });

  it('lets you sow grass, but not other crops, under grazing animals', () => {
    const s = farm();
    expect(buyField(s, { ...PASTURE, realCrop: 'Vårbyg' })).toBeNull();
    expect(s.fields.f2.status).toBe('stubble');
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'sheep', 10, { kind: 'field', id: 'f2' })).toBeNull();
    expect(startJob(s, 'f2', 'sow', true, 'springBarley')).toMatch(/animals/i);
    expect(startJob(s, 'f2', 'sow', true, 'grass')).toBeNull();
    tickHours(s, 24 * 3);
    expect(s.fields.f2.status).toBe('grass');
    expect(s.herds[0].location.id).toBe('f2');
  });

  it('only trades whole animals', () => {
    const s = farm();
    expect(buyField(s, PASTURE)).toBeNull();
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'sheep', 2.5, { kind: 'field', id: 'f2' })).toBeNull();
    expect(s.herds[0].count).toBe(2);
    expect(sellAnimals(s, s.herds[0].id, 0.5)).toBeNull();
    expect(s.herds[0].count).toBe(2);
  });

  it('uses stored feed even when the rest cannot be bought', () => {
    const s = farm();
    s.money = 1e7;
    expect(placeBuilding(s, 'pigsty', 'f1', 9.92, 55.255, 0)).toBeNull();
    const sty = s.buildings.at(-1)!.id;
    expect(buyAnimals(s, 'pig', 100, { kind: 'building', id: sty })).toBeNull();
    s.money = 0;
    s.storage.barley = 0.1; // about a third of the 0.28 t daily ration
    tickHours(s, 24);
    expect(s.storage.barley).toBe(0);
    const h = s.herds[0];
    expect(h.health).toBeLessThan(1);
    expect(h.health).toBeGreaterThan(1 - 0.04); // partly fed, so less than a full hungry day
  });

  it('dairy pays modestly, not a money printer', () => {
    const s = farm();
    s.money = 5e6;
    expect(buyField(s, PASTURE)).toBeNull();
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'cow', 10, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 365);
    let net = 0;
    for (const y of Object.values(s.ledger)) net += (y['Milk'] ?? 0) + (y['Dairy costs'] ?? 0) + (y['Feed'] ?? 0);
    const perCow = net / 10;
    expect(perCow).toBeGreaterThan(2_000);
    expect(perCow).toBeLessThan(8_000);
  });
});

describe('soil and rotation', () => {
  it('rewards a break crop and penalises the same family again, twice as hard on Challenging', () => {
    const cozy = DIFFICULTY.cozy.rotationPenalty;
    const hard = DIFFICULTY.hard.rotationPenalty;
    expect(rotationFactor(['winterRapeseed'], 'winterWheat', cozy)).toBeGreaterThan(1);
    expect(rotationFactor(['springBarley'], 'winterWheat', cozy)).toBeLessThan(1);
    expect(rotationFactor(['springBarley', 'springBarley'], 'springBarley', cozy)).toBeLessThan(rotationFactor(['springBarley'], 'springBarley', cozy));
    expect(1 - rotationFactor(['springBarley'], 'springBarley', hard)).toBeGreaterThanOrEqual(2 * (1 - rotationFactor(['springBarley'], 'springBarley', cozy)));
    // catch crops are invisible to the rotation, and grass is never penalised
    expect(rotationFactor(['springBarley', 'catchCrop'], 'springBarley', cozy)).toBe(rotationFactor(['springBarley'], 'springBarley', cozy));
    expect(rotationFactor(['grass'], 'grass', hard)).toBe(1);
    expect(rotationFactor(['potatoes', 'potatoes', 'potatoes'], 'potatoes', hard)).toBeGreaterThanOrEqual(0.5);
  });

  it('remembers the real crop, so barley on a barley field yields less', () => {
    const s = farm();
    expect(s.fields.f1.history).toEqual(['springBarley']);
    expect(startJob(s, 'f1', 'sow', true, 'springBarley')).toBeNull();
    expect(s.fields.f1.rotation).toBeCloseTo(1 - DIFFICULTY.cozy.rotationPenalty);
  });

  it('a harvest takes nitrogen out; fertiliser and a ploughed-in catch crop put it back', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1 });
    const n0 = f.nitrogen;
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => f.status === 'stubble', 10);
    expect(f.nitrogen).toBeLessThan(n0 - 0.25);
    expect(f.history.at(-1)).toBe('springBarley');

    const before = s.money;
    const n1 = f.nitrogen;
    expect(startJob(s, 'f1', 'spread', true)).toBeNull();
    expect(s.ledger[1]['Fertiliser']).toBeCloseTo(-FERTILISER_PER_HA * effectiveHa(s, f));
    expect(before - s.money).toBeGreaterThan(FERTILISER_PER_HA * 10);
    runUntil(s, () => !f.jobId, 10);
    expect(f.nitrogen).toBeGreaterThan(n1 + 0.3);

    Object.assign(f, { status: 'growing', crop: 'catchCrop', growth: 1 });
    expect(startJob(s, 'f1', 'sow', true, 'springBarley')).toMatch(/catch crop/i);
    expect(startJob(s, 'f1', 'harvest', true)).toMatch(/nothing ripe/i);
    const n2 = f.nitrogen;
    expect(startJob(s, 'f1', 'plow', true)).toBeNull();
    runUntil(s, () => f.status === 'plowed', 10);
    expect(f.nitrogen).toBeGreaterThan(n2 + 0.2);
  });

  it('will not spread on a crop that is too far grown', () => {
    const s = farm();
    Object.assign(s.fields.f1, { status: 'growing', crop: 'springBarley', growth: 0.6 });
    expect(startJob(s, 'f1', 'spread', true)).toMatch(/too far grown/i);
  });

  it('keeps fertility within bounds over 20 years of grass, cropping and fertiliser', () => {
    const s = farm();
    s.money = 1e9;
    expect(buyField(s, PASTURE)).toBeNull();
    for (let y = 0; y < 20; y++) {
      for (const id of ['f1', 'f2']) {
        const f = s.fields[id];
        if (!f.jobId) {
          if (f.status === 'ripe') startJob(s, id, 'harvest', true);
          else if (f.status === 'stubble' || f.status === 'plowed') startJob(s, id, 'sow', true, 'springBarley');
          else if (f.status === 'grass' && f.growth > 0.5) startJob(s, id, 'mow', true);
          if (!f.jobId && y % 2 === 0) startJob(s, id, 'spread', true);
        }
      }
      for (let d = 0; d < 365; d += 7) {
        tickHours(s, 24 * 7);
        for (const f of Object.values(s.fields)) {
          expect(f.nitrogen).toBeGreaterThanOrEqual(0);
          expect(f.nitrogen).toBeLessThanOrEqual(N_MAX);
        }
      }
    }
  });
});

describe('livestock and crops', () => {
  function shed(s: GameState) {
    s.money = 1e8;
    expect(placeBuilding(s, 'cowshed', 'f1', 9.92, 55.255, 0)).toBeNull();
    return s.buildings.at(-1)!.id;
  }

  it('housed cows fill the slurry store, and spreading manure feeds the soil', () => {
    const s = farm();
    const id = shed(s);
    expect(buyAnimals(s, 'cow', 50, { kind: 'building', id })).toBeNull();
    tickHours(s, 24 * 10);
    expect(s.manure).toBeCloseTo(50 * SPECIES.cow.manurePerDay * 10, 1);
    expect(s.ledger[1]['Bedding']).toBeLessThan(0); // no straw stored, so bedding is bought
    tickHours(s, 24 * 400);
    expect(s.manure).toBeLessThanOrEqual(manureCapacity(s));
    expect(s.log.some((e) => /manure store is full/i.test(e.msg))).toBe(true);

    const f = s.fields.f1;
    const n0 = f.nitrogen;
    const stock = s.manure;
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'manure' })).toBeNull();
    expect(s.manure).toBeCloseTo(stock - MANURE_PER_HA * effectiveHa(s, f));
    runUntil(s, () => !f.jobId, 10);
    expect(f.nitrogen).toBeGreaterThan(Math.min(N_MAX - 0.01, n0 + 0.2));
  });

  it('will not spread manure you do not have', () => {
    const s = farm();
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'manure' })).toMatch(/manure/i);
  });

  it('bales straw behind the combine, or chops it into the soil', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1 });
    expect(startJob(s, 'f1', 'harvest', false, null, null, { bale: true })).toMatch(/combine/i);
    expect(startJob(s, 'f1', 'harvest', true, null, null, { bale: true })).toBeNull();
    runUntil(s, () => f.status === 'stubble', 10);
    expect(s.storage.straw).toBeGreaterThan(20);

    // own machines: the baler needs a tractor of its own
    s.money = 1e8;
    expect(placeBuilding(s, 'machineShed', 'f1', 9.92, 55.255, 0)).toBeNull();
    expect(buyMachine(s, 'combine')).toBeNull();
    expect(buyMachine(s, 'baler')).toBeNull();
    Object.assign(f, { status: 'ripe', crop: 'oats', growth: 1 });
    expect(startJob(s, 'f1', 'harvest', false, null, null, { bale: true })).toMatch(/tractor/i);
    expect(buyMachine(s, 'tractorSmall')).toBeNull();
    expect(startJob(s, 'f1', 'harvest', false, null, null, { bale: true })).toBeNull();
    expect(s.machines.filter((m) => m.jobId)).toHaveLength(3);
  });

  it('dairy cows out in winter without shelter give less milk', () => {
    const milkIn = (sheltered: boolean) => {
      const s = farm(3);
      s.money = 1e8;
      expect(buyField(s, PASTURE)).toBeNull();
      expect(buildFence(s, 'f2')).toBeNull();
      if (sheltered) expect(placeBuilding(s, 'barn', 'f2', 9.92, 55.255, 0)).toBeNull();
      expect(buyAnimals(s, 'cow', 5, { kind: 'field', id: 'f2' })).toBeNull();
      s.hour += 24 * 275; // 1 December
      const before = s.ledger[1]?.['Milk'] ?? 0;
      tickHours(s, 24 * 10);
      return (s.ledger[1]['Milk'] ?? 0) - before;
    };
    const open = milkIn(false);
    const roof = milkIn(true);
    expect(open).toBeLessThan(roof * (1 - DIFFICULTY.cozy.winterMilkLoss) + 1);
  });

  it('beef cows calve in April and the weaners are sold in October', () => {
    const s = farm();
    expect(buyField(s, PASTURE)).toBeNull();
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'beef', 8, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 45); // mid-April
    const h = s.herds[0];
    expect(h.calves).toBeGreaterThan(4);
    expect(h.count).toBe(8);
    const before = s.ledger[1]['Livestock'];
    tickHours(s, 24 * 185); // past 1 October
    expect(h.calves).toBe(0);
    expect(s.ledger[1]['Livestock'] - before).toBeGreaterThan(4 * WEANER_PRICE * 0.6);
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

  it('leased barley after a break crop pays a living, not a fortune', () => {
    // Averaged over a few seeds, so one year's price luck doesn't decide it.
    const perHa = [11, 12, 13, 14].map(leasedBarleyPerHa).reduce((a, b) => a + b, 0) / 4;
    expect(perHa).toBeGreaterThan(1_500); // about 1,800–2,700 kr/ha after a 3.5% lease, depending on prices
    expect(perHa).toBeLessThan(8_000);
  });

  /** One season of barley after rapeseed, done by contractors, net per hectare after a lease. */
  function leasedBarleyPerHa(seed: number): number {
    const s = farm(seed);
    const f = s.fields.f1;
    f.history = ['winterRapeseed'];
    expect(startJob(s, 'f1', 'plow', true)).toBeNull();
    runUntil(s, () => f.status === 'plowed', 10);
    expect(startJob(s, 'f1', 'spread', true)).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(startJob(s, 'f1', 'sow', true, 'springBarley')).toBeNull();
    // A sensible farmer sprays the weeds once they show.
    runUntil(s, () => f.weeds > 0.15 && !f.jobId, 60);
    expect(startJob(s, 'f1', 'spray', true, null, null, { product: 'herbicide' })).toBeNull();
    runUntil(s, () => f.status === 'ripe', 220);
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => f.status === 'stubble', 20);
    expect(sell(s, 'barley', s.storage.barley)).toBeNull();
    runUntil(s, () => toDate(s.hour).month === 12, 200);
    tickHours(s, 1);
    const net = yearResult(s, 1);
    return (net - annualLease(f.value)) / effectiveHa(s, f);
  }
});

describe('weather risk and machinery', () => {
  it('soil moisture stays in bounds, and a wet spell stops ploughing', () => {
    let m = 0.5;
    for (let i = 0; i < 100; i++) {
      m = nextMoisture(m, i % 3 ? 'storm' : 'sun');
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(1);
    }
    expect(nextMoisture(nextMoisture(nextMoisture(0.5, 'rain'), 'rain'), 'rain')).toBeGreaterThan(WET_SOIL.work);
    expect(nextMoisture(0.5, 'rain')).toBeLessThan(WET_SOIL.work); // one wet day doesn't stop work
    expect(canWork({ kind: 'cloud', soilMoisture: 0.95 }, 'plow')).toBe(false);
    expect(canWork({ kind: 'cloud', soilMoisture: 0.87 }, 'harvest')).toBe(true);
    expect(canWork({ kind: 'rain', soilMoisture: 0.2 }, 'harvest')).toBe(false);
    expect(canWork({ kind: 'rain', soilMoisture: 0.2 }, 'plow')).toBe(true);
  });

  it('hard frost hurts small winter crops, and storms flatten ripe grain', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'growing', crop: 'winterWheat', growth: 0.05, health: 1 });
    s.weather = { ...s.weather, kind: 'frost' };
    dailyCrops(s, toDate(s.hour));
    expect(f.health).toBeCloseTo(1 - DIFFICULTY.cozy.frostKill + 0.002, 2);
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1, health: 1 });
    s.weather = { ...s.weather, kind: 'storm' };
    dailyCrops(s, toDate(s.hour));
    expect(f.health).toBeLessThan(1 - DIFFICULTY.cozy.stormLodging + 0.001);
  });

  it('grain from wet ground has to be dried', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1 });
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    const job = s.jobs[f.jobId!];
    for (let i = 0; i < 24 * 20 && s.jobs[job.id]; i++) {
      s.weather = { ...s.weather, kind: 'cloud', soilMoisture: 0.7 };
      tickHour(s);
    }
    expect(f.status).toBe('stubble');
    expect(s.ledger[1]['Drying']).toBeLessThan(0);
  });

  it('machines wear with work, stay within bounds, and a service restores them', () => {
    const s = farm();
    s.money = 1e8;
    expect(buyMachine(s, 'plow')).toBeNull();
    expect(buyMachine(s, 'tractorSmall')).toBeNull();
    const [plough, tractor] = s.machines;
    expect(startJob(s, 'f1', 'plow', false)).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'plowed', 20);
    expect(plough.condition).toBeLessThan(1);
    expect(plough.hours).toBeGreaterThan(5);
    expect(tractor.hours).toBeCloseTo(plough.hours);
    plough.condition = 0.4;
    const cost = repairCost(plough);
    const before = s.money;
    expect(repairMachine(s, plough.id)).toBeNull();
    expect(before - s.money).toBe(cost);
    expect(plough.condition).toBe(1);
    expect(repairMachine(s, plough.id)).toMatch(/perfect/i);
    plough.condition = 0;
    expect(resaleValue(plough)).toBeCloseTo(plough.boughtFor * ECONOMY.machineResale * 0.5);
  });

  it('a worn-out machine breaks down and the job waits for the mechanic', () => {
    const s = newGame('test', 4, 'hard');
    expect(startFarm(s, HOME)).toBeNull();
    debtFree(s);
    expect(placeBuilding(s, 'farmhouse', 'f1', 9.92, 55.255, 0)).toBeNull();
    expect(buyMachine(s, 'plow')).toBeNull();
    expect(buyMachine(s, 'tractorSmall')).toBeNull();
    for (const m of s.machines) m.condition = 0.05;
    expect(startJob(s, 'f1', 'plow', false)).toBeNull();
    const job = s.jobs[s.fields.f1.jobId!];
    runUntil(s, () => job.brokenUntil !== undefined || !s.jobs[job.id], 40);
    expect(job.brokenUntil).toBeDefined();
    if (s.hour < job.brokenUntil!) expect(jobWorking(s, job)).toBe(false);
    for (const m of s.machines) expect(m.condition).toBeGreaterThanOrEqual(0);
  });

  it('contractors are booked up in August, and in spring only on Challenging', () => {
    const cozy = farm();
    const hard = newGame('test', 1, 'hard');
    expect(contractorWait(cozy, 'harvest', 225)).toBe(DIFFICULTY.cozy.contractorPeakWait);
    expect(contractorWait(cozy, 'harvest', 150)).toBeLessThan(2);
    expect(contractorWait(cozy, 'plow', 100)).toBe(0);
    expect(contractorWait(hard, 'plow', 100)).toBe(DIFFICULTY.hard.contractorPeakWait);
    expect(contractorWait(cozy, 'harvest', 225)).toBe(contractorWait(cozy, 'harvest', 225));

    // ordered at the peak, the contractor starts later
    const s = farm();
    const f = s.fields.f1;
    s.hour += 24 * (225 - 60); // mid-August
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1 });
    expect(quoteJob(s, f, 'harvest', true).waitHours).toBeGreaterThan(20);
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    const job = s.jobs[f.jobId!];
    expect(job.startAfter).toBeGreaterThan(s.hour + 20);
    tickHours(s, 20);
    expect(job.progress).toBe(0);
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

  it('a relaxed farm with a sensible rotation stays solvent for ten years, with no setbacks', () => {
    const s = farm(21);
    s.money = 300_000;
    const rotation: CropId[] = ['springBarley', 'winterRapeseed', 'winterWheat'];
    let next = 0;
    for (let day = 0; day < 365 * 10; day++) {
      const f = s.fields.f1;
      if (!f.jobId) {
        const crop = rotation[next % rotation.length];
        if (f.status === 'ripe') startJob(s, 'f1', 'harvest', true);
        else if (f.status === 'stubble') startJob(s, 'f1', 'plow', true);
        else if (f.status === 'plowed' && inWindow(toDate(s.hour).dayOfYear, CROPS[crop].sowWindow)) {
          if (f.nitrogen < 0.8) startJob(s, 'f1', 'spread', true);
          else if (startJob(s, 'f1', 'sow', true, crop) === null) next++;
        }
      }
      for (const c of ['barley', 'wheat', 'rapeseed'] as const) if (s.storage[c] > 0) sell(s, c, s.storage[c]);
      for (const c of s.contracts) if (c.accepted) deliverContract(s, c.id);
      tickHours(s, 24);
    }
    expect(s.money).toBeGreaterThan(300_000);
    for (const y of Object.values(s.ledger)) expect(y['Vet']).toBeUndefined();
    expect(s.log.some((e) => /hailstorm/i.test(e.msg))).toBe(false);
  });
});

describe('save', () => {
  it('round-trips through JSON and stays deterministic', () => {
    const a = farm(99);
    startJob(a, 'f1', 'plow', true);
    tickHours(a, 24 * 30);
    const b = deserialize(serialize(a));
    expect(b).toEqual(a);
    tickHours(a, 24 * 90);
    tickHours(b, 24 * 90);
    expect(serialize(b)).toBe(serialize(a));
  });

  it('upgrades a version 3 save with sensible defaults', () => {
    const a = farm(5);
    const old = JSON.parse(serialize(a));
    old.version = 3;
    for (const k of ['difficulty', 'manure', 'quality', 'priceHistory', 'contracts', 'organic', 'goals', 'offers']) delete old[k];
    delete old.storage.straw;
    delete old.priceDrift.straw;
    delete old.weather.soilMoisture;
    old.machines = [{ id: 'm1', type: 'plow', boughtFor: 75_000, jobId: null }];
    for (const f of Object.values(old.fields) as any[]) {
      delete f.nitrogen;
      delete f.history;
      delete f.rotation;
    }
    const b = deserialize(JSON.stringify(old));
    expect(b.difficulty).toBe('cozy');
    expect(b.fields.f1).toMatchObject({ history: [], rotation: 1 });
    expect(b.fields.f1.nitrogen).toBeGreaterThan(0.5);
    expect(b).toMatchObject({ manure: 0, contracts: [], organic: null, goals: [], offers: [], version: SAVE_VERSION });
    expect(b.storage.straw).toBe(0);
    expect(b.quality.wheat).toBe(1);
    expect(b.weather.soilMoisture).toBe(0.5);
    expect(b.machines[0]).toMatchObject({ hours: 0, condition: 1 });
    tickHours(b, 24 * 400);
    expect(Number.isFinite(b.money)).toBe(true);
  });
});

describe('neighbours', () => {
  /** A made-up parish: each neighbour gets a home and a ring of fields of its own, apart from f1. */
  function seeds(n: number): RivalSeed[] {
    const field = (i: number): FieldInfo => ({ id: `f${i}`, ha: 3 + (i % 7), soil: 0.5 + (i % 5) * 0.1, perimeterM: 800, realCrop: i % 4 ? 'Vinterhvede' : 'Græs' });
    return Array.from({ length: n }, (_, k) => {
      const base = 100 + k * 100;
      return { home: { ...field(base), ha: 12 }, prospects: Array.from({ length: 25 }, (_, j) => field(base + 1 + j)) };
    });
  }

  function race(seed: number, n = 3, target = 10_000_000): GameState {
    const s = farm(seed);
    addRivals(s, seeds(n), target);
    return s;
  }

  it('leaves a game without neighbours exactly as it was', () => {
    const a = farm(7);
    const b = farm(7);
    addRivals(b, []);
    expect(b.race).toBeNull();
    tickHours(a, 24 * 400);
    tickHours(b, 24 * 400);
    expect(serialize(b)).toBe(serialize(a));
  });

  it('never disturbs the weather, the market or your own farm', () => {
    const a = farm(8);
    const b = race(8, 4);
    tickHours(a, 24 * 500);
    tickHours(b, 24 * 500);
    expect(b.rng).toBe(a.rng);
    expect(b.weather).toEqual(a.weather);
    expect(b.priceDrift).toEqual(a.priceDrift);
    expect(b.fields).toEqual(a.fields);
  });

  it('is deterministic and survives a save', () => {
    const a = race(11);
    const b = race(11);
    tickHours(a, 24 * 365 * 2);
    tickHours(b, 24 * 365 * 2);
    expect(serialize(b)).toBe(serialize(a));
    const c = deserialize(serialize(a));
    tickHours(a, 24 * 200);
    tickHours(c, 24 * 200);
    expect(serialize(c)).toBe(serialize(a));
  });

  it('starts each neighbour like you: the same budget and start loan, with the home field bought from it', () => {
    const s = race(3, 4);
    expect(s.rivals).toHaveLength(4);
    expect(new Set(s.rivals.map((r) => r.temper))).toEqual(new Set(['careful', 'steady', 'bold']));
    for (const r of s.rivals) {
      expect(Object.keys(r.fields)).toEqual([r.homeFieldId]);
      expect(r.money).toBe(startBudget() - r.fields[r.homeFieldId].value);
      expect(r.loan).toBe(ECONOMY.startLoan);
      expect(rivalNetWorth(r)).toBe(ECONOMY.startMoney);
    }
    expect(s.race).toEqual({ target: 10_000_000, winner: null, wonAt: null });
  });

  it("won't let you buy or lease a neighbour's field, until they let it go", () => {
    const s = race(4);
    const r = s.rivals[0];
    const home = seeds(1)[0].home;
    s.money = 1e8;
    expect(buyField(s, home)).toMatch(/belongs to/);
    expect(leaseField(s, home)).toMatch(/belongs to/);
    expect(rivalOwner(s, home.id)).toBe(r);
    delete r.fields[home.id];
    expect(buyField(s, home)).toBeNull();
  });

  it('farms sensibly: sows in season, harvests, and grows its land', () => {
    const s = race(5);
    tickHours(s, 24 * 365 * 3);
    for (const r of s.rivals) {
      expect(r.harvestedT).toBeGreaterThan(50);
      expect(Object.keys(r.fields).length).toBeGreaterThan(1);
      for (const f of Object.values(r.fields)) {
        expect(f.nitrogen).toBeGreaterThan(0.3);
        // Neighbours never leave a crop to rot in the field.
        expect(f.ripeDays).toBeLessThan(21);
      }
    }
  });

  it('picks crops by margin and rotation', () => {
    const s = race(6);
    const r = s.rivals[0];
    const f = Object.values(r.fields)[0];
    f.status = 'stubble';
    f.crop = null;
    // In mid-March a spring cereal goes in rather than the field waiting for autumn; after two wheats, rapeseed.
    expect(['springBarley', 'oats']).toContain(chooseCrop(s, r, f, 75));
    expect(chooseCrop(s, r, f, 330)).toBeNull(); // late November: nothing until spring
    f.history = ['winterWheat', 'winterWheat'];
    expect(chooseCrop(s, r, f, 225)).toBe('winterRapeseed');
  });

  // Balance guard: a neighbour should grow steadily, roughly like a decent player, and not go broke.
  it('grows its net worth at a sensible pace over ten years', () => {
    for (const seed of [21, 22, 23]) {
      const s = race(seed, 4);
      const start = s.rivals.map((r) => rivalNetWorth(r));
      tickHours(s, 24 * 365 * 10);
      s.rivals.forEach((r, i) => {
        const growth = rivalNetWorth(r) / start[i];
        expect(growth, `${r.temper} farm, seed ${seed}`).toBeGreaterThan(1.3);
        expect(growth, `${r.temper} farm, seed ${seed}`).toBeLessThan(6);
        expect(r.money).toBeGreaterThan(-rivalMaxLoan(r));
      });
    }
  });

  it('bold farms take on more land than careful ones', () => {
    let bold = 0;
    let careful = 0;
    for (const seed of [31, 32, 33, 34, 35]) {
      const s = race(seed, 3);
      tickHours(s, 24 * 365 * 3);
      const ha = (t: string) => Object.values(s.rivals.find((r) => r.temper === t)!.fields).reduce((a, f) => a + f.ha, 0);
      bold += ha('bold');
      careful += ha('careful');
    }
    expect(bold).toBeGreaterThan(careful);
  });

  it('declares the first farm past the target the winner, once', () => {
    const s = race(9, 2, 1_000_000);
    tickHours(s, 24 * 2);
    expect(s.race!.winner).toBeTruthy();
    expect(s.race!.wonAt).toBeLessThanOrEqual(s.hour);
    expect(standings(s)[0].id).toBe(s.race!.winner);
    const notices = () => s.log.filter((e) => e.kind === 'reminder' && /first/.test(e.msg)).length;
    expect(notices()).toBe(1);
    tickHours(s, 24 * 30);
    expect(notices()).toBe(1);
  });

  it("counts everything on your farm in your net worth", () => {
    const s = farm(10);
    const before = playerNetWorth(s);
    expect(before).toBe(s.money + landPrice(HOME.ha, HOME.soil));
    s.storage.wheat = 10;
    expect(playerNetWorth(s)).toBeGreaterThan(before + 10_000);
  });

  it('upgrades a version 9 save with no neighbours', () => {
    const old = JSON.parse(serialize(farm(12)));
    old.version = 9;
    delete old.rivals;
    delete old.race;
    const b = deserialize(JSON.stringify(old));
    expect(b.version).toBe(SAVE_VERSION);
    expect(b.rivals).toEqual([]);
    expect(b.race).toBeNull();
    tickHours(b, 24 * 40);
  });
});

describe('finance', () => {
  it('books money by month as well as by year, and forgets old months', () => {
    const s = farm(7);
    const m = monthIndex(s.hour);
    addMoney(s, 1000, 'Crop sales');
    expect(s.finance.months[m]['Crop sales']).toBe(1000);
    s.hour += 24 * 365 * 3;
    addMoney(s, 5, 'Wool');
    expect(s.finance.months[m]).toBeUndefined();
    expect(Object.keys(s.finance.months).length).toBeLessThanOrEqual(MONTHS_KEPT);
  });

  it('samples net worth weekly and keeps two years', () => {
    const s = farm(8);
    tickHours(s, 24 * 365 * 2.5);
    expect(s.finance.weekly.length).toBe(WEEKS_KEPT);
    sampleFinance(s);
    expect(s.finance.weekly.at(-1)!.worth).toBe(Math.round(playerNetWorth(s)));
  });

  it("groups every category and matches the year's result", () => {
    const s = farm(9);
    tickHours(s, 24 * 400);
    for (const y of Object.keys(s.ledger).map(Number)) {
      for (const cat of Object.keys(s.ledger[y])) expect(CATEGORY_GROUPS[cat], cat).toBeDefined();
      expect(statement(s, y).result).toBeCloseTo(yearResult(s, y));
    }
  });

  it('keeps the same history for the same seed', () => {
    const a = farm(11);
    const b = farm(11);
    tickHours(a, 24 * 200);
    tickHours(b, 24 * 200);
    expect(a.finance).toEqual(b.finance);
  });

  it('upgrades a version 10 save with empty finance history', () => {
    const old = JSON.parse(serialize(farm(12)));
    old.version = 10;
    delete old.finance;
    const b = deserialize(JSON.stringify(old));
    expect(b.finance).toEqual({ weekly: [], months: {} });
    tickHours(b, 24 * 40);
    expect(b.finance.weekly.length).toBeGreaterThan(0);
  });
});

describe('start loan', () => {
  it('buys the home field from savings and the start loan', () => {
    const s = newGame('test', 1);
    expect(startFarm(s, HOME)).toBeNull();
    const price = landPrice(HOME.ha, HOME.soil);
    expect(s.money).toBe(startBudget() - price);
    expect(s.loan).toBe(ECONOMY.startLoan);
    expect(s.startLoanLeft).toBe(ECONOMY.startLoan);
    // Buying the home field is part of the start, not a loss for the year.
    expect(yearResult(s, 1)).toBe(0);
  });

  it('only lets you start on a field within the budget', () => {
    const s = newGame('test', 1);
    const big: FieldInfo = { ...HOME, id: 'f9', ha: 40 };
    expect(landPrice(big.ha, big.soil)).toBeGreaterThan(startBudget());
    expect(startFarm(s, big)).toMatch(/budget/);
    expect(s.homeFieldId).toBeNull();
    expect(Object.keys(s.fields)).toHaveLength(0);
  });

  it('is paid back in monthly instalments, and paying early shortens it', () => {
    const s = newGame('test', 1);
    startFarm(s, HOME);
    const monthly = ECONOMY.startLoan / (ECONOMY.startLoanYears * 12);
    runUntil(s, () => toDate(s.hour).month === 3 && toDate(s.hour).year === 2, 400);
    tickHours(s, 1);
    expect(s.loan).toBeCloseTo(ECONOMY.startLoan - 12 * monthly);
    expect(s.startLoanLeft).toBeCloseTo(s.loan);
    s.money = 1e7;
    expect(repayLoan(s, s.loan - monthly / 2)).toBeNull();
    runUntil(s, () => toDate(s.hour).day === 1 && toDate(s.hour).hour === 0, 40);
    tickHours(s, 1);
    expect(s.loan).toBe(0);
    expect(s.startLoanLeft).toBe(0);
    expect(s.log.some((e) => /start loan is paid off/.test(e.msg))).toBe(true);
  });

  it('adds what is left of the start loan to the credit line', () => {
    const s = newGame('test', 1);
    startFarm(s, HOME);
    expect(maxLoan(s)).toBeGreaterThan(s.loan);
    expect(takeLoan(s, 100_000)).toBeNull();
  });
});

describe('progression', () => {
  /** A new farm that has learned nothing yet. */
  function fresh(seed = 42): GameState {
    const s = newGame('test', seed);
    expect(startFarm(s, HOME)).toBeNull();
    debtFree(s);
    expect(placeBuilding(s, 'farmhouse', 'f1', 9.92, 55.255, 0)).toBeNull();
    return s;
  }

  it('starts with the basics and keeps the rest locked', () => {
    const s = fresh();
    expect(s.progress).toMatchObject({ points: 2, level: 1, learned: [] });
    expect(buyMachine(s, 'plow')).toBeNull();
    expect(buyMachine(s, 'combine')).toMatch(/Own harvest/);
    expect(placeBuilding(s, 'silo', 'f1', 9.92, 55.255, 0)).toMatch(/Grain storage/);
    expect(buildFence(s, 'f1')).toBeNull();
    expect(buyAnimals(s, 'sheep', 5, { kind: 'field', id: 'f1' })).toMatch(/Grazing/);
    expect(startJob(s, 'f1', 'sow', true, 'potatoes')).toMatch(/Root crops/);
    expect(startOrganic(s)).toMatch(/Organic farming/);
    const offer = s.contracts[0];
    if (offer) expect(acceptContract(s, offer.id)).toMatch(/Forward contracts/);
    // Contractors still do every job, so a harvest never needs a combine of your own.
    expect(quoteJob(s, s.fields.f1, 'plow', true).available).toBe(true);
    // No goals the farm can't yet work towards.
    expect(s.goals.some((g) => g.kind === 'contract' || g.kind === 'herd')).toBe(false);
  });

  it('learning a node costs know-how, needs what comes before, and unlocks its content', () => {
    const s = fresh();
    expect(learnNode(s, 'beefHerd')).toMatch(/Grazing first/);
    expect(learnNode(s, 'grazing')).toBeNull();
    expect(s.progress.points).toBe(1);
    expect(isUnlocked(s, 'species', 'sheep')).toBe(true);
    expect(buildFence(s, 'f1')).toBeNull();
    expect(buyAnimals(s, 'sheep', 5, { kind: 'field', id: 'f1' })).toBeNull();
    expect(learnNode(s, 'grazing')).toMatch(/already/);
    expect(learnNode(s, 'beefHerd')).toMatch(/need 2 know-how/);
    expect(s.log.some((e) => e.celebrate?.kind === 'node' && e.celebrate.id === 'grazing')).toBe(true);
  });

  it('pays each milestone once, and celebrates a new level', () => {
    const s = fresh();
    s.flags.harvested = true;
    s.progress.harvestedT = 120;
    checkMilestones(s);
    expect(s.progress.milestones).toMatchObject({ harvest: true, harvest100: true });
    expect(s.progress.earned).toBe(4);
    expect(s.progress.level).toBe(2);
    expect(s.log.some((e) => e.celebrate?.kind === 'level' && e.celebrate.id === '2')).toBe(true);
    checkMilestones(s);
    expect(s.progress.earned).toBe(4);
    expect(farmLevel(LEVELS.at(-1)!.at + 100)).toBe(LEVELS.length);
  });

  it('a met goal adds a point of know-how', () => {
    const s = fresh();
    s.goals = [{ id: 'gx', kind: 'harvest', text: 'Bring in 20 t', target: 20, progress: 0, reward: 10_000, done: false }];
    const before = s.progress.points;
    goalEvent(s, { kind: 'harvest', tonnes: 25 });
    expect(s.progress.points).toBe(before + 1);
  });

  it('every milestone has a unique id', () => {
    expect(new Set(MILESTONES.map((m) => m.id)).size).toBe(MILESTONES.length);
  });

  it('gives saves from before the farm book everything, without a burst of celebrations', () => {
    const a = fresh(5);
    a.flags.harvested = true;
    const old = JSON.parse(serialize(a));
    old.version = 12;
    delete old.progress;
    const b = deserialize(JSON.stringify(old));
    expect(b.version).toBe(SAVE_VERSION);
    expect(isUnlocked(b, 'machine', 'combine')).toBe(true);
    expect(b.progress.milestones.harvest).toBe(true);
    expect(b.log.some((e) => e.kind === 'celebrate')).toBe(false);
  });

  // Balance guard: a farm on the basics alone, with contractors, should be choosing its first nodes within two years.
  it('a basics-only farm earns enough know-how for a few nodes in two years', () => {
    const s = fresh(21);
    const rotation: CropId[] = ['springBarley', 'winterWheat'];
    let next = 0;
    for (let day = 0; day < 365 * 2; day++) {
      const f = s.fields.f1;
      if (!f.jobId) {
        const crop = rotation[next % rotation.length];
        if (f.status === 'ripe') startJob(s, 'f1', 'harvest', true);
        else if (f.status === 'stubble') startJob(s, 'f1', 'plow', true);
        else if (f.status === 'plowed' && inWindow(toDate(s.hour).dayOfYear, CROPS[crop].sowWindow) && startJob(s, 'f1', 'sow', true, crop) === null) next++;
      }
      for (const c of ['barley', 'wheat'] as const) if (s.storage[c] > 0) sell(s, c, s.storage[c]);
      tickHours(s, 24);
    }
    expect(s.progress.points).toBeGreaterThanOrEqual(5);
    expect(s.progress.level).toBeGreaterThanOrEqual(2);
  });
});

describe('more crops, animals, fertilisers and crop care', () => {
  /** Margin per hectare from the data alone: an ideal crop at base price, less seed and the contractor's harvest. */
  function margin(crop: CropId, soil: number): number {
    const c = CROPS[crop];
    const harvest = c.harvestWith === 'potatoHarvester' ? CONTRACTOR_POTATO_HARVEST_PER_HA : CONTRACTOR_PER_HA.harvest;
    return c.baseYield * soilFactor(soil, c.soilWeight) * COMMODITIES[c.product].basePrice - c.seedCostPerHa - harvest;
  }

  /** Plough, wait for the sowing window, sow and grow a crop to ripeness on the home field. */
  function grow(s: GameState, crop: CropId, opts: { spray?: boolean } = {}) {
    const f = s.fields.f1;
    expect(startJob(s, 'f1', 'plow', true)).toBeNull();
    runUntil(s, () => f.status === 'plowed', 20);
    runUntil(s, () => inWindow(toDate(s.hour).dayOfYear, CROPS[crop].sowWindow), 365);
    expect(startJob(s, 'f1', 'sow', true, crop)).toBeNull();
    runUntil(s, () => f.status === 'growing', 20);
    if (opts.spray) {
      runUntil(s, () => f.weeds > 0.12 && !f.jobId, 200);
      expect(startJob(s, 'f1', 'spray', true, null, null, { product: 'herbicide' })).toBeNull();
    }
    runUntil(s, () => f.status === 'ripe', 400);
  }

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

  it('beans feed the soil and break the cereal rotation', () => {
    const s = farm();
    const f = s.fields.f1;
    f.nitrogen = 0.6;
    grow(s, 'fieldBeans');
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => f.status === 'stubble', 20);
    expect(s.storage.beans).toBeGreaterThan(20);
    expect(f.nitrogen).toBeGreaterThan(0.75); // fixed more than the harvest took
    expect(rotationFactor(f.history, 'winterWheat', 0.08)).toBeGreaterThan(1);
  });

  it('sugar beet goes straight to the factory, and maize into the silage store', () => {
    const s = farm();
    s.money = 5e6;
    grow(s, 'sugarBeet');
    const before = s.ledger[1]?.['Crop sales'] ?? 0;
    expect(startJob(s, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => s.fields.f1.status === 'stubble', 30);
    expect(s.storage.sugarBeet).toBe(0);
    expect((s.ledger[1]?.['Crop sales'] ?? 0) - before).toBeGreaterThan(100_000);

    const t = farm();
    t.money = 5e6;
    grow(t, 'maize');
    expect(quoteJob(t, t.fields.f1, 'harvest', false).reason).toMatch(/forage harvester/i);
    expect(startJob(t, 'f1', 'harvest', true)).toBeNull();
    runUntil(t, () => t.fields.f1.status === 'stubble', 30);
    expect(t.storage.silage).toBeGreaterThan(80);
    expect(t.storage.straw).toBe(0); // maize leaves no straw
  });

  it('untreated weeds, pests and disease cost a little on Relaxed and about twice that on Challenging', () => {
    const lost = (difficulty: 'cozy' | 'hard', spray: boolean) => {
      let sum = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const s = farm(seed);
        s.difficulty = difficulty;
        s.money = 5e6;
        grow(s, 'springBarley', { spray });
        sum += s.fields.f1.damage;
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

  it('organic farms may hoe and release ladybirds, but not spray chemicals', () => {
    const s = farm();
    expect(startOrganic(s)).toBeNull();
    grow(s, 'springBarley');
    const f = s.fields.f1;
    expect(jobBlocker(s, f, 'spray', null, { product: 'insecticide' })).toMatch(/ripe/i);
    f.status = 'growing';
    f.growth = 0.2;
    f.weeds = 0.4;
    f.pests = 0.4;
    expect(startJob(s, 'f1', 'spray', true, null, null, { product: 'herbicide' })).toMatch(/organic/i);
    expect(startJob(s, 'f1', 'spray', true, null, null, { product: 'biocontrol' })).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.pests).toBeLessThan(0.25);
    expect(startJob(s, 'f1', 'weed', true)).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.weeds).toBeLessThan(0.25);
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'fertiliser' })).toMatch(/organic/i);
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'pellets' })).toBeNull();
  });

  it('lime leaches away slowly, fertiliser sours the soil, and liming puts it right', () => {
    const s = farm();
    const f = s.fields.f1;
    const start = f.lime;
    tickHours(s, 24 * 365);
    expect(start - f.lime).toBeCloseTo(LIME.lossPerYear, 2);
    const before = f.lime;
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'fertiliser' })).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.lime).toBeLessThan(before - 0.02);
    f.lime = 0.3;
    expect(limeFactor(f, 'fieldBeans')).toBeLessThan(limeFactor(f, 'winterRye'));
    expect(limeFactor(f, 'fieldBeans')).toBeGreaterThan(0.5);
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'lime' })).toBeNull();
    runUntil(s, () => !f.jobId, 10);
    expect(f.lime).toBeCloseTo(0.3 + SPREADS.lime.lime, 1);
    expect(s.ledger[toDate(s.hour).year]['Lime']).toBeLessThan(0);
  });

  it('a wildflower meadow earns the biodiversity payment and keeps pests down', () => {
    const s = farm();
    expect(buyField(s, { ...PASTURE, realCrop: 'Vårbyg' })).toBeNull();
    s.fields.f2.status = 'growing';
    s.fields.f2.crop = 'wildflowers';
    expect(areaPayment(s)).toBe((HOME.ha + PASTURE.ha) * AREA_PAYMENT_PER_HA + PASTURE.ha * WILDFLOWER_BONUS_PER_HA);
    expect(outbreakReduction(s)).toBe(0.5);
  });

  it('laying hens, dairy goats and beehives pay modestly', () => {
    const s = farm();
    s.money = 5e6;
    expect(buyField(s, PASTURE)).toBeNull();
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'hen', 200, { kind: 'field', id: 'f2' })).toBeNull();
    expect(buyAnimals(s, 'goat', 10, { kind: 'field', id: 'f2' })).toBeNull();
    expect(buyAnimals(s, 'bees', 10, { kind: 'field', id: 'f1' })).toBeNull(); // no fence needed
    s.fields.f1.status = 'growing';
    s.fields.f1.crop = 'wildflowers';
    s.fields.f1.growth = 0.3;
    tickHours(s, 24 * 365);
    const sum = (...cats: string[]) => Object.values(s.ledger).reduce((a, y) => a + cats.reduce((b, c) => b + (y[c] ?? 0), 0), 0);
    const perHen = sum('Eggs', 'Egg costs') / 200;
    expect(perHen).toBeGreaterThan(60);
    expect(perHen).toBeLessThan(300);
    const perGoat = sum('Goat milk', 'Goat dairy costs') / 10;
    expect(perGoat).toBeGreaterThan(500);
    expect(perGoat).toBeLessThan(1_500);
    const hives = s.herds.find((h) => h.species === 'bees')!.count;
    const perHive = (sum('Honey') - hives * HONEY.winterFeed) / hives;
    expect(perHive).toBeGreaterThan(300);
    expect(perHive).toBeLessThan(2_500);
  });

  it('beehives stand among crops and never hold up the plough', () => {
    const s = farm();
    expect(buyAnimals(s, 'bees', 5, { kind: 'field', id: 'f1' })).toBeNull();
    expect(jobBlocker(s, s.fields.f1, 'plow')).toBeNull();
    s.fields.f1.status = 'growing';
    s.fields.f1.crop = 'fieldBeans';
    s.fields.f1.growth = 0.5;
    expect(pollinationFactor(s, s.fields.f1)).toBeGreaterThan(1);
    expect(spaceFor(s, 'bees', { kind: 'field', id: 'f1' })).toBe(Math.floor(effectiveHa(s, s.fields.f1) * HONEY.hivesPerHa) - 5);
  });

  it('upgrades a version 13 save with the new commodities and clean fields', () => {
    const a = farm(5);
    const old = JSON.parse(serialize(a));
    old.version = 13;
    for (const c of ['rye', 'beans', 'sugarBeet', 'silage']) {
      delete old.storage[c];
      delete old.quality[c];
      delete old.priceHistory[c];
      delete old.priceDrift[c];
    }
    for (const f of Object.values(old.fields) as any[]) for (const k of ['lime', 'weeds', 'pests', 'disease', 'damage']) delete f[k];
    const b = deserialize(JSON.stringify(old));
    expect(b.version).toBe(SAVE_VERSION);
    expect(b.storage.silage).toBe(0);
    expect(b.priceDrift.rye).toBe(1);
    expect(b.fields.f1).toMatchObject({ weeds: 0, pests: 0, disease: 0, damage: 0 });
    expect(b.fields.f1.lime).toBeGreaterThan(0.5);
    tickHours(b, 24 * 200);
    expect(Number.isFinite(b.money)).toBe(true);
  });
});

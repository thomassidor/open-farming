// Shared fixtures for the sim's tests: a standard farm, fields, neighbours and helpers.
import { expect } from 'vitest';
import { newGame, type FieldInfo, type GameState } from './state';
import { placeBuilding, startFarm } from './commands';
import { startJob } from './jobs';
import { tickHours } from './tick';
import { inWindow, toDate } from './calendar';
import { BUILDINGS, CROPS, type CropId, ECONOMY } from './data';
import { unlockAll } from './progress';
import { addRivals, type RivalSeed } from './rivals';
import type { ApplyContext } from './apply';

export const HOME: FieldInfo = { id: 'f1', ha: 10, soil: 0.8, perimeterM: 1300, realCrop: 'Vårbyg' };
export const PASTURE: FieldInfo = { id: 'f2', ha: 5, soil: 0.6, perimeterM: 900, realCrop: 'Permanent græs, normalt udbytte' };

/** A farm that has learned the whole farm book, as most tests are about farming, not progression. */
export function farm(seed = 42): GameState {
  const s = newGame('test', seed);
  unlockAll(s.farms.p1);
  expect(startFarm(s, s.farms.p1, HOME)).toBeNull();
  debtFree(s);
  expect(placeBuilding(s.world, s.farms.p1, 'farmhouse', 'f1', 9.92, 55.255, 0)).toBeNull();
  return s;
}

/** Most tests are about farming, not the start loan: as if the home field were paid for, with the savings in hand. */
export function debtFree(s: GameState) {
  s.farms.p1.money = ECONOMY.startMoney;
  s.farms.p1.loan = 0;
  s.farms.p1.startLoanLeft = 0;
}

/** Run until the predicate holds, failing after `maxDays`. */
export function runUntil(s: GameState, pred: () => boolean, maxDays: number) {
  for (let i = 0; i < maxDays * 24; i++) {
    if (pred()) return;
    tickHours(s, 1);
  }
  throw new Error('condition not reached');
}

/** A made-up parish: each neighbour gets a home and a ring of fields of its own, apart from f1. */
export function rivalSeeds(n: number): RivalSeed[] {
  const field = (i: number): FieldInfo => ({ id: `f${i}`, ha: 3 + (i % 7), soil: 0.5 + (i % 5) * 0.1, perimeterM: 800, realCrop: i % 4 ? 'Vinterhvede' : 'Græs' });
  return Array.from({ length: n }, (_, k) => {
    const base = 100 + k * 100;
    return { home: { ...field(base), ha: 12 }, prospects: Array.from({ length: 25 }, (_, j) => field(base + 1 + j)) };
  });
}

export function race(seed: number, n = 3, target = 10_000_000): GameState {
  const s = farm(seed);
  addRivals(s, rivalSeeds(n), target);
  return s;
}

/** A new farm that has learned nothing yet. */
export function fresh(seed = 42): GameState {
  const s = newGame('test', seed);
  expect(startFarm(s, s.farms.p1, HOME)).toBeNull();
  debtFree(s);
  expect(placeBuilding(s.world, s.farms.p1, 'farmhouse', 'f1', 9.92, 55.255, 0)).toBeNull();
  return s;
}

/** Plough, wait for the sowing window, sow and grow a crop to ripeness on the home field. */
export function grow(s: GameState, crop: CropId, opts: { spray?: boolean } = {}) {
  const f = s.farms.p1.fields.f1;
  expect(startJob(s.world, s.farms.p1, 'f1', 'plow', true)).toBeNull();
  runUntil(s, () => f.status === 'plowed', 20);
  runUntil(s, () => inWindow(toDate(s.world.hour).dayOfYear, CROPS[crop].sowWindow), 365);
  expect(startJob(s.world, s.farms.p1, 'f1', 'sow', true, crop)).toBeNull();
  runUntil(s, () => f.status === 'growing', 20);
  if (opts.spray) {
    runUntil(s, () => f.weeds > 0.12 && !f.jobId, 200);
    expect(startJob(s.world, s.farms.p1, 'f1', 'spray', true, null, null, { product: 'herbicide' })).toBeNull();
  }
  runUntil(s, () => f.status === 'ripe', 400);
}

/**
 * An `ApplyContext` for made-up fields, which have no shapes: every placement fits, jobs start at
 * the field, and neighbours come from `rivalSeeds` above. `fields` are the ones commands may name.
 */
export function testContext(fields: FieldInfo[]): ApplyContext {
  const byId = new Map(fields.map((f) => [f.id, f]));
  return {
    fieldInfo: (id) => byId.get(id),
    planTrip: () => null,
    placementError: () => null,
    hasSea: () => true,
    inField: (id) => byId.has(id),
    // Made-up fields have no shapes: a wing stands where the farmhouse does.
    wingPlacement(farm) {
      const house = farm.buildings.find((b) => b.type === 'farmhouse');
      return house ? { fieldId: house.fieldId, lon: house.lon, lat: house.lat, rotation: house.rotation } : 'Place your farmhouse first.';
    },
    wingPose: (house) => house,
    wingRoom: () => ['back', 'left', 'right'],
    rivalSeeds: (_home, n) => rivalSeeds(n),
  };
}

/**
 * Water a field for tests: troughs enough for `au` animal units and, unless `well` is false, a
 * well that keeps them full, put straight onto the farm (no money, no ids drawn), so a test about
 * animals isn't also a test about troughs.
 */
export function waterField(s: GameState, fieldId: string, au = 200, farmId = 'p1', well = true) {
  const farm = s.farms[farmId];
  for (let i = 0; i < Math.ceil(au / BUILDINGS.trough.water!); i++) {
    farm.buildings.push({ id: `${farmId}-water-${fieldId}-${i}`, type: 'trough', fieldId, lon: 0, lat: 0, rotation: 0, fill: 1 });
  }
  if (well) farm.buildings.push({ id: `${farmId}-well-${fieldId}`, type: 'well', fieldId, lon: 0, lat: 0, rotation: 0 });
}

/** Feed the animals out in the farm's fields for tests: the feed contract, signed for free. */
export function feedFields(s: GameState, farmId = 'p1') {
  s.farms[farmId].feedDeal = { since: s.world.hour };
}

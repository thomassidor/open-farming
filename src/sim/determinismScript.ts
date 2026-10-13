// The determinism script: a scripted three-year game on synthetic fields, played entirely through
// commands, with neighbours, several species, contracts, own machines and contractors, and water
// and feed carted out to a pasture. Shared by
// the determinism golden test and any check that wants to look at the same game another way.
import { expect } from 'vitest';
import { PLAYER, newGame, type FieldInfo, type GameState } from './state';
import { apply, type Command } from './apply';
import { tickHours } from './tick';
import { inWindow, toDate } from './calendar';
import { CROPS, FUEL, type Commodity, type CropId, type Difficulty, type JobKind } from './data';
import { fuelPrice } from './economy';
import { fuelCapacity } from './fuel';
import { unlockAll } from './progress';
import { HOME, PASTURE, debtFree, testContext } from './testkit';
import type { JobOpts } from './work';

export const SEED = 20261012;
export const DAYS = 3 * 365;
export const CHECK_EVERY = 60;

/** A leased field worked by contractors, and a second bought field. */
const LEASED: FieldInfo = { id: 'f3', ha: 8, soil: 0.7, perimeterM: 1200, realCrop: 'Vinterhvede' };
const BOUGHT: FieldInfo = { id: 'f4', ha: 6, soil: 0.55, perimeterM: 1000, realCrop: 'Vårbyg' };

const CTX = testContext([HOME, PASTURE, LEASED, BOUGHT]);
/** The player's command, as the UI would send it. */
const send = (s: GameState, cmd: Command) => apply(s, PLAYER, cmd, CTX);

/** The farm on day 0: buildings, machines, land, animals of several species, neighbours and a loan. */
function setup(difficulty: Difficulty): GameState {
  const s = newGame('test', SEED, difficulty);
  unlockAll(s.farms.p1);
  const ok = (cmd: Command) => expect(send(s, cmd)).toBeNull();
  ok({ type: 'startFarm', fieldId: HOME.id, rivals: 3, raceTarget: 25_000_000 });
  debtFree(s);
  s.farms.p1.money = 6_000_000;
  const place = (building: Extract<Command, { type: 'placeBuilding' }>['building'], fieldId: string, lon: number, lat: number, rotation = 0) =>
    ok({ type: 'placeBuilding', building, fieldId, lon, lat, rotation });
  place('farmhouse', 'f1', 11.88, 55.7);
  ok({ type: 'buildWing', wing: 'hayloft', side: 'back' });
  ok({ type: 'buildWing', wing: 'farmhand', side: 'left' });
  ok({ type: 'buildWing', wing: 'farmShop', side: 'right' });
  ok({ type: 'buyField', fieldId: PASTURE.id });
  ok({ type: 'buyField', fieldId: BOUGHT.id });
  ok({ type: 'plantHedge', fieldId: BOUGHT.id });
  ok({ type: 'leaseField', fieldId: LEASED.id });
  ok({ type: 'buildFence', fieldId: 'f2' });
  place('trough', 'f2', 11.885, 55.702);
  place('machineShed', 'f1', 11.881, 55.7);
  for (const machine of ['tractorSmall', 'plow', 'seeder', 'spreader', 'sprayer', 'waterTank', 'trailer'] as const) ok({ type: 'buyMachine', machine });
  place('cowshed', 'f2', 11.882, 55.701);
  place('pigsty', 'f2', 11.883, 55.701, 90);
  place('henhouse', 'f2', 11.884, 55.701);
  place('barn', 'f1', 11.881, 55.701);
  place('fuelTank', 'f1', 11.8815, 55.7005);
  const shed = (t: string) => ({ kind: 'building' as const, id: s.farms.p1.buildings.find((b) => b.type === t)!.id });
  ok({ type: 'buyAnimals', species: 'cow', count: 12, location: shed('cowshed') });
  ok({ type: 'buyAnimals', species: 'pig', count: 40, location: shed('pigsty') });
  ok({ type: 'buyAnimals', species: 'hen', count: 150, location: shed('henhouse') });
  ok({ type: 'buyAnimals', species: 'sheep', count: 8, location: { kind: 'field', id: 'f2' } });
  ok({ type: 'buyAnimals', species: 'bees', count: 4, location: { kind: 'field', id: 'f1' } });
  ok({ type: 'takeLoan', amount: 400_000 });
  return s;
}

const ROTATION: CropId[] = ['springBarley', 'winterRapeseed', 'winterWheat'];
const SELLS: Commodity[] = ['wheat', 'barley', 'rapeseed', 'oats'];

/** Look after one arable field: harvest, plough, fertilise, sow the next crop, spray weeds. */
function tend(s: GameState, id: string, contractor: boolean, turn: { n: number }) {
  const f = s.farms.p1.fields[id];
  if (!f || f.jobId) return;
  // Own machines first where wanted; the contractor when we have no machine for the job.
  const job = (kind: JobKind, crop: CropId | null = null, opts: JobOpts = {}) =>
    (!contractor && send(s, { type: 'startJob', fieldId: id, kind, contractor: false, crop, opts }) === null) ||
    send(s, { type: 'startJob', fieldId: id, kind, contractor: true, crop, opts }) === null;
  const crop = ROTATION[turn.n % ROTATION.length];
  if (f.status === 'ripe') job('harvest');
  else if (f.status === 'stubble') job('plow');
  else if (f.status === 'plowed' && inWindow(toDate(s.world.hour).dayOfYear, CROPS[crop].sowWindow)) {
    if (f.nitrogen < 0.8) job('spread');
    else if (job('sow', crop)) turn.n++;
  } else if (f.status === 'growing' && f.weeds > 0.15) job('spray', null, { product: 'herbicide' });
}

/** Keep the sheep on the pasture watered and fed: own machines, or a contractor while they are busy. */
function provide(s: GameState) {
  for (const kind of ['water', 'feed'] as const) {
    if (s.farms.p1.fields.f2.jobId) return;
    if (send(s, { type: 'startJob', fieldId: 'f2', kind, contractor: false }) !== null) send(s, { type: 'startJob', fieldId: 'f2', kind, contractor: true });
  }
}

/** The player's day, run at each midnight. Commands may fail (no money, nothing to sell); that is part of the script. */
function playDay(s: GameState, day: number, turns: Record<string, { n: number }>) {
  tend(s, 'f1', false, turns.f1);
  tend(s, 'f4', false, turns.f4);
  tend(s, 'f3', true, turns.f3);
  if (day % 7 === 3) provide(s);
  // Later on, a well keeps the pasture's trough full, and a feed merchant takes over for a while.
  if (day === 600) send(s, { type: 'placeBuilding', building: 'well', fieldId: 'f2', lon: 11.8852, lat: 55.702, rotation: 0 });
  if (day === 650) send(s, { type: 'signFeedDeal' });
  if (day === 900) send(s, { type: 'endFeedDeal' });
  if (day % 30 === 15) for (const commodity of SELLS) send(s, { type: 'sell', commodity, tonnes: s.farms.p1.storage[commodity] / 2 });
  if (day % 45 === 5) {
    const open = s.farms.p1.contracts.find((c) => !c.accepted);
    if (open) send(s, { type: 'acceptContract', contractId: open.id });
  }
  if (day % 10 === 0) for (const c of s.farms.p1.contracts) if (c.accepted) send(s, { type: 'deliverContract', contractId: c.id });
  if (day % 90 === 0) for (const m of s.farms.p1.machines) if (m.condition < 0.6) send(s, { type: 'repairMachine', machineId: m.id });
  if (day === 200) send(s, { type: 'buyMachine', machine: 'mower' });
  if (day === 400) {
    const pigs = s.farms.p1.herds.find((h) => h.species === 'pig');
    if (pigs) send(s, { type: 'sellAnimals', herdId: pigs.id, count: Math.floor(pigs.count / 2) });
  }
  // Fill the diesel tanks in a cheap week.
  if (day % 7 === 3 && fuelPrice(s.world) < FUEL.basePrice) send(s, { type: 'buyFuel', litres: Math.floor(fuelCapacity(s.farms.p1) - s.farms.p1.fuel) });
  if (day === 500) send(s, { type: 'repayLoan', amount: 200_000 });
  if (day === 700) send(s, { type: 'takeLoan', amount: 150_000 });
}

export interface Run<T> {
  checkpoints: T[];
  state: GameState;
}

/** Play the whole script, looking at the state with `probe` after setup, every `CHECK_EVERY` days and at the end. */
export function play<T>(difficulty: Difficulty, probe: (s: GameState) => T, opts: { roundTripAt?: number } = {}): Run<T> {
  let s = setup(difficulty);
  const turns = { f1: { n: 0 }, f3: { n: 1 }, f4: { n: 2 } };
  const checkpoints: T[] = [probe(s)];
  for (let day = 0; day < DAYS; day++) {
    if (day === opts.roundTripAt) s = JSON.parse(JSON.stringify(s)) as GameState;
    playDay(s, day, turns);
    tickHours(s, 24);
    if ((day + 1) % CHECK_EVERY === 0) checkpoints.push(probe(s));
  }
  checkpoints.push(probe(s));
  return { checkpoints, state: s };
}

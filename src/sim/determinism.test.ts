// Determinism golden test: a scripted three-year game whose full state is hashed at checkpoints
// and compared against hashes committed in `determinism.golden.json`.
//
// What a failure means: the same seed and the same commands no longer give the same state, so the
// game's behaviour changed. That is expected after a deliberate balance or rules change (new
// numbers in `sim/data`, a new state field, a new event). After a refactor that should not change
// behaviour, it is a red flag: find out why before regenerating.
//
// To regenerate the expected hashes deliberately (and say so in the commit message):
//   UPDATE_GOLDEN=1 npx vitest run src/sim/determinism.test.ts
// This rewrites `determinism.golden.json` next to this file; commit it with the change.
//
// The test also checks that running the script twice in one process gives identical states, and
// that a JSON round-trip mid-game (what saving and loading does) doesn't change where it ends up.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAYER, newGame, type FieldInfo, type GameState } from './state';
import { apply, type Command } from './apply';
import { tickHours } from './tick';
import { inWindow, toDate } from './calendar';
import { CROPS, type Commodity, type CropId, type Difficulty, type JobKind } from './data';
import { unlockAll } from './progress';
import { HOME, PASTURE, debtFree, testContext } from './testkit';
import type { JobOpts } from './work';

const GOLDEN = new URL('./determinism.golden.json', import.meta.url);
const SEED = 20261012;
const DAYS = 3 * 365;
const CHECK_EVERY = 60;

/** A leased field worked by contractors, and a second bought field. */
const LEASED: FieldInfo = { id: 'f3', ha: 8, soil: 0.7, perimeterM: 1200, realCrop: 'Vinterhvede' };
const BOUGHT: FieldInfo = { id: 'f4', ha: 6, soil: 0.55, perimeterM: 1000, realCrop: 'Vårbyg' };

/** FNV-1a (32-bit) over a string: small, stable across platforms and fast enough for a few MB. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const hashState = (s: GameState) => fnv1a(JSON.stringify(s));

const CTX = testContext([HOME, PASTURE, LEASED, BOUGHT]);
/** The player's command, as the UI would send it. */
const send = (s: GameState, cmd: Command) => apply(s, PLAYER, cmd, CTX);

/** The farm on day 0: buildings, machines, land, animals of several species, neighbours and a loan. */
function setup(difficulty: Difficulty): GameState {
  const s = newGame('test', SEED, difficulty);
  unlockAll(s);
  const ok = (cmd: Command) => expect(send(s, cmd)).toBeNull();
  ok({ type: 'startFarm', fieldId: HOME.id, rivals: 3, raceTarget: 25_000_000 });
  debtFree(s);
  s.money = 6_000_000;
  const place = (building: Extract<Command, { type: 'placeBuilding' }>['building'], fieldId: string, lon: number, lat: number, rotation = 0) =>
    ok({ type: 'placeBuilding', building, fieldId, lon, lat, rotation });
  place('farmhouse', 'f1', 11.88, 55.7);
  ok({ type: 'buyField', fieldId: PASTURE.id });
  ok({ type: 'buyField', fieldId: BOUGHT.id });
  ok({ type: 'leaseField', fieldId: LEASED.id });
  ok({ type: 'buildFence', fieldId: 'f2' });
  place('machineShed', 'f1', 11.881, 55.7);
  for (const machine of ['tractorSmall', 'plow', 'seeder', 'spreader', 'sprayer'] as const) ok({ type: 'buyMachine', machine });
  place('cowshed', 'f2', 11.882, 55.701);
  place('pigsty', 'f2', 11.883, 55.701, 90);
  place('henhouse', 'f2', 11.884, 55.701);
  place('barn', 'f1', 11.881, 55.701);
  const shed = (t: string) => ({ kind: 'building' as const, id: s.buildings.find((b) => b.type === t)!.id });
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
  const f = s.fields[id];
  if (!f || f.jobId) return;
  // Own machines first where wanted; the contractor when we have no machine for the job.
  const job = (kind: JobKind, crop: CropId | null = null, opts: JobOpts = {}) =>
    (!contractor && send(s, { type: 'startJob', fieldId: id, kind, contractor: false, crop, opts }) === null) ||
    send(s, { type: 'startJob', fieldId: id, kind, contractor: true, crop, opts }) === null;
  const crop = ROTATION[turn.n % ROTATION.length];
  if (f.status === 'ripe') job('harvest');
  else if (f.status === 'stubble') job('plow');
  else if (f.status === 'plowed' && inWindow(toDate(s.hour).dayOfYear, CROPS[crop].sowWindow)) {
    if (f.nitrogen < 0.8) job('spread');
    else if (job('sow', crop)) turn.n++;
  } else if (f.status === 'growing' && f.weeds > 0.15) job('spray', null, { product: 'herbicide' });
}

/** The player's day, run at each midnight. Commands may fail (no money, nothing to sell); that is part of the script. */
function playDay(s: GameState, day: number, turns: Record<string, { n: number }>) {
  tend(s, 'f1', false, turns.f1);
  tend(s, 'f4', false, turns.f4);
  tend(s, 'f3', true, turns.f3);
  if (day % 30 === 15) for (const commodity of SELLS) send(s, { type: 'sell', commodity, tonnes: s.storage[commodity] / 2 });
  if (day % 45 === 5) {
    const open = s.contracts.find((c) => !c.accepted);
    if (open) send(s, { type: 'acceptContract', contractId: open.id });
  }
  if (day % 10 === 0) for (const c of s.contracts) if (c.accepted) send(s, { type: 'deliverContract', contractId: c.id });
  if (day % 90 === 0) for (const m of s.machines) if (m.condition < 0.6) send(s, { type: 'repairMachine', machineId: m.id });
  if (day === 200) send(s, { type: 'buyMachine', machine: 'mower' });
  if (day === 400) {
    const pigs = s.herds.find((h) => h.species === 'pig');
    if (pigs) send(s, { type: 'sellAnimals', herdId: pigs.id, count: Math.floor(pigs.count / 2) });
  }
  if (day === 500) send(s, { type: 'repayLoan', amount: 200_000 });
  if (day === 700) send(s, { type: 'takeLoan', amount: 150_000 });
}

interface Run {
  checkpoints: string[];
  state: GameState;
}

/** Play the whole script, hashing the state after setup, every `CHECK_EVERY` days and at the end. */
function play(difficulty: Difficulty, opts: { roundTripAt?: number } = {}): Run {
  let s = setup(difficulty);
  const turns = { f1: { n: 0 }, f3: { n: 1 }, f4: { n: 2 } };
  const checkpoints: string[] = [hashState(s)];
  for (let day = 0; day < DAYS; day++) {
    if (day === opts.roundTripAt) s = JSON.parse(JSON.stringify(s)) as GameState;
    playDay(s, day, turns);
    tickHours(s, 24);
    if ((day + 1) % CHECK_EVERY === 0) checkpoints.push(hashState(s));
  }
  checkpoints.push(hashState(s));
  return { checkpoints, state: s };
}

const DIFFICULTIES: Difficulty[] = ['cozy', 'hard'];

describe('determinism', () => {
  // Each difficulty is played once and shared by the tests below (a run takes a few seconds).
  const cache: Partial<Record<Difficulty, Run>> = {};
  const runs = new Proxy(cache, { get: (c, d: Difficulty) => (c[d] ??= play(d)) }) as Record<Difficulty, Run>;

  it('the script really plays a farm (neighbours, contracts, several species, both work modes)', () => {
    for (const d of DIFFICULTIES) {
      const s = runs[d].state;
      expect(s.rivals.length).toBe(3);
      expect(new Set(s.herds.map((h) => h.species)).size).toBeGreaterThanOrEqual(4);
      expect(Object.keys(s.ledger).length).toBeGreaterThanOrEqual(3);
      expect(s.flags.sold).toBe(true);
      expect(s.flags.contract).toBe(true);
    }
  });

  it('matches the committed golden hashes', () => {
    const actual = Object.fromEntries(DIFFICULTIES.map((d) => [d, runs[d].checkpoints]));
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN, JSON.stringify(actual, null, 2) + '\n');
      return;
    }
    expect(existsSync(GOLDEN), 'determinism.golden.json is missing: run with UPDATE_GOLDEN=1').toBe(true);
    const expected = JSON.parse(readFileSync(GOLDEN, 'utf8'));
    expect(actual, 'game behaviour changed; see the header of determinism.test.ts').toEqual(expected);
  });

  it('gives identical states when the same script runs twice', () => {
    const again = play('hard');
    expect(again.checkpoints).toEqual(runs.hard.checkpoints);
    expect(JSON.stringify(again.state)).toBe(JSON.stringify(runs.hard.state));
  });

  it('ends in the same state after a save and load mid-game', () => {
    const resumed = play('cozy', { roundTripAt: 500 });
    expect(resumed.checkpoints.at(-1)).toBe(runs.cozy.checkpoints.at(-1));
  });
});

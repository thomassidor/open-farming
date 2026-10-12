// Saves: the JSON round trip, and upgrading saves from every older version, including frozen
// save files in fixtures/ written the way those versions wrote them.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PLAYER, SAVE_VERSION, newGame, type GameState } from '../sim/state';
import { streamSeed } from '../sim/rng';
import { COMMODITIES, type Commodity } from '../sim/data';
import { makeField } from '../sim/fields';
import { startJob } from '../sim/jobs';
import { tickHours } from '../sim/tick';
import { deserialize, restore, serialize } from './persistence';
import { NODE_IDS, isUnlocked } from '../sim/progress';
import { farm, fresh } from '../sim/testkit';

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

  it('upgrades a version 10 save with empty finance history', () => {
    const old = JSON.parse(serialize(farm(12)));
    old.version = 10;
    delete old.finance;
    const b = deserialize(JSON.stringify(old));
    expect(b.finance).toEqual({ weekly: [], months: {} });
    tickHours(b, 24 * 40);
    expect(b.finance.weekly.length).toBeGreaterThan(0);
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

/** A frozen save file from `fixtures/`, as the player's disk would hold it. */
function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

/** Every number in a state, so a migration that leaves NaN or undefined maths behind is caught. */
function numbers(x: unknown, path = 's', out: [string, number][] = []): [string, number][] {
  if (typeof x === 'number') out.push([path, x]);
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) numbers(v, `${path}.${k}`, out);
  return out;
}

/** A loaded save has everything a game made today has. */
function expectCurrentShape(s: GameState) {
  expect(s.version).toBe(SAVE_VERSION);
  const today = newGame('kirke-hyllinge', 1);
  for (const k of Object.keys(today)) expect(s, k).toHaveProperty(k);
  const field = Object.keys(makeField({ id: 'fx', ha: 1, soil: 0.5, perimeterM: 400, realCrop: '' }, 'owned'));
  for (const f of [...Object.values(s.fields), ...s.rivals.flatMap((r) => Object.values(r.fields))]) {
    for (const k of field) expect(f, `${f.id}.${k}`).toHaveProperty(k);
  }
  for (const c of Object.keys(COMMODITIES) as Commodity[]) {
    expect(s.storage[c], c).toBeTypeOf('number');
    expect(s.quality[c], c).toBeTypeOf('number');
    expect(s.priceDrift[c], c).toBeTypeOf('number');
    expect(s.priceHistory[c], c).toBeInstanceOf(Array);
  }
  for (const m of s.machines) expect(m).toMatchObject({ hours: expect.any(Number), condition: expect.any(Number) });
  for (const j of Object.values(s.jobs)) expect(j).toMatchObject({ travelTotal: expect.any(Number), travelH: expect.any(Number), createdHour: expect.any(Number) });
  expect(s.weather.soilMoisture).toBeTypeOf('number');
  for (const [path, v] of numbers(s)) expect(Number.isFinite(v), path).toBe(true);
}

describe('frozen old saves', () => {
  it('opens a first save, from before saves had a version or a region', () => {
    const s = deserialize(fixture('save-v1.json'));
    expectCurrentShape(s);
    expect(s).toMatchObject({ regionId: 'kirke-hyllinge', difficulty: 'cozy', manure: 0, contracts: [], organic: null, rivals: [], race: null, startLoanLeft: 0 });
    expect(s.fields.f1).toMatchObject({ crop: 'springBarley', history: [], rotation: 1, weeds: 0 });
    expect(s.jobs.j7).toMatchObject({ from: null, travelTotal: 0, createdHour: -1 });
    expect(s.machines[0]).toMatchObject({ hours: 0, condition: 1 });
    expect(s.storage).toMatchObject({ barley: 20, hay: 5, straw: 0, silage: 0 });
    // From before the farm book: everything is learned, without a burst of celebrations.
    expect(s.progress.learned).toEqual(NODE_IDS);
    expect(s.log.some((e) => e.kind === 'celebrate')).toBe(false);

    tickHours(s, 24 * 5);
    expectCurrentShape(s);
    expect(s.jobs.j7).toBeUndefined(); // the contractor finished mowing
    expect(s.storage.hay).toBeGreaterThan(5);
  });

  it('opens a version 13 save, keeping its farm book and neighbours', () => {
    const s = deserialize(fixture('save-v13.json'));
    expectCurrentShape(s);
    expect(s).toMatchObject({ regionId: 'jyllinge', difficulty: 'hard', loan: 1_150_000, startLoanLeft: 950_000 });
    expect(s.progress).toMatchObject({ points: 2, earned: 6, learned: ['soilCare', 'grazing', 'beefHerd'] });
    expect(isUnlocked(s, 'machine', 'combine')).toBe(false);
    expect(s.storage).toMatchObject({ wheat: 35.5, rye: 0, beans: 0, sugarBeet: 0, silage: 0 });
    expect(s.fields.f1).toMatchObject({ crop: 'winterWheat', history: ['springBarley', 'winterRapeseed'], weeds: 0, damage: 0 });
    expect(s.fields.f1.lime).toBeCloseTo(0.55 + 0.4 * 0.75);
    expect(s.rivals[0].fields.f100.lime).toBeCloseTo(0.55 + 0.4 * 0.5);
    expect(s.farmRng).toBe(streamSeed(424242, PLAYER));

    // It plays on deterministically from where it was saved.
    const t = deserialize(fixture('save-v13.json'));
    tickHours(s, 24 * 5);
    tickHours(t, 24 * 5);
    expectCurrentShape(s);
    expect(serialize(t)).toBe(serialize(s));
  });

  it('opens a version 14 save, giving the farm its own random stream from the seed', () => {
    const raw = JSON.parse(fixture('save-v14.json'));
    const s = deserialize(fixture('save-v14.json'));
    expectCurrentShape(s);
    expect(s).toMatchObject({ regionId: 'toroe-huse', difficulty: 'hard', seed: 31337 });
    // The world's stream carries on untouched; the farm's starts where a new game's would.
    expect(s.rng).toBe(raw.rng);
    expect(s.farmRng).toBe(streamSeed(31337, PLAYER));
    expect(s.rivals[0].rng).toBe(raw.rivals[0].rng);
    expect(s.herds[0]).toMatchObject({ species: 'sheep', count: 6 });

    const t = deserialize(fixture('save-v14.json'));
    tickHours(s, 24 * 60);
    tickHours(t, 24 * 60);
    expectCurrentShape(s);
    expect(serialize(t)).toBe(serialize(s));
  });

  it('opens a version 15 save, with neighbours, a race and field work under way', () => {
    const raw = JSON.parse(fixture('save-v15.json'));
    const s = deserialize(fixture('save-v15.json'));
    expectCurrentShape(s);
    expect(s).toMatchObject({ regionId: 'morup-moelle', difficulty: 'cozy', seed: 777, rng: raw.rng, farmRng: raw.farmRng });
    expect(Object.keys(s.jobs)).toEqual(['j11', 'j12']);
    expect(s.rivals.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(s.race).toMatchObject({ target: 5_000_000, winner: null });

    const t = deserialize(fixture('save-v15.json'));
    tickHours(s, 24 * 60);
    tickHours(t, 24 * 60);
    expectCurrentShape(s);
    expect(serialize(t)).toBe(serialize(s));
    expect(Object.keys(s.jobs)).toEqual([]);
  });

  it('refuses a save from a newer version, and a file that is not a save', () => {
    const newer = { ...JSON.parse(fixture('save-v13.json')), version: SAVE_VERSION + 1 };
    expect(() => restore(newer)).toThrow(/newer version/);
    expect(() => deserialize('{"hello": "world"}')).toThrow(/not a valid save/i);
    expect(() => restore(null)).toThrow(/not a valid save/i);
  });
});

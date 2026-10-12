// Saves: the JSON round trip, and upgrading saves from every older version, including frozen
// save files in fixtures/ written the way those versions wrote them.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PLAYER, SAVE_VERSION, newFarm, newGame, npcFarms, ownershipErrors, type GameState } from '../sim/state';
import { streamSeed } from '../sim/rng';
import { COMMODITIES, type Commodity } from '../sim/data';
import { makeField } from '../sim/fields';
import { startJob } from '../sim/jobs';
import { tickHours } from '../sim/tick';
import { deserialize, restore, serialize } from './persistence';
import { NODE_IDS, isUnlocked } from '../sim/progress';
import { farm, fresh, race } from '../sim/testkit';

/**
 * A game as version 15 wrote it, from today's state: the player's farm at the top level, the
 * neighbours in `rivals`. The older-version tests below take this and remove what their version lacked.
 */
function asV15(g: GameState): any {
  const { owners: _owners, race, ...world } = g.world;
  const { id: _id, name: _name, colour: _colour, controller: _c, rng, ...player } = g.farms[PLAYER];
  const rivals = npcFarms(g).map((r) => ({
    id: r.id,
    name: r.name,
    colour: r.colour,
    temper: r.controller.temper,
    rng: r.rng,
    homeFieldId: r.homeFieldId,
    money: r.money,
    loan: r.loan,
    startLoanLeft: r.startLoanLeft,
    fields: r.fields,
    prospects: r.controller.prospects,
    work: r.controller.work,
    harvestedT: r.progress.harvestedT,
  }));
  const flat = { version: 15, ...world, farmRng: rng, ...player, rivals, race: race && { ...race, winner: race.winner === PLAYER ? 'player' : race.winner } };
  return JSON.parse(JSON.stringify(flat));
}

describe('save', () => {
  it('round-trips through JSON and stays deterministic', () => {
    const a = farm(99);
    startJob(a.world, a.farms.p1, 'f1', 'plow', true);
    tickHours(a, 24 * 30);
    const b = deserialize(serialize(a));
    expect(b).toEqual(a);
    tickHours(a, 24 * 90);
    tickHours(b, 24 * 90);
    expect(serialize(b)).toBe(serialize(a));
  });

  it('upgrades a version 3 save with sensible defaults', () => {
    const a = farm(5);
    const old = asV15(a);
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
    expect(b.world.difficulty).toBe('cozy');
    expect(b.farms.p1.fields.f1).toMatchObject({ history: [], rotation: 1 });
    expect(b.farms.p1.fields.f1.nitrogen).toBeGreaterThan(0.5);
    expect(b.version).toBe(SAVE_VERSION);
    expect(b.farms.p1).toMatchObject({ manure: 0, contracts: [], organic: null, goals: [], offers: [] });
    expect(b.farms.p1.storage.straw).toBe(0);
    expect(b.farms.p1.quality.wheat).toBe(1);
    expect(b.world.weather.soilMoisture).toBe(0.5);
    expect(b.farms.p1.machines[0]).toMatchObject({ hours: 0, condition: 1 });
    tickHours(b, 24 * 400);
    expect(Number.isFinite(b.farms.p1.money)).toBe(true);
  });

  it('upgrades a version 9 save with no neighbours', () => {
    const old = asV15(farm(12));
    old.version = 9;
    delete old.rivals;
    delete old.race;
    const b = deserialize(JSON.stringify(old));
    expect(b.version).toBe(SAVE_VERSION);
    expect(Object.keys(b.farms)).toEqual([PLAYER]);
    expect(b.world.race).toBeNull();
    tickHours(b, 24 * 40);
  });

  it('upgrades a version 10 save with empty finance history', () => {
    const old = asV15(farm(12));
    old.version = 10;
    delete old.finance;
    const b = deserialize(JSON.stringify(old));
    expect(b.farms.p1.finance).toEqual({ weekly: [], months: {} });
    tickHours(b, 24 * 40);
    expect(b.farms.p1.finance.weekly.length).toBeGreaterThan(0);
  });

  it('gives saves from before the farm book everything, without a burst of celebrations', () => {
    const a = fresh(5);
    a.farms.p1.flags.harvested = true;
    const old = asV15(a);
    old.version = 12;
    delete old.progress;
    const b = deserialize(JSON.stringify(old));
    expect(b.version).toBe(SAVE_VERSION);
    expect(isUnlocked(b.farms.p1, 'machine', 'combine')).toBe(true);
    expect(b.farms.p1.progress.milestones.harvest).toBe(true);
    expect(b.farms.p1.log.some((e) => e.kind === 'celebrate')).toBe(false);
  });

  it('upgrades a version 13 save with the new commodities and clean fields', () => {
    const a = farm(5);
    const old = asV15(a);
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
    expect(b.farms.p1.storage.silage).toBe(0);
    expect(b.world.priceDrift.rye).toBe(1);
    expect(b.farms.p1.fields.f1).toMatchObject({ weeds: 0, pests: 0, disease: 0, damage: 0 });
    expect(b.farms.p1.fields.f1.lime).toBeGreaterThan(0.5);
    tickHours(b, 24 * 200);
    expect(Number.isFinite(b.farms.p1.money)).toBe(true);
  });

  it('splits a version 15 save into the world and farms, the neighbours keeping their ids and streams', () => {
    const a = race(8, 3);
    tickHours(a, 24 * 200);
    const old = asV15(a);
    old.race.winner = 'player';
    const b = deserialize(JSON.stringify(old));
    expect(b.version).toBe(SAVE_VERSION);
    expect(Object.keys(b.farms)).toEqual([PLAYER, 'r1', 'r2', 'r3']);
    expect(b.world.race!.winner).toBe(PLAYER);
    b.world.race!.winner = null;
    // Everything the game knew is where it belongs: the same farms, fields, money and streams.
    expect(b.world).toEqual(a.world);
    for (const id of Object.keys(a.farms)) {
      const { ledger, finance, log, nextId, progress, ...rest } = a.farms[id];
      const human = id === PLAYER;
      // Neighbours kept no books before, so those start afresh.
      expect(b.farms[id]).toMatchObject(human ? a.farms[id] : { ...rest, progress: { ...progress, points: 0, earned: 0 } });
      if (human) expect({ ledger, finance, log, nextId }).toEqual({ ledger: b.farms[id].ledger, finance: b.farms[id].finance, log: b.farms[id].log, nextId: b.farms[id].nextId });
    }
    expect(ownershipErrors(b)).toEqual([]);
    // And it plays on exactly as the game it was saved from.
    b.world.race = a.world.race;
    tickHours(a, 24 * 100);
    tickHours(b, 24 * 100);
    expect(b.farms.p1).toEqual(a.farms.p1);
    for (const r of npcFarms(a)) expect(b.farms[r.id].money).toBe(r.money);
    expect(b.world).toEqual(a.world);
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
  for (const k of Object.keys(today.world)) expect(s.world, k).toHaveProperty(k);
  const farmKeys = Object.keys(newFarm(today.world, 'x', 'x', 0, { kind: 'human' }));
  for (const farm of Object.values(s.farms)) for (const k of farmKeys) expect(farm, `${farm.id}.${k}`).toHaveProperty(k);
  const field = Object.keys(makeField({ id: 'fx', ha: 1, soil: 0.5, perimeterM: 400, realCrop: '' }, 'owned'));
  for (const f of Object.values(s.farms).flatMap((farm) => Object.values(farm.fields))) {
    for (const k of field) expect(f, `${f.id}.${k}`).toHaveProperty(k);
  }
  expect(ownershipErrors(s)).toEqual([]);
  for (const c of Object.keys(COMMODITIES) as Commodity[]) {
    expect(s.farms.p1.storage[c], c).toBeTypeOf('number');
    expect(s.farms.p1.quality[c], c).toBeTypeOf('number');
    expect(s.world.priceDrift[c], c).toBeTypeOf('number');
    expect(s.world.priceHistory[c], c).toBeInstanceOf(Array);
  }
  for (const m of s.farms.p1.machines) expect(m).toMatchObject({ hours: expect.any(Number), condition: expect.any(Number) });
  for (const j of Object.values(s.farms.p1.jobs)) expect(j).toMatchObject({ travelTotal: expect.any(Number), travelH: expect.any(Number), createdHour: expect.any(Number) });
  expect(s.world.weather.soilMoisture).toBeTypeOf('number');
  for (const [path, v] of numbers(s)) expect(Number.isFinite(v), path).toBe(true);
}

describe('frozen old saves', () => {
  it('opens a first save, from before saves had a version or a region', () => {
    const s = deserialize(fixture('save-v1.json'));
    expectCurrentShape(s);
    expect(s.world).toMatchObject({ regionId: 'kirke-hyllinge', difficulty: 'cozy', race: null });
    expect(s.farms).toMatchObject({ p1: { manure: 0, contracts: [], organic: null, startLoanLeft: 0 } });
    expect(Object.keys(s.farms)).toEqual([PLAYER]);
    expect(s.farms.p1.fields.f1).toMatchObject({ crop: 'springBarley', history: [], rotation: 1, weeds: 0 });
    expect(s.farms.p1.jobs.j7).toMatchObject({ from: null, travelTotal: 0, createdHour: -1 });
    expect(s.farms.p1.machines[0]).toMatchObject({ hours: 0, condition: 1 });
    expect(s.farms.p1.storage).toMatchObject({ barley: 20, hay: 5, straw: 0, silage: 0 });
    // From before the farm book: everything is learned, without a burst of celebrations.
    expect(s.farms.p1.progress.learned).toEqual(NODE_IDS);
    expect(s.farms.p1.log.some((e) => e.kind === 'celebrate')).toBe(false);

    tickHours(s, 24 * 5);
    expectCurrentShape(s);
    expect(s.farms.p1.jobs.j7).toBeUndefined(); // the contractor finished mowing
    expect(s.farms.p1.storage.hay).toBeGreaterThan(5);
  });

  it('opens a version 13 save, keeping its farm book and neighbours', () => {
    const s = deserialize(fixture('save-v13.json'));
    expectCurrentShape(s);
    expect(s.world).toMatchObject({ regionId: 'jyllinge', difficulty: 'hard' });
    expect(s.farms.p1).toMatchObject({ loan: 1_150_000, startLoanLeft: 950_000 });
    expect(s.farms.p1.progress).toMatchObject({ points: 2, earned: 6, learned: ['soilCare', 'grazing', 'beefHerd'] });
    expect(isUnlocked(s.farms.p1, 'machine', 'combine')).toBe(false);
    expect(s.farms.p1.storage).toMatchObject({ wheat: 35.5, rye: 0, beans: 0, sugarBeet: 0, silage: 0 });
    expect(s.farms.p1.fields.f1).toMatchObject({ crop: 'winterWheat', history: ['springBarley', 'winterRapeseed'], weeds: 0, damage: 0 });
    expect(s.farms.p1.fields.f1.lime).toBeCloseTo(0.55 + 0.4 * 0.75);
    expect(npcFarms(s)[0].fields.f100.lime).toBeCloseTo(0.55 + 0.4 * 0.5);
    expect(s.farms.p1.rng).toBe(streamSeed(424242, PLAYER));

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
    expect(s.world).toMatchObject({ regionId: 'toroe-huse', difficulty: 'hard', seed: 31337 });
    // The world's stream carries on untouched; the farm's starts where a new game's would.
    expect(s.world.rng).toBe(raw.rng);
    expect(s.farms.p1.rng).toBe(streamSeed(31337, PLAYER));
    expect(npcFarms(s)[0].rng).toBe(raw.rivals[0].rng);
    expect(s.farms.p1.herds[0]).toMatchObject({ species: 'sheep', count: 6 });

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
    expect(s.world).toMatchObject({ regionId: 'morup-moelle', difficulty: 'cozy', seed: 777, rng: raw.rng });
    expect(s.farms.p1.rng).toBe(raw.farmRng);
    expect(Object.keys(s.farms.p1.jobs)).toEqual(['j11', 'j12']);
    expect(npcFarms(s).map((r) => [r.id, r.name, r.rng, r.money])).toEqual(raw.rivals.map((r: any) => [r.id, r.name, r.rng, r.money]));
    expect(s.world.owners).toEqual({ f1: 'p1', f2: 'p1', f5: 'p1', f100: 'r1', f200: 'r2' });
    expect(s.world.race).toMatchObject({ target: 5_000_000, winner: null });

    const t = deserialize(fixture('save-v15.json'));
    tickHours(s, 24 * 60);
    tickHours(t, 24 * 60);
    expectCurrentShape(s);
    expect(serialize(t)).toBe(serialize(s));
    expect(Object.keys(s.farms.p1.jobs)).toEqual([]);
  });

  it('refuses a save from a newer version, and a file that is not a save', () => {
    const newer = { ...JSON.parse(fixture('save-v13.json')), version: SAVE_VERSION + 1 };
    expect(() => restore(newer)).toThrow(/newer version/);
    expect(() => deserialize('{"hello": "world"}')).toThrow(/not a valid save/i);
    expect(() => restore(null)).toThrow(/not a valid save/i);
  });
});

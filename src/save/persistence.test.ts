// Saves: the JSON round trip, and refusing saves made on the old square maps, including frozen
// save files in fixtures/ written the way those versions wrote them.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SAVE_VERSION } from '../sim/state';
import { fuelCapacity } from '../sim/fuel';
import { startJob } from '../sim/jobs';
import { tickHours } from '../sim/tick';
import { FIRST_ROUND_MAP_VERSION, deserialize, opensOnThisMap, restore, serialize } from './persistence';
import { farm } from '../sim/testkit';
import { refreshFieldFacts } from '../sim/fields';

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

  it('fills in commodities a save lacks', () => {
    const a = JSON.parse(serialize(farm(5)));
    delete a.farms.p1.storage.rye;
    delete a.world.priceDrift.rye;
    const b = restore(a);
    expect(b.farms.p1.storage.rye).toBe(0);
    expect(b.world.priceDrift.rye).toBe(1);
  });

  it('opens listed saves only from the round maps on', () => {
    const meta = { slot: 'x', savedAt: 0, hour: 0, money: 0, fields: 1 };
    expect(opensOnThisMap(meta)).toBe(false);
    expect(opensOnThisMap({ ...meta, version: FIRST_ROUND_MAP_VERSION - 1 })).toBe(false);
    expect(opensOnThisMap({ ...meta, version: SAVE_VERSION })).toBe(true);
  });

  it('lists a save from a newer version as one it can’t open, as restore refuses it', () => {
    const meta = { slot: 'x', savedAt: 0, hour: 0, money: 0, fields: 1, version: SAVE_VERSION + 1 };
    expect(opensOnThisMap(meta)).toBe(false);
    expect(() => restore({ ...JSON.parse(serialize(farm(5))), version: SAVE_VERSION + 1 })).toThrow(/newer version/);
  });
});

/** A frozen save file from `fixtures/`, as the player's disk would hold it. */
function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

describe('frozen old saves', () => {
  for (const name of ['save-v1.json', 'save-v13.json', 'save-v14.json', 'save-v15.json']) {
    it(`refuses ${name}, made on the old square maps`, () => {
      expect(() => deserialize(fixture(name))).toThrow(/older map/);
    });
  }

  it('opens a version 17 save: fields learn about natural water, and the farm hears animals need it', () => {
    const s = deserialize(fixture('save-v17.json'));
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.farms.p1.fields.f2.naturalWater).toBe(false);
    expect(s.farms.p1.log.at(-1)!.msg).toMatch(/need water/);
    // Version 22: the Farm stats record starts empty.
    expect(s.farms.p1.stats).toEqual({ years: {}, monthly: [] });
    // Version 24: diesel. The farm's tanks start full, and the price where it began.
    expect(s.world.fuelDrift).toBe(1);
    expect(s.world.fuelHistory).toEqual([]);
    expect(s.farms.p1.fuel).toBe(fuelCapacity(s.farms.p1));
    expect(s.farms.p1.fuel).toBeGreaterThan(0);
    refreshFieldFacts(s, (id) => (id === 'f2' ? { id, ha: 5, soil: 0.6, perimeterM: 900, realCrop: 'Græs', water: true } : undefined));
    expect(s.farms.p1.fields.f2.naturalWater).toBe(true);
    tickHours(s, 24 * 30);
  });

  it('refuses a version 16 save, the last before the round maps', () => {
    const v16 = { ...JSON.parse(serialize(farm(3))), version: 16 };
    expect(() => restore(v16)).toThrow(/older map/);
  });

  it('refuses a save from a newer version, and a file that is not a save', () => {
    const newer = { ...JSON.parse(serialize(farm(3))), version: SAVE_VERSION + 1 };
    expect(() => restore(newer)).toThrow(/newer version/);
    expect(() => deserialize('{"hello": "world"}')).toThrow(/not a valid save/i);
    expect(() => restore(null)).toThrow(/not a valid save/i);
  });
});

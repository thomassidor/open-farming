// Saves: the JSON round trip, filling in what an older save lacks from a new game, and which
// versions open.
import { describe, expect, it } from 'vitest';
import { OLDEST_SAVE_VERSION, SAVE_VERSION } from '../sim/state';
import { startJob } from '../sim/jobs';
import { tickHours } from '../sim/tick';
import { canOpen, deserialize, fillMissing, restore, serialize } from './persistence';
import { farm } from '../sim/testkit';
import released from './released.json';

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

  it('opens a current save exactly as it was written, keys in the same order', () => {
    const a = farm(7);
    tickHours(a, 24 * 10);
    expect(serialize(restore(JSON.parse(serialize(a))))).toBe(serialize(a));
  });

  it('fills in commodities a save lacks', () => {
    const a = JSON.parse(serialize(farm(5)));
    delete a.farms.p1.storage.rye;
    delete a.world.priceDrift.rye;
    const b = restore(a);
    expect(b.farms.p1.storage.rye).toBe(0);
    expect(b.world.priceDrift.rye).toBe(1);
  });

  it('fills in what a save from before a feature lacks from a new game, and plays on', () => {
    const a = JSON.parse(serialize(farm(11)));
    delete a.farms.p1.stats;
    delete a.farms.p1.fuel;
    delete a.world.fuelDrift;
    delete a.world.fuelHistory;
    delete a.world.weather.snow;
    const b = restore(a);
    expect(b.farms.p1.stats).toEqual({ years: {}, monthly: [] });
    expect(b.farms.p1.fuel).toBe(0);
    expect(b.world.fuelDrift).toBe(1);
    expect(b.world.fuelHistory).toEqual([]);
    expect(b.world.weather.snow).toBe(0);
    tickHours(b, 24 * 30);
  });
});

describe('fillMissing', () => {
  it('adds missing keys, going into objects both have, and leaves the rest alone', () => {
    const target: Record<string, any> = { a: 1, list: [1], gone: null, map: { f1: { x: 1 } }, nested: { keep: 2 } };
    fillMissing(target, { a: 9, list: [7, 8], gone: { y: 1 }, map: {}, nested: { keep: 0, added: 3 }, extra: { z: 1 } });
    expect(target).toEqual({ a: 1, list: [1], gone: null, map: { f1: { x: 1 } }, nested: { keep: 2, added: 3 }, extra: { z: 1 } });
    expect(Object.keys(target)).toEqual(['a', 'list', 'gone', 'map', 'nested', 'extra']);
  });

  it('copies what it adds, so saves never share a value with the template', () => {
    const template = { extra: { z: [1] } };
    const target: Record<string, any> = {};
    fillMissing(target, template);
    target.extra.z.push(2);
    expect(template.extra.z).toEqual([1]);
  });
});

describe('versions', () => {
  const meta = { slot: 'x', savedAt: 0, hour: 0, money: 0, fields: 1 };

  it('opens saves from the oldest version still supported to this one', () => {
    expect(canOpen({ ...meta, version: SAVE_VERSION })).toBe(true);
    expect(canOpen({ ...meta, version: OLDEST_SAVE_VERSION })).toBe(true);
  });

  it('refuses a save from before the oldest version, or with none, as restore does', () => {
    expect(canOpen(meta)).toBe(false);
    expect(canOpen({ ...meta, version: OLDEST_SAVE_VERSION - 1 })).toBe(false);
    expect(() => restore({ ...JSON.parse(serialize(farm(3))), version: OLDEST_SAVE_VERSION - 1 })).toThrow(/older version/);
  });

  it('refuses a save from a newer version, as restore does', () => {
    expect(canOpen({ ...meta, version: SAVE_VERSION + 1 })).toBe(false);
    expect(() => restore({ ...JSON.parse(serialize(farm(5))), version: SAVE_VERSION + 1 })).toThrow(/newer version/);
  });

  it('refuses a file that is not a save', () => {
    expect(() => deserialize('{"hello": "world"}')).toThrow(/not a valid save/i);
    expect(() => restore(null)).toThrow(/not a valid save/i);
  });

  // The save version goes up at most once between releases; `npm run deploy` records each release's.
  it('is bumped at most once since the last release', () => {
    expect(SAVE_VERSION).toBeLessThanOrEqual(released.saveVersion + 1);
    expect(OLDEST_SAVE_VERSION).toBeLessThanOrEqual(SAVE_VERSION);
  });
});

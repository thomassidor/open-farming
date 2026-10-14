import { describe, expect, it } from 'vitest';
import { apply } from './apply';
import { FISH, FISHING } from './data';
import { PLAYER } from './state';
import { HOME, PASTURE, farm, testContext } from './testkit';

const CTX = testContext([HOME, PASTURE]);
const catchOne = (s: ReturnType<typeof farm>, ctx = CTX) => apply(s, PLAYER, { type: 'catchFish' }, ctx);

describe('fishing', () => {
  it('lands a fish worth a little, booked as fishing and noted in the diary', () => {
    const s = farm();
    const p = s.farms.p1;
    const before = p.money;
    expect(catchOne(s)).toBeNull();
    const gain = p.money - before;
    const most = Math.max(...Object.values(FISH).map((f) => f.value[1]));
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThanOrEqual(most);
    expect(p.ledger[Object.keys(p.ledger).map(Number).at(-1)!].Fishing).toBe(gain);
    expect(p.log.at(-1)!.msg).toMatch(/^Caught an? \w+ in the bay/);
  });

  it('stops after the day’s catch and bites again the next day', () => {
    const s = farm();
    for (let i = 0; i < FISHING.perDay; i++) expect(catchOne(s)).toBeNull();
    const money = s.farms.p1.money;
    expect(catchOne(s)).toBe('The fish aren’t biting any more today.');
    expect(s.farms.p1.money).toBe(money);
    s.world.hour += 24;
    expect(catchOne(s)).toBeNull();
  });

  it('needs sea', () => {
    const s = farm();
    expect(catchOne(s, { ...CTX, hasSea: () => false })).toBe('There’s no sea here to fish in.');
    expect(s.farms.p1.fishing).toBeUndefined();
  });

  it('draws the catch from the farm’s own stream, the same for the same seed', () => {
    const a = farm(), b = farm();
    const worldRng = a.world.rng;
    catchOne(a);
    catchOne(b);
    expect(a.farms.p1.money).toBe(b.farms.p1.money);
    expect(a.world.rng).toBe(worldRng);
  });
});

// Neighbouring farms: determinism, fair starts, sensible farming and the race.
import { describe, expect, it } from 'vitest';
import { npcFarms, ownerOf, ownershipErrors } from './state';
import { buyField, leaseField } from './commands';
import { tickHours } from './tick';
import { landPrice, startBudget } from './economy';
import { farmNetWorth } from './finance';
import { ECONOMY } from './data';
import { deserialize, serialize } from '../save/persistence';
import { addRivals, chooseCrop, standings } from './rivals';
import { HOME, farm, race, rivalSeeds } from './testkit';

describe('neighbours', () => {
  it('leaves a game without neighbours exactly as it was', () => {
    const a = farm(7);
    const b = farm(7);
    addRivals(b, []);
    expect(b.world.race).toBeNull();
    tickHours(a, 24 * 400);
    tickHours(b, 24 * 400);
    expect(serialize(b)).toBe(serialize(a));
  });

  it('never disturbs the weather, the market or your own farm', () => {
    const a = farm(8);
    const b = race(8, 4);
    tickHours(a, 24 * 500);
    tickHours(b, 24 * 500);
    expect(b.world.rng).toBe(a.world.rng);
    expect(b.world.weather).toEqual(a.world.weather);
    expect(b.world.priceDrift).toEqual(a.world.priceDrift);
    expect(b.farms.p1.fields).toEqual(a.farms.p1.fields);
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
    expect(npcFarms(s)).toHaveLength(4);
    expect(new Set(npcFarms(s).map((r) => r.controller.temper))).toEqual(new Set(['careful', 'steady', 'bold']));
    for (const r of npcFarms(s)) {
      expect(Object.keys(r.fields)).toEqual([r.homeFieldId]);
      expect(r.money).toBe(startBudget() - r.fields[r.homeFieldId!].value);
      expect(r.loan).toBe(ECONOMY.startLoan);
      expect(farmNetWorth(s.world, r)).toBe(ECONOMY.startMoney);
    }
    expect(s.world.race).toEqual({ target: 10_000_000, winner: null, wonAt: null });
  });

  it("won't let you buy or lease a neighbour's field, until they let it go", () => {
    const s = race(4);
    const r = npcFarms(s)[0];
    const home = rivalSeeds(1)[0].home;
    s.farms.p1.money = 1e8;
    expect(buyField(s, s.farms.p1, home)).toBe(`This field belongs to ${r.name}.`);
    expect(leaseField(s, s.farms.p1, home)).toMatch(/belongs to/);
    expect(ownerOf(s, home.id)).toBe(r);
    delete r.fields[home.id];
    delete s.world.owners[home.id];
    expect(buyField(s, s.farms.p1, home)).toBeNull();
    expect(ownerOf(s, home.id)).toBe(s.farms.p1);
    expect(ownershipErrors(s)).toEqual([]);
  });

  it('farms sensibly: sows in season, harvests, and grows its land', () => {
    const s = race(5);
    tickHours(s, 24 * 365 * 3);
    for (const r of npcFarms(s)) {
      expect(r.progress.harvestedT).toBeGreaterThan(50);
      // A careful neighbour may well keep to its home field for years, holding its cash back.
      if (r.controller.temper !== 'careful') expect(Object.keys(r.fields).length).toBeGreaterThan(1);
      for (const f of Object.values(r.fields)) {
        expect(f.nitrogen).toBeGreaterThan(0.3);
        // Neighbours never leave a crop to rot in the field.
        expect(f.ripeDays).toBeLessThan(21);
      }
    }
  });

  it('picks crops by margin and rotation', () => {
    const s = race(6);
    const r = npcFarms(s)[0];
    const f = Object.values(r.fields)[0];
    f.status = 'stubble';
    f.crop = null;
    // In mid-March a spring cereal goes in rather than the field waiting for autumn; after two wheats, rapeseed.
    expect(['springBarley', 'oats']).toContain(chooseCrop(s.world, r, f, 75));
    expect(chooseCrop(s.world, r, f, 330)).toBeNull(); // late November: nothing until spring
    f.history = ['winterWheat', 'winterWheat'];
    expect(chooseCrop(s.world, r, f, 225)).toBe('winterRapeseed');
  });

  it('bold farms take on more land than careful ones', () => {
    let bold = 0;
    let careful = 0;
    for (const seed of [31, 32, 33, 34, 35]) {
      const s = race(seed, 3);
      tickHours(s, 24 * 365 * 3);
      const ha = (t: string) => Object.values(npcFarms(s).find((r) => r.controller.temper === t)!.fields).reduce((a, f) => a + f.ha, 0);
      bold += ha('bold');
      careful += ha('careful');
    }
    expect(bold).toBeGreaterThan(careful);
  });

  it('declares the first farm past the target the winner, once', () => {
    const s = race(9, 2, 1_000_000);
    tickHours(s, 24 * 2);
    expect(s.world.race!.winner).toBeTruthy();
    expect(s.world.race!.wonAt).toBeLessThanOrEqual(s.world.hour);
    expect(standings(s)[0].id).toBe(s.world.race!.winner);
    const notices = () => s.farms.p1.log.filter((e) => e.kind === 'reminder' && /first/.test(e.msg)).length;
    expect(notices()).toBe(1);
    tickHours(s, 24 * 30);
    expect(notices()).toBe(1);
  });

  it("counts everything on your farm in your net worth", () => {
    const s = farm(10);
    const before = farmNetWorth(s.world, s.farms.p1);
    expect(before).toBe(s.farms.p1.money + landPrice(HOME.ha, HOME.soil));
    s.farms.p1.storage.wheat = 10;
    expect(farmNetWorth(s.world, s.farms.p1)).toBeGreaterThan(before + 10_000);
  });
});

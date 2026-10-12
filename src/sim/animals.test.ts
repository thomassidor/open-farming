// Animals: fences and pastures, feeding, housing and manure, winter shelter, calves and bees.
import { describe, expect, it } from 'vitest';
import { type GameState } from './state';
import { buildFence, buyAnimals, buyField, placeBuilding, sellAnimals } from './commands';
import { startJob } from './jobs';
import { jobBlocker } from './work';
import { tickHours } from './tick';
import { effectiveHa, pollinationFactor } from './crops';
import { HONEY, DIFFICULTY, MANURE_PER_HA, N_MAX, SPECIES } from './data';
import { manureCapacity, spaceFor } from './animals';
import { PASTURE, farm, runUntil } from './testkit';

describe('animals', () => {
  it('needs a fence and grows the herd on pasture', () => {
    const s = farm();
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    expect(s.farms.p1.fields.f2.status).toBe('grass');
    expect(buyAnimals(s.world, s.farms.p1, 'sheep', 10, { kind: 'field', id: 'f2' })).toMatch(/fence/i);
    expect(buildFence(s.world, s.farms.p1, 'f2')).toBeNull();
    expect(buyAnimals(s.world, s.farms.p1, 'sheep', 10, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 60); // past 1 April
    expect(s.farms.p1.herds[0].count).toBeGreaterThan(10);
    expect(s.farms.p1.herds[0].health).toBeGreaterThan(0.7);
  });

  it('lets you sow grass, but not other crops, under grazing animals', () => {
    const s = farm();
    expect(buyField(s, s.farms.p1, { ...PASTURE, realCrop: 'Vårbyg' })).toBeNull();
    expect(s.farms.p1.fields.f2.status).toBe('stubble');
    expect(buildFence(s.world, s.farms.p1, 'f2')).toBeNull();
    expect(buyAnimals(s.world, s.farms.p1, 'sheep', 10, { kind: 'field', id: 'f2' })).toBeNull();
    expect(startJob(s.world, s.farms.p1, 'f2', 'sow', true, 'springBarley')).toMatch(/animals/i);
    expect(startJob(s.world, s.farms.p1, 'f2', 'sow', true, 'grass')).toBeNull();
    tickHours(s, 24 * 3);
    expect(s.farms.p1.fields.f2.status).toBe('grass');
    expect(s.farms.p1.herds[0].location.id).toBe('f2');
  });

  it('only trades whole animals', () => {
    const s = farm();
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    expect(buildFence(s.world, s.farms.p1, 'f2')).toBeNull();
    expect(buyAnimals(s.world, s.farms.p1, 'sheep', 2.5, { kind: 'field', id: 'f2' })).toBeNull();
    expect(s.farms.p1.herds[0].count).toBe(2);
    expect(sellAnimals(s.world, s.farms.p1, s.farms.p1.herds[0].id, 0.5)).toBeNull();
    expect(s.farms.p1.herds[0].count).toBe(2);
  });

  it('uses stored feed even when the rest cannot be bought', () => {
    const s = farm();
    s.farms.p1.money = 1e7;
    expect(placeBuilding(s.world, s.farms.p1, 'pigsty', 'f1', 9.92, 55.255, 0)).toBeNull();
    const sty = s.farms.p1.buildings.at(-1)!.id;
    expect(buyAnimals(s.world, s.farms.p1, 'pig', 100, { kind: 'building', id: sty })).toBeNull();
    s.farms.p1.money = 0;
    s.farms.p1.storage.barley = 0.1; // about a third of the 0.28 t daily ration
    tickHours(s, 24);
    expect(s.farms.p1.storage.barley).toBe(0);
    const h = s.farms.p1.herds[0];
    expect(h.health).toBeLessThan(1);
    expect(h.health).toBeGreaterThan(1 - 0.04); // partly fed, so less than a full hungry day
  });
});

describe('livestock', () => {
  function shed(s: GameState) {
    s.farms.p1.money = 1e8;
    expect(placeBuilding(s.world, s.farms.p1, 'cowshed', 'f1', 9.92, 55.255, 0)).toBeNull();
    return s.farms.p1.buildings.at(-1)!.id;
  }

  it('housed cows fill the slurry store, and spreading manure feeds the soil', () => {
    const s = farm();
    const id = shed(s);
    expect(buyAnimals(s.world, s.farms.p1, 'cow', 50, { kind: 'building', id })).toBeNull();
    tickHours(s, 24 * 10);
    expect(s.farms.p1.manure).toBeCloseTo(50 * SPECIES.cow.manurePerDay * 10, 1);
    expect(s.farms.p1.ledger[1]['Bedding']).toBeLessThan(0); // no straw stored, so bedding is bought
    tickHours(s, 24 * 400);
    expect(s.farms.p1.manure).toBeLessThanOrEqual(manureCapacity(s.farms.p1));
    expect(s.farms.p1.log.some((e) => /manure store is full/i.test(e.msg))).toBe(true);

    const f = s.farms.p1.fields.f1;
    const n0 = f.nitrogen;
    const stock = s.farms.p1.manure;
    expect(startJob(s.world, s.farms.p1, 'f1', 'spread', true, null, null, { source: 'manure' })).toBeNull();
    expect(s.farms.p1.manure).toBeCloseTo(stock - MANURE_PER_HA * effectiveHa(s.farms.p1, f));
    runUntil(s, () => !f.jobId, 10);
    expect(f.nitrogen).toBeGreaterThan(Math.min(N_MAX - 0.01, n0 + 0.2));
  });

  it('dairy cows out in winter without shelter give less milk', () => {
    const milkIn = (sheltered: boolean) => {
      const s = farm(3);
      s.farms.p1.money = 1e8;
      expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
      expect(buildFence(s.world, s.farms.p1, 'f2')).toBeNull();
      if (sheltered) expect(placeBuilding(s.world, s.farms.p1, 'barn', 'f2', 9.92, 55.255, 0)).toBeNull();
      expect(buyAnimals(s.world, s.farms.p1, 'cow', 5, { kind: 'field', id: 'f2' })).toBeNull();
      s.world.hour += 24 * 275; // 1 December
      const before = s.farms.p1.ledger[1]?.['Milk'] ?? 0;
      tickHours(s, 24 * 10);
      return (s.farms.p1.ledger[1]['Milk'] ?? 0) - before;
    };
    const open = milkIn(false);
    const roof = milkIn(true);
    expect(open).toBeLessThan(roof * (1 - DIFFICULTY.cozy.winterMilkLoss) + 1);
  });

  it('beef cows calve in April and the weaners are sold in October', () => {
    const s = farm();
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    expect(buildFence(s.world, s.farms.p1, 'f2')).toBeNull();
    expect(buyAnimals(s.world, s.farms.p1, 'beef', 8, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 45); // mid-April
    const h = s.farms.p1.herds[0];
    expect(h.calves).toBeGreaterThan(4);
    expect(h.count).toBe(8);
    const before = s.farms.p1.ledger[1]['Livestock'];
    tickHours(s, 24 * 185); // past 1 October
    expect(h.calves).toBe(0);
    expect(s.farms.p1.ledger[1]['Livestock'] - before).toBeGreaterThan(4 * SPECIES.beef.weaners!.price * 0.6);
  });
});

describe('bees', () => {
  it('beehives stand among crops and never hold up the plough', () => {
    const s = farm();
    expect(buyAnimals(s.world, s.farms.p1, 'bees', 5, { kind: 'field', id: 'f1' })).toBeNull();
    expect(jobBlocker(s.world, s.farms.p1, s.farms.p1.fields.f1, 'plow')).toBeNull();
    s.farms.p1.fields.f1.status = 'growing';
    s.farms.p1.fields.f1.crop = 'fieldBeans';
    s.farms.p1.fields.f1.growth = 0.5;
    expect(pollinationFactor(s.farms.p1, s.farms.p1.fields.f1)).toBeGreaterThan(1);
    expect(spaceFor(s.farms.p1, 'bees', { kind: 'field', id: 'f1' })).toBe(Math.floor(effectiveHa(s.farms.p1, s.farms.p1.fields.f1) * HONEY.hivesPerHa) - 5);
  });
});

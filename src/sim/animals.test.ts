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
    expect(buyField(s, PASTURE)).toBeNull();
    expect(s.fields.f2.status).toBe('grass');
    expect(buyAnimals(s, 'sheep', 10, { kind: 'field', id: 'f2' })).toMatch(/fence/i);
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'sheep', 10, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 60); // past 1 April
    expect(s.herds[0].count).toBeGreaterThan(10);
    expect(s.herds[0].health).toBeGreaterThan(0.7);
  });

  it('lets you sow grass, but not other crops, under grazing animals', () => {
    const s = farm();
    expect(buyField(s, { ...PASTURE, realCrop: 'Vårbyg' })).toBeNull();
    expect(s.fields.f2.status).toBe('stubble');
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'sheep', 10, { kind: 'field', id: 'f2' })).toBeNull();
    expect(startJob(s, 'f2', 'sow', true, 'springBarley')).toMatch(/animals/i);
    expect(startJob(s, 'f2', 'sow', true, 'grass')).toBeNull();
    tickHours(s, 24 * 3);
    expect(s.fields.f2.status).toBe('grass');
    expect(s.herds[0].location.id).toBe('f2');
  });

  it('only trades whole animals', () => {
    const s = farm();
    expect(buyField(s, PASTURE)).toBeNull();
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'sheep', 2.5, { kind: 'field', id: 'f2' })).toBeNull();
    expect(s.herds[0].count).toBe(2);
    expect(sellAnimals(s, s.herds[0].id, 0.5)).toBeNull();
    expect(s.herds[0].count).toBe(2);
  });

  it('uses stored feed even when the rest cannot be bought', () => {
    const s = farm();
    s.money = 1e7;
    expect(placeBuilding(s, 'pigsty', 'f1', 9.92, 55.255, 0)).toBeNull();
    const sty = s.buildings.at(-1)!.id;
    expect(buyAnimals(s, 'pig', 100, { kind: 'building', id: sty })).toBeNull();
    s.money = 0;
    s.storage.barley = 0.1; // about a third of the 0.28 t daily ration
    tickHours(s, 24);
    expect(s.storage.barley).toBe(0);
    const h = s.herds[0];
    expect(h.health).toBeLessThan(1);
    expect(h.health).toBeGreaterThan(1 - 0.04); // partly fed, so less than a full hungry day
  });
});

describe('livestock', () => {
  function shed(s: GameState) {
    s.money = 1e8;
    expect(placeBuilding(s, 'cowshed', 'f1', 9.92, 55.255, 0)).toBeNull();
    return s.buildings.at(-1)!.id;
  }

  it('housed cows fill the slurry store, and spreading manure feeds the soil', () => {
    const s = farm();
    const id = shed(s);
    expect(buyAnimals(s, 'cow', 50, { kind: 'building', id })).toBeNull();
    tickHours(s, 24 * 10);
    expect(s.manure).toBeCloseTo(50 * SPECIES.cow.manurePerDay * 10, 1);
    expect(s.ledger[1]['Bedding']).toBeLessThan(0); // no straw stored, so bedding is bought
    tickHours(s, 24 * 400);
    expect(s.manure).toBeLessThanOrEqual(manureCapacity(s));
    expect(s.log.some((e) => /manure store is full/i.test(e.msg))).toBe(true);

    const f = s.fields.f1;
    const n0 = f.nitrogen;
    const stock = s.manure;
    expect(startJob(s, 'f1', 'spread', true, null, null, { source: 'manure' })).toBeNull();
    expect(s.manure).toBeCloseTo(stock - MANURE_PER_HA * effectiveHa(s, f));
    runUntil(s, () => !f.jobId, 10);
    expect(f.nitrogen).toBeGreaterThan(Math.min(N_MAX - 0.01, n0 + 0.2));
  });

  it('dairy cows out in winter without shelter give less milk', () => {
    const milkIn = (sheltered: boolean) => {
      const s = farm(3);
      s.money = 1e8;
      expect(buyField(s, PASTURE)).toBeNull();
      expect(buildFence(s, 'f2')).toBeNull();
      if (sheltered) expect(placeBuilding(s, 'barn', 'f2', 9.92, 55.255, 0)).toBeNull();
      expect(buyAnimals(s, 'cow', 5, { kind: 'field', id: 'f2' })).toBeNull();
      s.hour += 24 * 275; // 1 December
      const before = s.ledger[1]?.['Milk'] ?? 0;
      tickHours(s, 24 * 10);
      return (s.ledger[1]['Milk'] ?? 0) - before;
    };
    const open = milkIn(false);
    const roof = milkIn(true);
    expect(open).toBeLessThan(roof * (1 - DIFFICULTY.cozy.winterMilkLoss) + 1);
  });

  it('beef cows calve in April and the weaners are sold in October', () => {
    const s = farm();
    expect(buyField(s, PASTURE)).toBeNull();
    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'beef', 8, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 45); // mid-April
    const h = s.herds[0];
    expect(h.calves).toBeGreaterThan(4);
    expect(h.count).toBe(8);
    const before = s.ledger[1]['Livestock'];
    tickHours(s, 24 * 185); // past 1 October
    expect(h.calves).toBe(0);
    expect(s.ledger[1]['Livestock'] - before).toBeGreaterThan(4 * SPECIES.beef.weaners!.price * 0.6);
  });
});

describe('bees', () => {
  it('beehives stand among crops and never hold up the plough', () => {
    const s = farm();
    expect(buyAnimals(s, 'bees', 5, { kind: 'field', id: 'f1' })).toBeNull();
    expect(jobBlocker(s, s.fields.f1, 'plow')).toBeNull();
    s.fields.f1.status = 'growing';
    s.fields.f1.crop = 'fieldBeans';
    s.fields.f1.growth = 0.5;
    expect(pollinationFactor(s, s.fields.f1)).toBeGreaterThan(1);
    expect(spaceFor(s, 'bees', { kind: 'field', id: 'f1' })).toBe(Math.floor(effectiveHa(s, s.fields.f1) * HONEY.hivesPerHa) - 5);
  });
});

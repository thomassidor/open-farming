// The farm book: unlocks, learning nodes, milestones and levels.
import { describe, expect, it } from 'vitest';
import { acceptContract, buildFence, buyAnimals, buyMachine, placeBuilding, startOrganic } from './commands';
import { startJob } from './jobs';
import { quoteJob } from './work';
import { goalEvent } from './goals';
import { checkMilestones, learnNode, isUnlocked, MILESTONES, LEVELS, farmLevel } from './progress';
import { fresh, waterField } from './testkit';

describe('progression', () => {
  it('starts with the basics and keeps the rest locked', () => {
    const s = fresh();
    expect(s.farms.p1.progress).toMatchObject({ points: 2, level: 1, learned: [] });
    expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    expect(buyMachine(s.world, s.farms.p1, 'combine')).toMatch(/Own harvest/);
    expect(placeBuilding(s.world, s.farms.p1, 'silo', 'f1', 9.92, 55.255, 0)).toMatch(/Grain storage/);
    expect(buildFence(s.world, s.farms.p1, 'f1')).toBeNull();
    waterField(s, 'f1');
    expect(buyAnimals(s.world, s.farms.p1, 'sheep', 5, { kind: 'field', id: 'f1' })).toMatch(/Grazing/);
    expect(startJob(s.world, s.farms.p1, 'f1', 'sow', true, 'potatoes')).toMatch(/Root crops/);
    expect(startOrganic(s.world, s.farms.p1)).toMatch(/Organic farming/);
    const offer = s.farms.p1.contracts[0];
    if (offer) expect(acceptContract(s.world, s.farms.p1, offer.id)).toMatch(/Forward contracts/);
    // Contractors still do every job, so a harvest never needs a combine of your own.
    expect(quoteJob(s.world, s.farms.p1, s.farms.p1.fields.f1, 'plow', true).available).toBe(true);
    // No goals the farm can't yet work towards.
    expect(s.farms.p1.goals.some((g) => g.kind === 'contract' || g.kind === 'herd')).toBe(false);
  });

  it('learning a node costs know-how, needs what comes before, and unlocks its content', () => {
    const s = fresh();
    expect(learnNode(s.world, s.farms.p1, 'beefHerd')).toMatch(/Grazing first/);
    expect(learnNode(s.world, s.farms.p1, 'grazing')).toBeNull();
    expect(s.farms.p1.progress.points).toBe(1);
    expect(isUnlocked(s.farms.p1, 'species', 'sheep')).toBe(true);
    expect(buildFence(s.world, s.farms.p1, 'f1')).toBeNull();
    waterField(s, 'f1');
    expect(buyAnimals(s.world, s.farms.p1, 'sheep', 5, { kind: 'field', id: 'f1' })).toBeNull();
    expect(learnNode(s.world, s.farms.p1, 'grazing')).toMatch(/already/);
    expect(learnNode(s.world, s.farms.p1, 'beefHerd')).toMatch(/need 4 know-how/);
    expect(s.farms.p1.log.some((e) => e.celebrate?.kind === 'node' && e.celebrate.id === 'grazing')).toBe(true);
  });

  it('pays each milestone once, and celebrates a new level', () => {
    const s = fresh();
    s.farms.p1.flags.harvested = true;
    s.farms.p1.progress.harvestedT = 600;
    checkMilestones(s.world, s.farms.p1);
    expect(s.farms.p1.progress.milestones).toMatchObject({ harvest: true, harvest100: true, harvest500: true });
    expect(s.farms.p1.progress.earned).toBe(7);
    expect(s.farms.p1.progress.level).toBe(2);
    expect(s.farms.p1.log.some((e) => e.celebrate?.kind === 'level' && e.celebrate.id === '2')).toBe(true);
    checkMilestones(s.world, s.farms.p1);
    expect(s.farms.p1.progress.earned).toBe(7);
    expect(farmLevel(LEVELS.at(-1)!.at + 100)).toBe(LEVELS.length);
  });

  it('a met goal adds a point of know-how', () => {
    const s = fresh();
    s.farms.p1.goals = [{ id: 'gx', kind: 'harvest', text: 'Bring in 20 t', target: 20, progress: 0, reward: 10_000, done: false }];
    const before = s.farms.p1.progress.points;
    goalEvent(s.world, s.farms.p1, { kind: 'harvest', tonnes: 25 });
    expect(s.farms.p1.progress.points).toBe(before + 1);
  });

  it('every milestone has a unique id', () => {
    expect(new Set(MILESTONES.map((m) => m.id)).size).toBe(MILESTONES.length);
  });
});

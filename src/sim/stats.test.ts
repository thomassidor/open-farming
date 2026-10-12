// The Farm stats record: harvests per crop and field, produce, monthly samples, and the queries the panel reads.
import { describe, expect, it } from 'vitest';
import { buildFence, buyAnimals, buyField } from './commands';
import { startJob } from './jobs';
import { tickHours } from './tick';
import { toDate } from './calendar';
import { effectiveHa } from './crops';
import { QUALITY } from './data';
import { statement } from './finance';
import { cropGrade, cropYield, district, fieldRanking, recordHarvest, statSample, yearRows } from './stats';
import { PASTURE, farm, grow, race, runUntil, waterField } from './testkit';

describe('farm stats', () => {
  it('records a harvest by crop and by field', () => {
    const s = farm(5);
    const p1 = s.farms.p1;
    grow(s, 'springBarley');
    const ha = effectiveHa(p1, p1.fields.f1);
    expect(startJob(s.world, p1, 'f1', 'harvest', true)).toBeNull();
    runUntil(s, () => p1.fields.f1.status === 'stubble', 20);
    const y = p1.stats.years[toDate(s.world.hour).year];
    const c = y.crops.springBarley!;
    expect(c.ha).toBeCloseTo(ha);
    expect(c.tonnes).toBeCloseTo(p1.progress.harvestedT);
    expect(cropGrade(c)).toBeGreaterThanOrEqual(QUALITY.min);
    expect(cropGrade(c)).toBeLessThanOrEqual(QUALITY.max);
    expect(y.fields.f1).toEqual([{ crop: 'springBarley', tPerHa: expect.closeTo(cropYield(c), 2) }]);
    expect(fieldRanking(p1).map((r) => r.fieldId)).toEqual(['f1']);
  });

  it('counts cuts of grass apart, so the yield is per cut', () => {
    const s = farm(6);
    const w = s.world;
    const p1 = s.farms.p1;
    recordHarvest(w, p1, 'f2', 5, { crop: 'grass', tonnes: 20, quality: 1 }, true);
    recordHarvest(w, p1, 'f2', 5, { crop: 'grass', tonnes: 10, quality: 1 }, true);
    const g = p1.stats.years[toDate(w.hour).year].crops.grass!;
    expect(g.cuts).toBe(2);
    expect(cropYield(g)).toBeCloseTo(3);
  });

  it('samples the farm on the first of every month, and keeps every sample', () => {
    const s = farm(7);
    tickHours(s, 24 * 365 * 3);
    const m = s.farms.p1.stats.monthly;
    expect(m.length).toBeGreaterThanOrEqual(35);
    for (const x of m) expect(toDate(x.hour).day).toBe(1);
    expect(m.at(-1)!.ha).toBe(10);
  });

  it('records milk from the dairy herd', () => {
    const s = farm(3);
    const p1 = s.farms.p1;
    p1.money = 1e8;
    expect(buyField(s, p1, PASTURE)).toBeNull();
    expect(buildFence(s.world, p1, 'f2')).toBeNull();
    waterField(s, 'f2');
    expect(buyAnimals(s.world, p1, 'cow', 5, { kind: 'field', id: 'f2' })).toBeNull();
    tickHours(s, 24 * 10);
    const litres = p1.stats.years[toDate(s.world.hour).year].produce.Milk!;
    // About 22 litres a cow a day, less for any cow not in full health.
    expect(litres).toBeGreaterThan(5 * 22 * 10 * 0.5);
    expect(litres).toBeLessThanOrEqual(5 * 22 * 10 * 1.3);
  });

  it('gives one row per year, this year as it stands now', () => {
    const s = farm(8);
    tickHours(s, 24 * 400);
    const rows = yearRows(s.world, s.farms.p1);
    expect(rows.map((r) => r.year)).toEqual([1, 2]);
    expect(rows[1].worth).toBe(statSample(s.world, s.farms.p1).worth);
    expect(rows[0].operating).toBeCloseTo(statement(s.farms.p1, 1).operating);
  });

  it("compares the farm's yields with its neighbours'", () => {
    const s = race(9);
    tickHours(s, 24 * 365 * 1.5);
    const year = toDate(s.world.hour).year - 1;
    const d = district(s, 'p1', year);
    expect(d.others).toBe(3);
    const theirs = d.crops.filter((c) => c.theirs !== null);
    expect(theirs.length).toBeGreaterThan(0);
    for (const c of theirs) expect(c.theirs).toBeGreaterThan(0);
    expect(d.resultPerHa.theirs).not.toBeNull();
  });
});

// Advice and wording the UI shows about fields: progress steps, readiness, spray and spread
// choices, rotation notes, labels, and the Finance panel's bills.
import { describe, expect, it } from 'vitest';
import { buildFence, buyAnimals, buyField, leaseField, startFarm } from './commands';
import { fieldReadiness, grazersText, progressOf, recommendedSpray, rotationNote, sprayChoice, spreadChoice, spreadUsable, waitingReason } from './advice';
import { grazersOn } from './animals';
import { bills, monthlyCharges } from './economy';
import { fertilityLabel, fieldName, herdLabel, jobWhat, limeLabel } from './labels';
import { startJob } from './jobs';
import { manureNeeded } from './work';
import { ECONOMY, GRASS, LIME } from './data';
import { newGame } from './state';
import { HOME, PASTURE, farm } from './testkit';

describe('field progress and readiness', () => {
  it('walks the arable year step by step', () => {
    const s = farm();
    const f = s.fields.f1;
    f.status = 'stubble';
    let p = progressOf(s, f);
    expect(p.steps.map((x) => x.label)).toEqual(['Plough', 'Sow', 'Grow', 'Harvest']);
    expect(p.steps.map((x) => x.state)).toEqual(['now', 'todo', 'todo', 'todo']);
    expect(fieldReadiness(s, f)).toEqual({ rank: 3, label: 'Ready to plough or sow' });

    Object.assign(f, { status: 'growing', crop: 'springBarley', growth: 0.5 });
    p = progressOf(s, f);
    expect(p.steps[2]).toEqual({ label: 'Grow', state: 'now', fill: 0.5 });
    expect(p.text).toContain('50% grown');
    expect(fieldReadiness(s, f)).toBeNull();

    f.status = 'ripe';
    expect(progressOf(s, f).text).toBe('Ripe · ready to harvest');
    expect(fieldReadiness(s, f)).toEqual({ rank: 0, label: 'Ready to harvest' });
  });

  it('shows grass as ready to mow from GRASS.mowFrom, unless animals graze it', () => {
    const s = farm();
    expect(buyField(s, PASTURE)).toBeNull();
    const f = s.fields.f2;
    Object.assign(f, { status: 'grass', crop: 'grass', growth: GRASS.mowFrom - 0.01 });
    expect(progressOf(s, f).steps.map((x) => x.label)).toEqual(['Sow', 'Grow', 'Mow']);
    expect(fieldReadiness(s, f)).toBeNull();
    f.growth = GRASS.mowFrom;
    expect(progressOf(s, f).text).toContain('ready to mow');
    expect(fieldReadiness(s, f)?.label).toBe('Ready to mow');

    expect(buildFence(s, 'f2')).toBeNull();
    expect(buyAnimals(s, 'sheep', 12, { kind: 'field', id: 'f2' })).toBeNull();
    expect(grazersText(s, f)).toBe('12 sheep');
    expect(progressOf(s, f).text).toContain('grazed by 12 sheep');
    expect(fieldReadiness(s, f)).toBeNull();
    f.status = 'stubble';
    expect(fieldReadiness(s, f)?.label).toBe('Sow grass for the animals');
  });

  it('does not count beehives as grazers', () => {
    const s = farm();
    expect(buyAnimals(s, 'bees', 2, { kind: 'field', id: 'f1' })).toBeNull();
    expect(grazersOn(s, 'f1')).toEqual([]);
    expect(grazersText(s, s.fields.f1)).toBeNull();
  });

  it('says why booked work is waiting', () => {
    const s = farm();
    expect(startJob(s, 'f1', 'plow', true)).toBeNull();
    const job = s.jobs[s.fields.f1.jobId!];
    expect(jobWhat(job)).toBe('ploughing');
    expect(typeof waitingReason(s, job)).toBe('string');
    expect(progressOf(s, s.fields.f1).steps[0].state).toBe('now');
  });
});

describe('spray and spread choices', () => {
  it('recommends the spray for the worst trouble, and ladybirds for pests on organic farms', () => {
    const s = farm();
    const f = s.fields.f1;
    Object.assign(f, { status: 'growing', crop: 'springBarley', growth: 0.2, weeds: 0.1, pests: 0.5, disease: 0.2 });
    expect(recommendedSpray(s, f)).toBe('insecticide');
    f.disease = 0.6;
    expect(recommendedSpray(s, f)).toBe('fungicide');
    Object.assign(f, { weeds: 0.7, pests: 0.1, disease: 0.1 });
    expect(recommendedSpray(s, f)).toBe('herbicide');
    expect(sprayChoice(s, f, null)).toBe(recommendedSpray(s, f));
    expect(sprayChoice(s, f, 'fungicide')).toBe('fungicide');
    s.organic = { since: s.hour };
    Object.assign(f, { weeds: 0.1, pests: 0.5, disease: 0.1 });
    expect(recommendedSpray(s, f)).toBe('biocontrol');
  });

  it('spreads lime on sour soil, then own manure, then what the farm may use', () => {
    const s = farm();
    const f = s.fields.f1;
    f.lime = LIME.good - 0.2;
    expect(spreadChoice(s, f, null)).toBe('lime');
    f.lime = 1;
    s.manure = 0;
    expect(spreadUsable(s, f, 'manure')).toBe(false);
    expect(spreadChoice(s, f, 'manure')).toBe('fertiliser');
    s.manure = manureNeeded(s, f);
    expect(spreadChoice(s, f, null)).toBe('manure');
    s.manure = 0;
    s.organic = { since: s.hour };
    expect(spreadUsable(s, f, 'fertiliser')).toBe(false);
    expect(spreadChoice(s, f, 'fertiliser')).toBe('pellets');
  });
});

describe('rotation notes', () => {
  it('praises a break crop and warns about cereal after cereal', () => {
    const s = farm();
    const f = s.fields.f1;
    f.history = ['winterRapeseed'];
    const good = rotationNote(s, f, 'winterWheat');
    expect(good?.good).toBe(true);
    expect(good?.text).toMatch(/^\+\d+% harvest: a good break after winter rapeseed$/);
    f.history = ['winterWheat'];
    const bad = rotationNote(s, f, 'winterWheat');
    expect(bad?.good).toBe(false);
    expect(bad?.text).toContain('tires the soil');
    f.history = [];
    expect(rotationNote(s, f, 'winterWheat')).toBeNull();
  });
});

describe('labels', () => {
  it('names herds, fields and soil', () => {
    expect(herdLabel('cow', 1)).toBe('1 dairy cow');
    expect(herdLabel('cow', 12)).toBe('12 dairy cows');
    expect(herdLabel('sheep', 60)).toBe('60 sheep');
    expect(fieldName('f31')).toBe('field #31');
    expect(limeLabel(LIME.good)).toBe('Good');
    expect(limeLabel(0.6)).toBe('A little sour');
    expect(limeLabel(0.3)).toBe('Sour');
    expect(fertilityLabel(1)).toBe('Rich');
    expect(fertilityLabel(0.1)).toBe('Worn out');
  });
});

describe('bills', () => {
  it('matches the monthly charges and counts down the start loan', () => {
    const s = newGame('test', 42);
    expect(startFarm(s, HOME)).toBeNull();
    s.money = 1e7;
    expect(leaseField(s, PASTURE)).toBeNull();
    const b = bills(s);
    expect(b).toMatchObject(monthlyCharges(s.fields, s.loan, s.startLoanLeft));
    expect(b.leaseYear).toBeCloseTo(b.lease * 12);
    expect(b.leaseYear).toBeGreaterThan(0);
    expect(b.startLoanMonths).toBe(ECONOMY.startLoanYears * 12);
    s.startLoanLeft = 0;
    expect(bills(s).startLoanMonths).toBe(0);
  });
});

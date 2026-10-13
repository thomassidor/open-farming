// Advice and wording the UI shows about fields: progress steps, readiness, spray and spread
// choices, rotation notes, labels, and the Finance panel's bills.
import { describe, expect, it } from 'vitest';
import { buildFence, buyAnimals, buyField, leaseField, startFarm } from './commands';
import { fieldReadiness, fieldSigns, grazersText, pastureNotes, progressOf, recommendedSpray, rotationNote, sprayChoice, spreadChoice, spreadUsable, waitingReason } from './advice';
import { grazersOn } from './animals';
import { bills, monthlyCharges } from './economy';
import { fertilityLabel, fieldName, herdLabel, jobWhat, limeLabel } from './labels';
import { startJob } from './jobs';
import { manureNeeded } from './work';
import { ECONOMY, GRASS, LIME, SPECIES } from './data';
import { yearStartHour } from './calendar';
import { newGame } from './state';
import { HOME, PASTURE, farm, waterField } from './testkit';

describe('field progress and readiness', () => {
  it('walks the arable year step by step', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    f.status = 'stubble';
    let p = progressOf(s.world, s.farms.p1, f);
    expect(p.steps.map((x) => x.label)).toEqual(['Plough', 'Sow', 'Grow', 'Harvest']);
    expect(p.steps.map((x) => x.state)).toEqual(['now', 'todo', 'todo', 'todo']);
    expect(fieldReadiness(s.farms.p1, f)).toEqual({ rank: 3, label: 'Ready to plough or sow' });

    Object.assign(f, { status: 'growing', crop: 'springBarley', growth: 0.5 });
    p = progressOf(s.world, s.farms.p1, f);
    expect(p.steps[2]).toEqual({ label: 'Grow', state: 'now', fill: 0.5 });
    expect(p.text).toContain('50% grown');
    expect(fieldReadiness(s.farms.p1, f)).toBeNull();

    f.status = 'ripe';
    expect(progressOf(s.world, s.farms.p1, f).text).toBe('Ripe · ready to harvest');
    expect(fieldReadiness(s.farms.p1, f)).toEqual({ rank: 0, label: 'Ready to harvest' });
  });

  it('shows grass as ready to mow from GRASS.mowFrom, unless animals graze it', () => {
    const s = farm();
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    const f = s.farms.p1.fields.f2;
    Object.assign(f, { status: 'grass', crop: 'grass', growth: GRASS.mowFrom - 0.01 });
    expect(progressOf(s.world, s.farms.p1, f).steps.map((x) => x.label)).toEqual(['Sow', 'Grow', 'Mow']);
    expect(fieldReadiness(s.farms.p1, f)).toBeNull();
    f.growth = GRASS.mowFrom;
    expect(progressOf(s.world, s.farms.p1, f).text).toContain('ready to mow');
    expect(fieldReadiness(s.farms.p1, f)?.label).toBe('Ready to mow');

    expect(buildFence(s.world, s.farms.p1, 'f2')).toBeNull();

    waterField(s, 'f2');
    expect(buyAnimals(s.world, s.farms.p1, 'sheep', 12, { kind: 'field', id: 'f2' })).toBeNull();
    expect(grazersText(s.farms.p1, f)).toBe('12 sheep');
    expect(progressOf(s.world, s.farms.p1, f).text).toContain('grazed by 12 sheep');
    expect(fieldReadiness(s.farms.p1, f)).toBeNull();
    f.status = 'stubble';
    expect(fieldReadiness(s.farms.p1, f)?.label).toBe('Sow grass for the animals');
  });

  it('lists what is wrong on a pasture, and nothing when all is well', () => {
    const s = farm();
    const p = s.farms.p1;
    expect(buyField(s, p, PASTURE)).toBeNull();
    const f = p.fields.f2;
    expect(pastureNotes(s.world, p, f)).toEqual([]); // no animals, no pasture
    expect(buildFence(s.world, p, 'f2')).toBeNull();
    waterField(s, 'f2');
    Object.assign(f, { status: 'grass', crop: 'grass', growth: 0.5 });
    s.world.hour = yearStartHour(2) + 190 * 24; // July
    expect(buyAnimals(s.world, p, 'sheep', 12, { kind: 'field', id: 'f2' })).toBeNull();
    expect(pastureNotes(s.world, p, f)).toEqual([]);

    f.growth = 0;
    expect(pastureNotes(s.world, p, f).map((n) => n.text)).toEqual(['Grazed bare: the animals eat feed carted out to them', 'Out of feed: bring some out']);
    f.feed = { hay: 12 * SPECIES.sheep.feedPerDay * 2 }; // two days' worth
    expect(pastureNotes(s.world, p, f).map((n) => n.text)).toEqual(['Grazed bare: the animals eat feed carted out to them', 'Feed running low: bring more out']);
    f.feed = { hay: 12 * SPECIES.sheep.feedPerDay * 20 };
    expect(pastureNotes(s.world, p, f).map((n) => n.text)).toEqual(['Grazed bare: the animals eat feed carted out to them']);
    s.world.hour = yearStartHour(2) + 10 * 24; // January: the grass rests, that's no warning
    expect(pastureNotes(s.world, p, f).every((n) => !n.warn)).toBe(true);

    s.world.hour = yearStartHour(2) + 190 * 24;
    f.growth = 0.5;
    const troughs = p.buildings.filter((b) => b.type === 'trough');
    p.buildings = p.buildings.filter((b) => b.type !== 'well');
    for (const t of troughs) t.fill = 0.001; // under two days left for the sheep
    expect(pastureNotes(s.world, p, f).map((n) => n.text)).toEqual(['Troughs nearly empty: refill them']);
    p.buildings = p.buildings.filter((b) => b.fieldId !== 'f2');
    expect(pastureNotes(s.world, p, f).map((n) => n.text)).toEqual(['Short of water: refill the troughs']);
  });

  it('signs what a field needs on the map, most urgent first, and nothing once work is ordered', () => {
    const s = farm();
    const p = s.farms.p1;
    const f = p.fields.f1;
    const kinds = () => fieldSigns(s.world, p, f).map((x) => x.kind);
    Object.assign(f, { status: 'stubble', crop: null, nitrogen: 1 });
    expect(fieldSigns(s.world, p, f)).toEqual([{ kind: 'plough', group: 'work', text: 'Ready to plough or sow' }]);
    f.nitrogen = 0.5;
    expect(kinds()).toEqual(['fertilise', 'plough']);
    Object.assign(f, { status: 'growing', crop: 'springBarley', growth: 0.2, weeds: 0.5 });
    expect(kinds()).toEqual(['care', 'fertilise']);
    f.growth = 0.8; // too far grown to spread on
    expect(kinds()).toEqual(['care']);
    Object.assign(f, { status: 'ripe', growth: 1, weeds: 0 });
    expect(kinds()).toEqual(['harvest']);
    expect(startJob(s.world, p, 'f1', 'harvest', true)).toBeNull();
    expect(kinds()).toEqual([]);
  });

  it('signs a pasture whose animals are short of something', () => {
    const s = farm();
    const p = s.farms.p1;
    expect(buyField(s, p, PASTURE)).toBeNull();
    const f = p.fields.f2;
    expect(buildFence(s.world, p, 'f2')).toBeNull();
    waterField(s, 'f2');
    Object.assign(f, { status: 'grass', crop: 'grass', growth: 0.5, nitrogen: 0.3 });
    s.world.hour = yearStartHour(2) + 190 * 24; // July
    expect(buyAnimals(s.world, p, 'sheep', 12, { kind: 'field', id: 'f2' })).toBeNull();
    expect(fieldSigns(s.world, p, f)).toEqual([]); // low fertility is no sign on a pasture
    p.buildings = p.buildings.filter((b) => b.fieldId !== 'f2'); // the trough goes
    expect(fieldSigns(s.world, p, f)).toEqual([{ kind: 'animals', group: 'care', text: 'Short of water: refill the troughs' }]);
  });

  it('does not count beehives as grazers', () => {
    const s = farm();
    expect(buyAnimals(s.world, s.farms.p1, 'bees', 2, { kind: 'field', id: 'f1' })).toBeNull();
    expect(grazersOn(s.farms.p1, 'f1')).toEqual([]);
    expect(grazersText(s.farms.p1, s.farms.p1.fields.f1)).toBeNull();
  });

  it('says why booked work is waiting', () => {
    const s = farm();
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', true)).toBeNull();
    const job = s.farms.p1.jobs[s.farms.p1.fields.f1.jobId!];
    expect(jobWhat(job)).toBe('ploughing');
    expect(typeof waitingReason(s.world, job)).toBe('string');
    expect(progressOf(s.world, s.farms.p1, s.farms.p1.fields.f1).steps[0].state).toBe('now');
  });
});

describe('spray and spread choices', () => {
  it('recommends the spray for the worst trouble, and ladybirds for pests on organic farms', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    Object.assign(f, { status: 'growing', crop: 'springBarley', growth: 0.2, weeds: 0.1, pests: 0.5, disease: 0.2 });
    expect(recommendedSpray(s.world, s.farms.p1, f)).toBe('insecticide');
    f.disease = 0.6;
    expect(recommendedSpray(s.world, s.farms.p1, f)).toBe('fungicide');
    Object.assign(f, { weeds: 0.7, pests: 0.1, disease: 0.1 });
    expect(recommendedSpray(s.world, s.farms.p1, f)).toBe('herbicide');
    expect(sprayChoice(s.world, s.farms.p1, f, null)).toBe(recommendedSpray(s.world, s.farms.p1, f));
    expect(sprayChoice(s.world, s.farms.p1, f, 'fungicide')).toBe('fungicide');
    s.farms.p1.organic = { since: s.world.hour };
    Object.assign(f, { weeds: 0.1, pests: 0.5, disease: 0.1 });
    expect(recommendedSpray(s.world, s.farms.p1, f)).toBe('biocontrol');
  });

  it('spreads lime on sour soil, then own manure, then what the farm may use', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    f.lime = LIME.good - 0.2;
    expect(spreadChoice(s.world, s.farms.p1, f, null)).toBe('lime');
    f.lime = 1;
    s.farms.p1.manure = 0;
    expect(spreadUsable(s.world, s.farms.p1, f, 'manure')).toBe(false);
    expect(spreadChoice(s.world, s.farms.p1, f, 'manure')).toBe('fertiliser');
    s.farms.p1.manure = manureNeeded(s.farms.p1, f);
    expect(spreadChoice(s.world, s.farms.p1, f, null)).toBe('manure');
    s.farms.p1.manure = 0;
    s.farms.p1.organic = { since: s.world.hour };
    expect(spreadUsable(s.world, s.farms.p1, f, 'fertiliser')).toBe(false);
    expect(spreadChoice(s.world, s.farms.p1, f, 'fertiliser')).toBe('pellets');
  });
});

describe('rotation notes', () => {
  it('praises a break crop and warns about cereal after cereal', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    f.history = ['winterRapeseed'];
    const good = rotationNote(s.world, f, 'winterWheat');
    expect(good?.good).toBe(true);
    expect(good?.text).toMatch(/^\+\d+% harvest: a good break after winter rapeseed$/);
    f.history = ['winterWheat'];
    const bad = rotationNote(s.world, f, 'winterWheat');
    expect(bad?.good).toBe(false);
    expect(bad?.text).toContain('tires the soil');
    f.history = [];
    expect(rotationNote(s.world, f, 'winterWheat')).toBeNull();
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
    expect(startFarm(s, s.farms.p1, HOME)).toBeNull();
    s.farms.p1.money = 1e7;
    expect(leaseField(s, s.farms.p1, PASTURE)).toBeNull();
    const b = bills(s.farms.p1);
    expect(b).toMatchObject(monthlyCharges(s.farms.p1.fields, s.farms.p1.loan, s.farms.p1.startLoanLeft));
    expect(b.leaseYear).toBeCloseTo(b.lease * 12);
    expect(b.leaseYear).toBeGreaterThan(0);
    expect(b.startLoanMonths).toBe(ECONOMY.startLoanYears * 12);
    s.farms.p1.startLoanLeft = 0;
    expect(bills(s.farms.p1).startLoanMonths).toBe(0);
  });
});

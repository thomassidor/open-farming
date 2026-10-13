// The crop plan: estimates, where a crop may be planned, the commands, and the notices it sends.
import { describe, expect, it } from 'vitest';
import { apply, type Command } from './apply';
import { buyField, releaseField } from './commands';
import { startJob } from './jobs';
import { toDate } from './calendar';
import { absDay, dayOf, fieldTimeline, fromAbs, planBlocker, planCrop, planWindow, previewSpot, ripeDay, windowAround } from './planning';
import { PLAYER, type GameState } from './state';
import { HOME, PASTURE, farm, fresh, runUntil, testContext } from './testkit';

const CTX = testContext([HOME, PASTURE]);
/** Day of year for a date, as in data/crops.ts. */
const d = (month: number, day: number) => [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][month - 1] + day;
const monthOf = (abs: number) => toDate((abs - 59) * 24).month;
const plan = (s: GameState, cmd: Omit<Extract<Command, { type: 'planCrop' }>, 'type'>) => apply(s, PLAYER, { type: 'planCrop', ...cmd }, CTX);

describe('crop plan estimates', () => {
  it('ripens spring barley in high summer and winter wheat the next July', () => {
    const barley = ripeDay('springBarley', absDay(1, d(4, 1)));
    expect(monthOf(barley)).toBeGreaterThanOrEqual(7);
    expect(monthOf(barley)).toBeLessThanOrEqual(8);
    const wheat = ripeDay('winterWheat', absDay(1, d(9, 15)));
    expect(fromAbs(wheat).year).toBe(2);
    expect(monthOf(wheat)).toBeGreaterThanOrEqual(7);
    expect(monthOf(wheat)).toBeLessThanOrEqual(8);
  });

  it('sows a planned crop in its window, or a fortnight either side of a day outside it', () => {
    expect(windowAround('springBarley', absDay(2, d(4, 1)))).toEqual({ from: absDay(2, d(3, 1)), to: absDay(2, d(5, 5)) });
    expect(planWindow('springBarley', absDay(2, d(4, 1)))).toEqual({ from: absDay(2, d(3, 1)), to: absDay(2, d(5, 5)) });
    expect(planWindow('winterWheat', absDay(2, d(7, 1)))).toEqual({ from: absDay(2, d(7, 1)) - 14, to: absDay(2, d(7, 1)) + 14 });
  });
});

describe('planning a crop', () => {
  it('is locked until the farm office is learned', () => {
    const s = fresh();
    expect(plan(s, { fieldId: 'f1', crop: 'winterWheat', year: 1, day: d(9, 15) })).toMatch(/Farm office/);
  });

  it('refuses fields, days and crops that will not do', () => {
    const s = fresh();
    s.farms.p1.progress.learned = ['soilCare', 'breakCrops', 'contracts', 'farmShop', 'farmOffice'];
    const w = s.world;
    const p1 = s.farms.p1;
    expect(planBlocker(w, p1, { fieldId: 'f9', crop: 'winterWheat', year: 1, day: d(9, 15) })).toMatch(/do not farm/);
    expect(planBlocker(w, p1, { fieldId: 'f1', crop: 'potatoes', year: 1, day: d(4, 15) })).toMatch(/Root crops/);
    expect(planBlocker(w, p1, { fieldId: 'f1', crop: 'winterWheat', year: 1, day: d(7, 1) })).toBeNull(); // outside its window, but allowed
    expect(planBlocker(w, p1, { fieldId: 'f1', crop: 'springBarley', year: 1, day: d(3, 1) - 0 })).toBeNull(); // today, 1 March
    expect(planBlocker(w, p1, { fieldId: 'f1', crop: 'winterWheat', year: 0, day: d(9, 15) })).toMatch(/passed/);
    expect(planBlocker(w, p1, { fieldId: 'f1', crop: 'winterWheat', year: 4, day: d(9, 15) })).toMatch(/3 years/);
    expect(planBlocker(w, p1, { fieldId: 'f1', crop: 'winterWheat', year: 3, day: d(9, 15) })).toBeNull();
  });

  it('keeps crops on a field from overlapping, and lets them follow on', () => {
    const s = farm();
    expect(plan(s, { fieldId: 'f1', crop: 'springBarley', year: 1, day: d(4, 1) })).toBeNull();
    expect(plan(s, { fieldId: 'f1', crop: 'winterWheat', year: 1, day: d(9, 15) })).toBeNull();
    expect(plan(s, { fieldId: 'f1', crop: 'oats', year: 2, day: d(4, 1) })).toMatch(/clashes with the winter wheat/);
    expect(plan(s, { fieldId: 'f1', crop: 'winterRapeseed', year: 2, day: d(9, 1) })).toBeNull();
    const plans = s.farms.p1.plan!;
    expect(plans.map((p) => p.crop)).toEqual(['springBarley', 'winterWheat', 'winterRapeseed']);
    expect(plans[0].id).toMatch(/^p1-pl\d+$/);
    // A grass ley stays until the next crop, so it never clashes with what follows.
    expect(plan(s, { fieldId: 'f2', crop: 'grass', year: 1, day: d(4, 1) })).toMatch(/do not farm/);
  });

  it('moves and removes planned crops, and refuses commands that are not well formed', () => {
    const s = farm();
    expect(plan(s, { fieldId: 'f1', crop: 'winterWheat', year: 1, day: d(9, 15) })).toBeNull();
    const id = s.farms.p1.plan![0].id;
    expect(apply(s, PLAYER, { type: 'movePlan', planId: id, fieldId: 'f1', year: 1, day: d(10, 1) }, CTX)).toBeNull();
    expect(s.farms.p1.plan![0]).toMatchObject({ id, year: 1, day: d(10, 1) });
    expect(apply(s, PLAYER, { type: 'movePlan', planId: id, fieldId: 'f1', year: 0, day: d(12, 1) }, CTX)).toMatch(/passed/);
    expect(apply(s, PLAYER, { type: 'planCrop', fieldId: 'f1', crop: 'winterWheat', year: 1.5, day: 250 } as Command, CTX)).toMatch(/isn’t possible/);
    expect(apply(s, PLAYER, { type: 'planCrop', fieldId: 'f1', crop: 'cabbage', year: 1, day: 250 } as unknown as Command, CTX)).toMatch(/isn’t possible/);
    expect(apply(s, PLAYER, { type: 'unplanCrop', planId: 'nope' }, CTX)).toMatch(/No such plan/);
    expect(apply(s, PLAYER, { type: 'unplanCrop', planId: id }, CTX)).toBeNull();
    expect(s.farms.p1.plan).toEqual([]);
  });

  it('shows the crop in the ground, and warns when a plan starts before its harvest', () => {
    const s = farm();
    const p1 = s.farms.p1;
    expect(startJob(s.world, p1, 'f1', 'sow', true, 'springBarley')).toBeNull();
    runUntil(s, () => p1.fields.f1.status === 'growing', 10);
    expect(previewSpot(s.world, p1, { fieldId: 'f1', crop: 'catchCrop', year: 1, day: d(8, 1) }).warn).toMatch(/spring barley may still be in the ground/);
    expect(planCrop(s.world, p1, { fieldId: 'f1', crop: 'catchCrop', year: 1, day: d(8, 1) }, 'x1')).toBeNull();
    expect(planCrop(s.world, p1, { fieldId: 'f1', crop: 'winterWheat', year: 1, day: d(10, 1) }, 'x2')).toBeNull();
    const [now, catchCrop, wheat] = fieldTimeline(s.world, p1, 'f1');
    expect(now).toMatchObject({ kind: 'current', crop: 'springBarley', open: false });
    expect(catchCrop).toMatchObject({ kind: 'plan', crop: 'catchCrop', end: absDay(1, d(10, 1)) });
    expect(catchCrop.warn).toMatch(/spring barley may still be in the ground/);
    expect(wheat.warn).toBeNull();
    expect(wheat.rotation).toMatchObject({ good: false }); // a catch crop doesn't break the rotation: cereal after barley
  });

  it('marks a crop planned outside its sowing window, and previews a spot before it is placed', () => {
    const s = farm();
    const p1 = s.farms.p1;
    expect(plan(s, { fieldId: 'f1', crop: 'winterWheat', year: 1, day: d(7, 1) })).toBeNull();
    const [wheat] = fieldTimeline(s.world, p1, 'f1');
    expect(wheat.warn).toMatch(/Outside the sowing window \(1 Sep – 31 Oct\): expect about 45% less/);
    expect(previewSpot(s.world, p1, { fieldId: 'f1', crop: 'springBarley', year: 2, day: d(4, 1) })).toMatchObject({ blocker: expect.stringMatching(/clashes with the winter wheat/) });
    const ok = previewSpot(s.world, p1, { fieldId: 'f1', crop: 'springBarley', year: 3, day: d(4, 1) });
    expect(ok).toMatchObject({ blocker: null, warn: null });
    expect(ok.rotation).toMatchObject({ good: false }); // barley after wheat
    expect(previewSpot(s.world, p1, { fieldId: 'f1', crop: 'springBarley', year: 3, day: d(6, 20) }).warn).toMatch(/Outside the sowing window/);
    // Moving the wheat itself never clashes with where it was.
    expect(previewSpot(s.world, p1, { fieldId: 'f1', crop: 'winterWheat', year: 1, day: d(9, 15) }, p1.plan![0].id)).toMatchObject({ blocker: null, warn: null });
  });
});

describe('crop plan notices', () => {
  it('tells you to plough a week ahead and to sow on the day, once each, and drops the plan when sown', () => {
    const s = farm();
    const p1 = s.farms.p1;
    expect(plan(s, { fieldId: 'f1', crop: 'winterWheat', year: 1, day: d(9, 15) })).toBeNull();
    const notices = () => p1.log.filter((e) => e.kind === 'reminder' && e.fieldId === 'f1');
    runUntil(s, () => notices().length === 1, 250);
    expect(notices()[0].msg).toMatch(/Plough field #1 this week, ready to sow winter wheat on 15 Sep Y1/);
    expect(toDate(s.world.hour)).toMatchObject({ month: 9, day: 8, hour: 6 });
    runUntil(s, () => notices().length === 2, 10);
    expect(notices()[1].msg).toMatch(/Time to sow winter wheat on field #1, as planned/);
    expect(toDate(s.world.hour)).toMatchObject({ month: 9, day: 15, hour: 6 });
    s.world.hour += 24 * 3;
    runUntil(s, () => toDate(s.world.hour).hour === 7, 2);
    expect(notices()).toHaveLength(2);
    expect(startJob(s.world, p1, 'f1', 'sow', true, 'winterWheat')).toBeNull();
    expect(p1.plan).toEqual([]);
  });

  it('tells you when to sow a crop planned outside its window, and drops it when sown within a fortnight', () => {
    const s = farm();
    const p1 = s.farms.p1;
    expect(plan(s, { fieldId: 'f1', crop: 'springBarley', year: 1, day: d(6, 20) })).toBeNull();
    const notices = () => p1.log.filter((e) => e.kind === 'reminder' && e.fieldId === 'f1');
    runUntil(s, () => notices().some((e) => /Time to sow spring barley/.test(e.msg)), 140);
    expect(notices().at(-1)!.msg).toMatch(/Sow by 4 Jul Y1/);
    s.world.hour += 24 * 10;
    expect(startJob(s.world, p1, 'f1', 'sow', true, 'springBarley')).toBeNull();
    expect(p1.plan).toEqual([]);
  });

  it('says once when the time to sow a crop planned outside its window has passed', () => {
    const s = farm();
    const p1 = s.farms.p1;
    expect(plan(s, { fieldId: 'f1', crop: 'springBarley', year: 1, day: d(6, 20) })).toBeNull();
    runUntil(s, () => dayOf(s.world.hour) > absDay(1, d(7, 10)), 140);
    const missed = p1.log.filter((e) => /time to sow for the spring barley/.test(e.msg));
    expect(missed).toHaveLength(1);
    expect(p1.plan).toHaveLength(1);
  });

  it('says once when a planned sowing window has passed', () => {
    const s = farm();
    const p1 = s.farms.p1;
    expect(plan(s, { fieldId: 'f1', crop: 'springBarley', year: 1, day: d(5, 1) })).toBeNull();
    runUntil(s, () => dayOf(s.world.hour) > absDay(1, d(5, 8)), 80);
    const missed = p1.log.filter((e) => /window for the spring barley/.test(e.msg));
    expect(missed).toHaveLength(1);
    expect(missed[0].kind).toBe('warn');
    expect(p1.plan).toHaveLength(1); // left for the player to move or take out
  });

  it('forgets the plans of a field that is let go', () => {
    const s = farm();
    expect(buyField(s, s.farms.p1, PASTURE)).toBeNull();
    expect(plan(s, { fieldId: 'f2', crop: 'grass', year: 1, day: d(4, 1) })).toBeNull();
    expect(releaseField(s, s.farms.p1, 'f2')).toBeNull();
    expect(s.farms.p1.plan).toEqual([]);
  });
});

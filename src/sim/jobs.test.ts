// Field work and machines: ordering jobs, driving out, working hours, straw, drying, wear and contractors.
import { describe, expect, it } from 'vitest';
import { newGame } from './state';
import { buyField, buyMachine, placeBuilding, releaseField, repairMachine, startFarm } from './commands';
import { cancelQueuedJob, queueJob, startJob } from './jobs';
import { contractorWait, jobPhase, jobStint, jobWorking, quoteJob } from './work';
import { tickHour, tickHours } from './tick';
import { canWork, nextMoisture } from './weather';
import { repairCost, resaleValue } from './economy';
import { toDate } from './calendar';
import { DIFFICULTY, ECONOMY, MACHINES, TRAVEL, WET_SOIL, haPerHour } from './data';
import { HOME, PASTURE, debtFree, farm, runUntil } from './testkit';

describe('field work', () => {
  it('own machines need the right implement and a tractor', () => {
    const s = farm();
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', false)).toMatch(/plough/i);
    expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', false)).toMatch(/tractor/i);
    expect(buyMachine(s.world, s.farms.p1, 'tractorSmall')).toBeNull();
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', false)).toBeNull();
    expect(s.farms.p1.machines.every((m) => m.jobId)).toBe(true);
    runUntil(s, () => s.farms.p1.fields.f1.status === 'plowed', 10);
    expect(s.farms.p1.machines.every((m) => !m.jobId)).toBe(true);
  });

  it('credits work exactly in the hours the map animates it', () => {
    const s = farm();
    s.world.hour += 10; // 16:00, so the job runs through an evening and a morning
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', true)).toBeNull();
    const job = s.farms.p1.jobs[s.farms.p1.fields.f1.jobId!];
    for (let i = 0; i < 48 && s.farms.p1.jobs[job.id]; i++) {
      const before = job.progress;
      const working = jobStint(s.world, job, 1).work > 0;
      tickHours(s, 1);
      expect(job.progress > before || !s.farms.p1.jobs[job.id]).toBe(working);
    }
  });

  it('waits overnight, drives out in the morning, then works', () => {
    const s = farm();
    s.world.hour += 16; // 22:00
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', true, null, { from: [9.94, 55.255], hours: 0.6 })).toBeNull();
    const job = s.farms.p1.jobs[s.farms.p1.fields.f1.jobId!];
    runUntil(s, () => toDate(s.world.hour).hour === 5, 1);
    expect(jobPhase(s.world, job, 0.5)).toEqual({ kind: 'queued' });
    tickHours(s, 1);
    // a fine morning: early in the first hour they are on the road, later at work
    s.world.weather = { ...s.world.weather, kind: 'sun', soilMoisture: 0.3 };
    expect(jobPhase(s.world, job, 0.3)).toMatchObject({ kind: 'driving' });
    expect(jobPhase(s.world, job, 0.9)).toMatchObject({ kind: 'working' });
    tickHours(s, 1);
    expect(job.travelH).toBe(0);
    expect(job.progress).toBeCloseTo(job.rate * 0.4);
  });

  it('works every field slower than it drives the road, a large tractor faster than a small one', () => {
    for (const m of Object.values(MACHINES)) {
      if (m.tractor || !m.width) continue; // tractors, and carts that only carry
      expect(m.workKmh).toBeGreaterThan(0);
      expect(m.workKmh!).toBeLessThan(TRAVEL.kmPerHour);
    }
    expect(MACHINES.tractorLarge.pull!).toBeGreaterThan(MACHINES.tractorSmall.pull!);
    expect(haPerHour(MACHINES.plow, MACHINES.tractorSmall.pull)).toBeCloseTo((4 * 3 * 0.75) / 10);
  });

  it('hitches up before setting off, then drives the road at road speed', () => {
    const s = farm();
    s.world.hour += 2; // 08:00
    s.world.weather = { ...s.world.weather, kind: 'sun', soilMoisture: 0.3 };
    const hours = TRAVEL.setupHours + 2; // two hours on the road
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', true, null, { from: [9.94, 55.255], hours })).toBeNull();
    const job = s.farms.p1.jobs[s.farms.p1.fields.f1.jobId!];
    tickHours(s, 1); // the hour it was ordered
    expect(jobPhase(s.world, job, TRAVEL.setupHours / 2)).toEqual({ kind: 'driving', t: 0 });
    expect(jobPhase(s.world, job, TRAVEL.setupHours + 0.5)).toEqual({ kind: 'driving', t: 0.25 });
    tickHours(s, 1);
    expect(jobPhase(s.world, job, TRAVEL.setupHours + 0.5)).toEqual({ kind: 'driving', t: 0.75 });
  });

  it('will not spread manure you do not have', () => {
    const s = farm();
    expect(startJob(s.world, s.farms.p1, 'f1', 'spread', true, null, null, { source: 'manure' })).toMatch(/manure/i);
  });

  it('bales straw behind the combine, or chops it into the soil', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1 });
    expect(startJob(s.world, s.farms.p1, 'f1', 'harvest', false, null, null, { bale: true })).toMatch(/combine/i);
    expect(startJob(s.world, s.farms.p1, 'f1', 'harvest', true, null, null, { bale: true })).toBeNull();
    runUntil(s, () => f.status === 'stubble', 10);
    expect(s.farms.p1.storage.straw).toBeGreaterThan(20);

    // own machines: the baler needs a tractor of its own
    s.farms.p1.money = 1e8;
    expect(placeBuilding(s.world, s.farms.p1, 'machineShed', 'f1', 9.92, 55.255, 0)).toBeNull();
    expect(buyMachine(s.world, s.farms.p1, 'combine')).toBeNull();
    expect(buyMachine(s.world, s.farms.p1, 'baler')).toBeNull();
    Object.assign(f, { status: 'ripe', crop: 'oats', growth: 1 });
    expect(startJob(s.world, s.farms.p1, 'f1', 'harvest', false, null, null, { bale: true })).toMatch(/tractor/i);
    expect(buyMachine(s.world, s.farms.p1, 'tractorSmall')).toBeNull();
    expect(startJob(s.world, s.farms.p1, 'f1', 'harvest', false, null, null, { bale: true })).toBeNull();
    expect(s.farms.p1.machines.filter((m) => m.jobId)).toHaveLength(3);
  });

  it('grain from wet ground has to be dried', () => {
    const s = farm();
    const f = s.farms.p1.fields.f1;
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1 });
    expect(startJob(s.world, s.farms.p1, 'f1', 'harvest', true)).toBeNull();
    const job = s.farms.p1.jobs[f.jobId!];
    for (let i = 0; i < 24 * 20 && s.farms.p1.jobs[job.id]; i++) {
      s.world.weather = { ...s.world.weather, kind: 'cloud', soilMoisture: 0.7 };
      tickHour(s);
    }
    expect(f.status).toBe('stubble');
    expect(s.farms.p1.ledger[1]['Drying']).toBeLessThan(0);
  });

  it('soil moisture stays in bounds, and a wet spell stops ploughing', () => {
    let m = 0.5;
    for (let i = 0; i < 100; i++) {
      m = nextMoisture(m, i % 3 ? 'storm' : 'sun');
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(1);
    }
    expect(nextMoisture(nextMoisture(nextMoisture(0.5, 'rain'), 'rain'), 'rain')).toBeGreaterThan(WET_SOIL.work);
    expect(nextMoisture(0.5, 'rain')).toBeLessThan(WET_SOIL.work); // one wet day doesn't stop work
    expect(canWork({ kind: 'cloud', soilMoisture: 0.95 }, 'plow')).toBe(false);
    expect(canWork({ kind: 'cloud', soilMoisture: 0.87 }, 'harvest')).toBe(true);
    expect(canWork({ kind: 'rain', soilMoisture: 0.2 }, 'harvest')).toBe(false);
    expect(canWork({ kind: 'rain', soilMoisture: 0.2 }, 'plow')).toBe(true);
  });
});

describe('machinery', () => {
  it('machines wear with work, stay within bounds, and a service restores them', () => {
    const s = farm();
    s.farms.p1.money = 1e8;
    expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    expect(buyMachine(s.world, s.farms.p1, 'tractorSmall')).toBeNull();
    const [plough, tractor] = s.farms.p1.machines;
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', false)).toBeNull();
    runUntil(s, () => s.farms.p1.fields.f1.status === 'plowed', 20);
    expect(plough.condition).toBeLessThan(1);
    expect(plough.hours).toBeGreaterThan(5);
    expect(tractor.hours).toBeCloseTo(plough.hours);
    plough.condition = 0.4;
    const cost = repairCost(plough);
    const before = s.farms.p1.money;
    expect(repairMachine(s.world, s.farms.p1, plough.id)).toBeNull();
    expect(before - s.farms.p1.money).toBe(cost);
    expect(plough.condition).toBe(1);
    expect(repairMachine(s.world, s.farms.p1, plough.id)).toMatch(/perfect/i);
    plough.condition = 0;
    expect(resaleValue(plough)).toBeCloseTo(plough.boughtFor * ECONOMY.machineResale * 0.5);
  });

  it('a worn-out machine breaks down and the job waits for the mechanic', () => {
    const s = newGame('test', 4, 'hard');
    expect(startFarm(s, s.farms.p1, HOME)).toBeNull();
    debtFree(s);
    expect(placeBuilding(s.world, s.farms.p1, 'farmhouse', 'f1', 9.92, 55.255, 0)).toBeNull();
    expect(buyMachine(s.world, s.farms.p1, 'plow')).toBeNull();
    expect(buyMachine(s.world, s.farms.p1, 'tractorSmall')).toBeNull();
    for (const m of s.farms.p1.machines) m.condition = 0.05;
    expect(startJob(s.world, s.farms.p1, 'f1', 'plow', false)).toBeNull();
    const job = s.farms.p1.jobs[s.farms.p1.fields.f1.jobId!];
    runUntil(s, () => job.brokenUntil !== undefined || !s.farms.p1.jobs[job.id], 40);
    expect(job.brokenUntil).toBeDefined();
    if (s.world.hour < job.brokenUntil!) expect(jobWorking(s.world, job)).toBe(false);
    for (const m of s.farms.p1.machines) expect(m.condition).toBeGreaterThanOrEqual(0);
  });

  it('contractors are booked up in August, and in spring only on Challenging', () => {
    const cozy = farm();
    const hard = newGame('test', 1, 'hard');
    expect(contractorWait(cozy.world, 'harvest', 225)).toBe(DIFFICULTY.cozy.contractorPeakWait);
    expect(contractorWait(cozy.world, 'harvest', 150)).toBeLessThan(2);
    expect(contractorWait(cozy.world, 'plow', 100)).toBe(0);
    expect(contractorWait(hard.world, 'plow', 100)).toBe(DIFFICULTY.hard.contractorPeakWait);
    expect(contractorWait(cozy.world, 'harvest', 225)).toBe(contractorWait(cozy.world, 'harvest', 225));

    // ordered at the peak, the contractor starts later
    const s = farm();
    const f = s.farms.p1.fields.f1;
    s.world.hour += 24 * (225 - 60); // mid-August
    Object.assign(f, { status: 'ripe', crop: 'springBarley', growth: 1 });
    expect(quoteJob(s.world, s.farms.p1, f, 'harvest', true).waitHours).toBeGreaterThan(20);
    expect(startJob(s.world, s.farms.p1, 'f1', 'harvest', true)).toBeNull();
    const job = s.farms.p1.jobs[f.jobId!];
    expect(job.startAfter).toBeGreaterThan(s.world.hour + 20);
    tickHours(s, 20);
    expect(job.progress).toBe(0);
  });
});

describe('the job queue', () => {
  /** A farm with one tractor, a plough and a seed drill, and a second field. */
  function equipped() {
    const s = farm();
    const p1 = s.farms.p1;
    p1.money = 5_000_000;
    for (const m of ['tractorSmall', 'plow', 'seeder'] as const) expect(buyMachine(s.world, p1, m)).toBeNull();
    expect(buyField(s, p1, PASTURE)).toBeNull();
    p1.fields.f2.status = 'stubble';
    return s;
  }

  it('only queues work the farm has the machines for', () => {
    const s = farm();
    expect(queueJob(s.world, s.farms.p1, 'f1', 'plow')).toMatch(/plough/i);
    expect(s.farms.p1.queue ?? []).toHaveLength(0);
  });

  it('starts queued work once the tractor is free, and pays only then', () => {
    const s = equipped();
    const p1 = s.farms.p1;
    expect(startJob(s.world, p1, 'f1', 'plow', false)).toBeNull();
    expect(quoteJob(s.world, p1, p1.fields.f2, 'plow', false)).toMatchObject({ available: false, busy: true });
    const money = p1.money;
    expect(queueJob(s.world, p1, 'f2', 'plow')).toBeNull();
    expect(queueJob(s.world, p1, 'f2', 'plow')).toMatch(/already/i);
    expect(p1.money).toBe(money);
    runUntil(s, () => !!p1.fields.f2.jobId, 10);
    expect(p1.fields.f1.status).toBe('plowed');
    expect(p1.queue).toHaveLength(0);
    expect(p1.money).toBeLessThan(money);
    runUntil(s, () => p1.fields.f2.status === 'plowed', 10);
  });

  it('sows a field after the ploughing queued before it, in order', () => {
    const s = equipped();
    const p1 = s.farms.p1;
    expect(startJob(s.world, p1, 'f2', 'plow', false)).toBeNull(); // the tractor is out
    expect(queueJob(s.world, p1, 'f1', 'plow')).toBeNull();
    // Sowing on f1 can't start before f1 is ploughed, even when the tractor comes back.
    expect(queueJob(s.world, p1, 'f1', 'sow', 'oats')).toBeNull();
    runUntil(s, () => p1.fields.f1.jobId !== null && p1.jobs[p1.fields.f1.jobId].kind === 'plow', 10);
    runUntil(s, () => p1.fields.f1.status === 'growing' || (p1.fields.f1.jobId !== null && p1.jobs[p1.fields.f1.jobId].kind === 'sow'), 10);
    expect(p1.queue).toHaveLength(0);
  });

  it('calls off work that can no longer be done, and forgets fields given up', () => {
    const s = equipped();
    const p1 = s.farms.p1;
    expect(startJob(s.world, p1, 'f1', 'plow', false)).toBeNull();
    expect(queueJob(s.world, p1, 'f1', 'plow')).toBeNull(); // behind the ploughing: checked when it starts
    expect(queueJob(s.world, p1, 'f2', 'plow')).toBeNull();
    expect(releaseField(s, p1, 'f2')).toBeNull();
    expect(p1.queue!.map((q) => q.fieldId)).toEqual(['f1']);
    runUntil(s, () => !p1.queue!.length, 10);
    expect(p1.log.some((e) => /called off: Already ploughed/.test(e.msg))).toBe(true);
  });

  it('can be cancelled', () => {
    const s = equipped();
    const p1 = s.farms.p1;
    expect(startJob(s.world, p1, 'f1', 'plow', false)).toBeNull();
    expect(queueJob(s.world, p1, 'f2', 'plow')).toBeNull();
    expect(cancelQueuedJob(s.world, p1, p1.queue![0].id)).toBeNull();
    expect(p1.queue).toHaveLength(0);
    expect(cancelQueuedJob(s.world, p1, 'nope')).toMatch(/no longer/);
  });
});

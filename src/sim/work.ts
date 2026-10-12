// Field work, read-only: what a job needs, what blocks it, what it costs and where its crew is.
// The UI, the map and the neighbours use these; ordering and running jobs is in `jobs.ts`.
import {
  BALE_CONTRACTOR_PER_HA,
  CROPS,
  MACHINES,
  MANURE_PER_HA,
  OWN_COST_PER_HA,
  SPRAYS,
  SPREADS,
  SPREAD_UNTIL_GROWTH,
  GRASS,
  WEAR,
  implementFor,
  type CropId,
  type JobKind,
  type MachineType,
} from './data';
import { isWorkHour, toDate } from './calendar';
import { contractorPerHa } from './economy';
import { effectiveHa, leavesStraw } from './crops';
import { hoeBlocker, sprayBlocker } from './protection';
import { canWork } from './weather';
import { lockedReason } from './progress';
import { herdsAt } from './animals';
import { tuning, type Farm, type FieldState, type Job, type JobOpts, type Machine, type World } from './state';

export type { JobOpts } from './state';

/** What goes on the field with a job and is bought for it: seed, fertiliser, lime or spray, per hectare. */
export function inputPerHa(kind: JobKind, crop: CropId | null | undefined, opts: JobOpts): number {
  if (kind === 'sow' && crop) return CROPS[crop].seedCostPerHa;
  if (kind === 'spread') return SPREADS[opts.source ?? 'fertiliser'].perHa;
  if (kind === 'spray') return SPRAYS[opts.product ?? 'herbicide'].perHa;
  return 0;
}

/** Herds that stand in the way of field work: beehives don't, they are moved aside. */
function blockingHerd(farm: Farm, f: FieldState): boolean {
  return herdsAt(farm, 'field', f.id).some((h) => h.species !== 'bees');
}

/** Tonnes of manure needed to spread a field. */
export function manureNeeded(farm: Farm, f: FieldState): number {
  return MANURE_PER_HA * effectiveHa(farm, f);
}

/** Why a job can't be done on this field right now, or null. */
export function jobBlocker(w: World, farm: Farm, f: FieldState, kind: JobKind, crop?: CropId | null, opts: JobOpts = {}): string | null {
  if (f.jobId) return 'Work is already in progress here.';
  const hasHerd = blockingHerd(farm, f);
  const cover = f.status === 'growing' && !!f.crop && !!CROPS[f.crop].cover;
  switch (kind) {
    case 'plow':
      if ((f.status === 'growing' && !cover) || f.status === 'ripe') return 'There is a crop on this field.';
      if (f.status === 'plowed') return 'Already ploughed.';
      if (hasHerd) return 'Move the animals off this field first.';
      return null;
    case 'sow':
      if (crop && lockedReason(farm, 'crop', crop)) return lockedReason(farm, 'crop', crop);
      if (cover) return 'Plough the catch crop in first.';
      if (f.status === 'growing' || f.status === 'ripe') return 'There is a crop on this field.';
      if (f.status === 'grass') return 'Plough the grass under first.';
      // Grass can be drilled straight into stubble around grazing animals; other crops can't.
      if (hasHerd && crop !== 'grass') return 'Move the animals off first, or sow grass for them to graze.';
      return null;
    case 'harvest':
      return f.status === 'ripe' ? null : 'Nothing ripe to harvest.';
    case 'mow':
      if (f.status !== 'grass') return 'Only grass can be mown.';
      return f.growth < GRASS.mowFrom ? 'The grass is too short to mow.' : null;
    case 'spread':
      if (f.status === 'ripe') return 'Harvest the crop first.';
      if (f.status === 'growing' && f.growth >= SPREAD_UNTIL_GROWTH) return 'The crop is too far grown to spread on.';
      return null;
    case 'spray':
      return sprayBlocker(w, farm, f, opts.product ?? 'herbicide');
    case 'weed':
      return hoeBlocker(f);
  }
}

function freeMachine(farm: Farm, type: MachineType): Machine | undefined {
  return farm.machines.find((m) => m.type === type && !m.jobId);
}

/** The strongest free tractor (the first of them, if several are alike). */
function bestFreeTractor(farm: Farm): Machine | undefined {
  let best: Machine | undefined;
  for (const m of farm.machines) {
    if (m.jobId || !MACHINES[m.type].tractor) continue;
    if (!best || MACHINES[m.type].capacity > MACHINES[best.type].capacity) best = m;
  }
  return best;
}

/** Worn machines work slower: full speed down to condition 0.5, then down to 60% when worn out. */
export function conditionSpeed(condition: number): number {
  return Math.min(1, WEAR.slowest + WEAR.perCondition * condition);
}

/**
 * Hours until a contractor can start this kind of job, ordered on `dayOfYear`. Harvest contractors
 * are booked up in August; on Challenging the spring rush books up ploughing and sowing too.
 */
export function contractorWait(w: World, kind: JobKind, dayOfYear: number): number {
  const t = tuning(w);
  const bell = (centre: number, width: number) => Math.exp(-(((dayOfYear - centre) / width) ** 2));
  const peak = kind === 'harvest' || kind === 'mow' ? bell(225, 18) : t.springRush ? bell(100, 15) : 0;
  return Math.round(t.contractorPeakWait * peak);
}

export interface JobQuote {
  /** The implement (or self-propelled machine) the job needs. */
  machine: MachineType;
  cost: number;
  hours: number;
  /** Hours before a booked-up contractor can start. */
  waitHours?: number;
  available: boolean;
  reason?: string;
  /** Own machines: the farm has them all, but some are out working, so the job can be queued. */
  busy?: boolean;
  machineIds: string[];
}

/** The implement (or self-propelled machine) a job on this field needs: for a harvest, the crop decides. */
function jobMachine(f: FieldState, kind: JobKind): MachineType {
  return implementFor(kind, kind === 'harvest' ? (f.crop ?? undefined) : undefined);
}

/**
 * Why the farm can't do this job with its own machines however long it waits (it lacks the
 * implement, a tractor, or a baler and a second tractor for it), or null if it has them all.
 */
export function missingCrew(farm: Farm, f: FieldState, kind: JobKind, opts: JobOpts = {}): string | null {
  const implType = jobMachine(f, kind);
  const impl = MACHINES[implType];
  if (!farm.machines.some((m) => m.type === implType)) return `You need a ${impl.name.toLowerCase()}.`;
  const bale = kind === 'harvest' && !!opts.bale && leavesStraw(f.crop);
  if (bale && !farm.machines.some((m) => m.type === 'baler')) return 'You need a baler to bale straw.';
  const tractors = (impl.needsTractor ? 1 : 0) + (bale ? 1 : 0);
  const owned = farm.machines.filter((m) => MACHINES[m.type].tractor).length;
  if (owned < tractors) return tractors > 1 ? 'You need a second tractor for the baler.' : 'You need a tractor.';
  return null;
}

/** Price and duration for doing a job with own machines or a contractor. */
export function quoteJob(w: World, farm: Farm, f: FieldState, kind: JobKind, contractor: boolean, crop?: CropId | null, opts: JobOpts = {}): JobQuote {
  const ha = effectiveHa(farm, f);
  const implType = jobMachine(f, kind);
  const impl = MACHINES[implType];
  // Seed, fertiliser, lime or spray: bought either way. Manure is your own.
  const seed = inputPerHa(kind, crop, opts) * ha;
  const bale = kind === 'harvest' && !!opts.bale && leavesStraw(f.crop);
  if (contractor) {
    const perHa = contractorPerHa(kind, f.crop) + (bale ? BALE_CONTRACTOR_PER_HA : 0);
    const waitHours = contractorWait(w, kind, toDate(w.hour).dayOfYear);
    return { machine: implType, cost: Math.round(perHa * ha + seed), hours: ha / impl.capacity, waitHours, available: true, machineIds: [] };
  }
  const missing = missingCrew(farm, f, kind, opts);
  const m = freeMachine(farm, implType);
  if (!m) return { machine: implType, cost: 0, hours: 0, available: false, reason: missing ?? `Your ${impl.name.toLowerCase()} is busy.`, busy: !missing, machineIds: [] };
  let mult = 1;
  const ids = [m.id];
  if (impl.needsTractor) {
    const t = bestFreeTractor(farm);
    if (!t) return { machine: implType, cost: 0, hours: 0, available: false, reason: missing ?? 'All tractors are busy.', busy: !missing, machineIds: [] };
    mult = MACHINES[t.type].capacity;
    ids.push(t.id);
  }
  if (bale) {
    // The baler follows the combine, pulled by a tractor of its own.
    const b = freeMachine(farm, 'baler');
    const t = bestFreeTractor(farm);
    if (!b || !t) {
      const reason = missing ?? (!b ? 'Your baler is busy.' : 'You need a free tractor for the baler.');
      return { machine: implType, cost: 0, hours: 0, available: false, reason, busy: !missing, machineIds: [] };
    }
    ids.push(b.id, t.id);
  }
  // The crew goes as fast as its most worn machine.
  const speed = conditionSpeed(Math.min(...ids.map((id) => farm.machines.find((x) => x.id === id)!.condition)));
  return { machine: implType, cost: Math.round(OWN_COST_PER_HA * ha * (bale ? 2 : 1) + seed), hours: ha / (impl.capacity * mult * speed), available: true, machineIds: ids };
}

/** True if the job's crew may work in game hour `hour`: daytime, workable weather, and not the hour it was ordered. */
export function jobWorking(w: World, job: Job, hour = w.hour): boolean {
  if (hour === job.createdHour) return false;
  if (job.startAfter !== undefined && hour < job.startAfter) return false;
  if (job.brokenUntil !== undefined && hour < job.brokenUntil) return false;
  return jobActive(w, job.kind, hour, job.workUntil);
}

/**
 * How the first `x` (0–1) of game hour `hour` is spent: driving out, then working.
 * The sim and the map both use this, so the machines are drawn exactly where the work is.
 */
export function jobStint(w: World, job: Job, x: number, hour = w.hour): { drive: number; work: number } {
  const working = jobWorking(w, job, hour);
  // Once on the road they keep driving, even into the evening; they then wait at the field.
  const onTheRoad = job.travelH > 0 && job.travelH < job.travelTotal;
  if (!working && !onTheRoad) return { drive: 0, work: 0 };
  const drive = Math.min(job.travelH, x);
  return { drive, work: working ? x - drive : 0 };
}

export type JobPhase =
  | { kind: 'queued' }
  /** On the road; `t` is the share of the trip driven. */
  | { kind: 'driving'; t: number }
  /** On the field; `t` is the share of the work done. */
  | { kind: 'working'; t: number }
  /** Done, and on the way home for `hours`. */
  | { kind: 'returning'; hours: number };

/** Where a job is at fraction `x` of the current hour. */
export function jobPhase(w: World, job: Job, x: number): JobPhase {
  const { drive, work } = jobStint(w, job, x);
  const left = job.travelH - drive;
  if (job.progress === 0 && left === job.travelTotal && work === 0) return { kind: 'queued' };
  if (left > 0) return { kind: 'driving', t: 1 - left / job.travelTotal };
  const t = job.progress + job.rate * work;
  if (t >= 1) return { kind: 'returning', hours: (t - 1) / job.rate };
  return { kind: 'working', t };
}

/** True if field work of this kind can be done in game hour `hour` (daytime and workable weather). */
export function jobActive(w: World, kind: JobKind, hour = w.hour, workUntil?: number): boolean {
  return isWorkHour(toDate(hour).hour, workUntil) && canWork(w.weather, kind);
}

import {
  BALE_CONTRACTOR_PER_HA,
  DAMP_QUALITY_LOSS,
  DAMP_SOIL,
  DRYING_PER_T,
  CONTRACTOR_PER_HA,
  CONTRACTOR_POTATO_HARVEST_PER_HA,
  COMMODITIES,
  CROPS,
  MACHINES,
  MANURE_PER_HA,
  OWN_COST_PER_HA,
  SPRAYS,
  SPREADS,
  SPREAD_UNTIL_GROWTH,
  STRAW_CHOPPED_N,
  STRAW_PER_HA,
  implementFor,
  type CropId,
  type JobKind,
  type MachineType,
  type SprayProduct,
} from './data';
import { isWorkHour, toDate } from './calendar';
import { addMoney, gradeLabel, organicStatus, sellDirect, store } from './economy';
import { addLime, addNitrogen, clearHarvest, effectiveHa, expectedYield, harvestQuality, plowField, prepareSowing, sowField } from './crops';
import { applyHoeing, applySpray, hoeBlocker, seedWeeds, sprayBlocker } from './protection';
import { canWork } from './weather';
import { goalEvent } from './goals';
import { addHarvested, lockedReason } from './progress';
import { rand } from './rng';
import { log, nextId, tuning, type FieldState, type GameState, type Job, type Machine, type SpreadSource } from './state';

/** Extra choices for some jobs: what to spread or spray, and whether to bale the straw behind the combine. */
export interface JobOpts {
  source?: SpreadSource;
  product?: SprayProduct;
  bale?: boolean;
}

/** True if harvesting this crop leaves straw worth baling (combined cereals, not chopped maize). */
export function leavesStraw(crop: CropId | null): boolean {
  return !!crop && CROPS[crop].family === 'cereal' && CROPS[crop].harvestWith === 'combine';
}

/** What goes on the field with a job and is bought for it: seed, fertiliser, lime or spray, per hectare. */
export function inputPerHa(kind: JobKind, crop: CropId | null | undefined, opts: JobOpts): number {
  if (kind === 'sow' && crop) return CROPS[crop].seedCostPerHa;
  if (kind === 'spread') return SPREADS[opts.source ?? 'fertiliser'].perHa;
  if (kind === 'spray') return SPRAYS[opts.product ?? 'herbicide'].perHa;
  return 0;
}

/** The ledger category for what was bought for a job. */
function inputCategory(kind: JobKind, opts: JobOpts): string {
  if (kind === 'spray') return 'Crop protection';
  if (kind === 'spread') return opts.source === 'lime' ? 'Lime' : 'Fertiliser';
  return 'Seed & fuel';
}

/** Herds that stand in the way of field work: beehives don't, they are moved aside. */
function blockingHerd(s: GameState, f: FieldState): boolean {
  return s.herds.some((h) => h.location.kind === 'field' && h.location.id === f.id && h.species !== 'bees');
}

/** "malting barley", "bread wheat", or the plain grade name. */
function premiumName(crop: CropId, grade: string): string {
  if (grade !== 'Premium') return grade.toLowerCase();
  return crop === 'springBarley' ? 'malting barley' : crop === 'winterWheat' ? 'bread wheat' : 'premium';
}

/** Tonnes of manure needed to spread a field. */
export function manureNeeded(s: GameState, f: FieldState): number {
  return MANURE_PER_HA * effectiveHa(s, f);
}

export const JOB_LABEL: Record<JobKind, string> = {
  plow: 'Plough',
  sow: 'Sow',
  harvest: 'Harvest',
  mow: 'Mow',
  spread: 'Spread',
  spray: 'Spray',
  weed: 'Hoe',
};

/** Why a job can't be done on this field right now, or null. */
export function jobBlocker(s: GameState, f: FieldState, kind: JobKind, crop?: CropId | null, opts: JobOpts = {}): string | null {
  if (f.jobId) return 'Work is already in progress here.';
  const hasHerd = blockingHerd(s, f);
  const cover = f.status === 'growing' && !!f.crop && !!CROPS[f.crop].cover;
  switch (kind) {
    case 'plow':
      if ((f.status === 'growing' && !cover) || f.status === 'ripe') return 'There is a crop on this field.';
      if (f.status === 'plowed') return 'Already ploughed.';
      if (hasHerd) return 'Move the animals off this field first.';
      return null;
    case 'sow':
      if (crop && lockedReason(s, 'crop', crop)) return lockedReason(s, 'crop', crop);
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
      return f.growth < 0.35 ? 'The grass is too short to mow.' : null;
    case 'spread':
      if (f.status === 'ripe') return 'Harvest the crop first.';
      if (f.status === 'growing' && f.growth >= SPREAD_UNTIL_GROWTH) return 'The crop is too far grown to spread on.';
      return null;
    case 'spray':
      return sprayBlocker(s, f, opts.product ?? 'herbicide');
    case 'weed':
      return hoeBlocker(f);
  }
}

function freeMachine(s: GameState, type: MachineType): Machine | undefined {
  return s.machines.find((m) => m.type === type && !m.jobId);
}

function bestFreeTractor(s: GameState): Machine | undefined {
  return (
    freeMachine(s, 'tractorLarge') ?? freeMachine(s, 'tractorSmall')
  );
}

/** Worn machines work slower: full speed down to condition 0.5, then down to 60% when worn out. */
export function conditionSpeed(condition: number): number {
  return Math.min(1, 0.6 + 0.8 * condition);
}

/**
 * Hours until a contractor can start this kind of job, ordered on `dayOfYear`. Harvest contractors
 * are booked up in August; on Challenging the spring rush books up ploughing and sowing too.
 */
export function contractorWait(s: GameState, kind: JobKind, dayOfYear: number): number {
  const t = tuning(s);
  const bell = (centre: number, width: number) => Math.exp(-(((dayOfYear - centre) / width) ** 2));
  const peak = kind === 'harvest' || kind === 'mow' ? bell(225, 18) : t.springRush ? bell(100, 15) : 0;
  return Math.round(t.contractorPeakWait * peak);
}

export interface JobQuote {
  cost: number;
  hours: number;
  /** Hours before a booked-up contractor can start. */
  waitHours?: number;
  available: boolean;
  reason?: string;
  machineIds: string[];
}

/** Price and duration for doing a job with own machines or a contractor. */
export function quoteJob(s: GameState, f: FieldState, kind: JobKind, contractor: boolean, crop?: CropId | null, opts: JobOpts = {}): JobQuote {
  const ha = effectiveHa(s, f);
  const implType = implementFor(kind, kind === 'harvest' ? f.crop ?? undefined : undefined);
  const impl = MACHINES[implType];
  // Seed, fertiliser, lime or spray: bought either way. Manure is your own.
  const seed = inputPerHa(kind, crop, opts) * ha;
  const bale = kind === 'harvest' && !!opts.bale && leavesStraw(f.crop);
  if (contractor) {
    const perHa = (implType === 'potatoHarvester' ? CONTRACTOR_POTATO_HARVEST_PER_HA : CONTRACTOR_PER_HA[kind]) + (bale ? BALE_CONTRACTOR_PER_HA : 0);
    const waitHours = contractorWait(s, kind, toDate(s.hour).dayOfYear);
    return { cost: Math.round(perHa * ha + seed), hours: ha / impl.capacity, waitHours, available: true, machineIds: [] };
  }
  const m = freeMachine(s, implType);
  if (!m) {
    const owned = s.machines.some((x) => x.type === implType);
    return { cost: 0, hours: 0, available: false, reason: owned ? `Your ${impl.name.toLowerCase()} is busy.` : `You need a ${impl.name.toLowerCase()}.`, machineIds: [] };
  }
  let mult = 1;
  const ids = [m.id];
  if (impl.needsTractor) {
    const t = bestFreeTractor(s);
    if (!t) {
      const owned = s.machines.some((x) => x.type.startsWith('tractor'));
      return { cost: 0, hours: 0, available: false, reason: owned ? 'All tractors are busy.' : 'You need a tractor.', machineIds: [] };
    }
    mult = MACHINES[t.type].capacity;
    ids.push(t.id);
  }
  if (bale) {
    // The baler follows the combine, pulled by a tractor of its own.
    const b = freeMachine(s, 'baler');
    const t = bestFreeTractor(s);
    if (!b || !t) {
      const reason = !b ? (s.machines.some((x) => x.type === 'baler') ? 'Your baler is busy.' : 'You need a baler to bale straw.') : 'You need a free tractor for the baler.';
      return { cost: 0, hours: 0, available: false, reason, machineIds: [] };
    }
    ids.push(b.id, t.id);
  }
  // The crew goes as fast as its most worn machine.
  const speed = conditionSpeed(Math.min(...ids.map((id) => s.machines.find((x) => x.id === id)!.condition)));
  return { cost: Math.round(OWN_COST_PER_HA * ha * (bale ? 2 : 1) + seed), hours: ha / (impl.capacity * mult * speed), available: true, machineIds: ids };
}

/**
 * Order field work. `trip` says where the machines set off from and how long they drive
 * (worked out from the road map by `geo/dispatch`); without one they start at the field.
 */
export function startJob(
  s: GameState,
  fieldId: string,
  kind: JobKind,
  contractor: boolean,
  crop: CropId | null = null,
  trip: { from: [number, number]; hours: number } | null = null,
  opts: JobOpts = {},
): string | null {
  const f = s.fields[fieldId];
  if (!f) return 'You do not own this field.';
  if (kind === 'sow' && !crop) return 'Choose a crop.';
  const blocked = jobBlocker(s, f, kind, crop, opts);
  if (blocked) return blocked;
  const q = quoteJob(s, f, kind, contractor, crop, opts);
  if (!q.available) return q.reason ?? 'Not available.';
  if (s.money < q.cost) return 'Not enough money.';
  const source = kind === 'spread' ? opts.source ?? 'fertiliser' : undefined;
  const product = kind === 'spray' ? opts.product ?? 'herbicide' : undefined;
  if (source && !SPREADS[source].organic && organicStatus(s) !== 'none') return 'Organic farms can’t use mineral fertiliser. Spread manure or poultry pellets instead.';
  if (source === 'manure' && s.manure < manureNeeded(s, f) - 1e-6) {
    return `You need ${Math.ceil(manureNeeded(s, f))} t of manure for this field, and have ${Math.floor(s.manure)} t.`;
  }

  const implType = implementFor(kind, kind === 'harvest' ? f.crop ?? undefined : undefined);
  const id = nextId(s, 'j');
  s.jobs[id] = {
    id,
    fieldId,
    kind,
    crop: kind === 'sow' ? crop : f.crop,
    contractor,
    machineIds: q.machineIds,
    progress: 0,
    rate: 1 / Math.max(0.25, q.hours),
    sprite: MACHINES[implType].sprite,
    width: MACHINES[implType].width,
    from: trip?.from ?? null,
    travelTotal: trip?.hours ?? 0,
    travelH: trip?.hours ?? 0,
    createdHour: s.hour,
  };
  if (q.waitHours) s.jobs[id].startAfter = s.hour + 1 + q.waitHours;
  if (source) s.jobs[id].source = source;
  if (product) s.jobs[id].product = product;
  if (kind === 'harvest' && opts.bale && leavesStraw(f.crop)) s.jobs[id].bale = true;
  for (const mid of q.machineIds) {
    const m = s.machines.find((x) => x.id === mid);
    if (m) m.jobId = id;
  }
  f.jobId = id;
  if (kind === 'sow' && crop) prepareSowing(s, f, crop, toDate(s.hour).dayOfYear);
  if (source === 'manure') s.manure = Math.max(0, s.manure - manureNeeded(s, f)); // loaded up now, so it can't be promised twice
  const bought = kind === 'sow' ? 0 : inputPerHa(kind, crop, opts) * effectiveHa(s, f);
  if (bought > 0) addMoney(s, -bought, inputCategory(kind, opts));
  addMoney(s, -(q.cost - bought), contractor ? 'Contractors' : kind === 'sow' ? 'Seed & fuel' : 'Fuel');
  log(s, `${JOB_LABEL[kind]}ing ordered${contractor ? ' from a contractor' : ''}.`);
  s.flags[`job_${kind}`] = true;
  return null;
}

function completeJob(s: GameState, jobId: string) {
  const job = s.jobs[jobId];
  const f = s.fields[job.fieldId];
  for (const m of s.machines) if (m.jobId === jobId) m.jobId = null;
  delete s.jobs[jobId];
  if (!f) return;
  f.jobId = null;
  switch (job.kind) {
    case 'plow': {
      // Turning in grass or a catch crop returns its nitrogen to the soil.
      const turnedIn = plowField(f);
      log(s, `Field ploughed (${f.ha.toFixed(1)} ha)${turnedIn ? `, ${CROPS[turnedIn].name.toLowerCase()} turned in` : ''}.`);
      break;
    }
    case 'spread': {
      const p = SPREADS[job.source ?? 'fertiliser'];
      addNitrogen(f, p.n);
      addLime(f, p.lime);
      log(s, `${p.name} spread on field ${f.id.replace(/^f/, '#')}.`);
      break;
    }
    case 'spray': {
      const p = SPRAYS[job.product ?? 'herbicide'];
      if (f.crop && f.status === 'growing') applySpray(f, p.id);
      log(s, p.id === 'biocontrol' ? `Ladybirds released on field ${f.id.replace(/^f/, '#')}.` : `${p.name} sprayed on field ${f.id.replace(/^f/, '#')}.`);
      break;
    }
    case 'weed':
      if (f.crop && f.status === 'growing') applyHoeing(f);
      log(s, `Field ${f.id.replace(/^f/, '#')} hoed.`);
      break;
    case 'sow':
      seedWeeds(s, f, job.crop!);
      sowField(f, job.crop!);
      log(s, `${CROPS[job.crop!].name} sown.`, 'good');
      goalEvent(s, { kind: 'sow', crop: job.crop! });
      break;
    case 'harvest':
    case 'mow': {
      const crop = CROPS[f.crop!];
      const t = expectedYield(s, f);
      // Grain combined off wet ground has to be dried, and loses a little quality.
      const damp = job.kind === 'harvest' && crop.harvestWith === 'combine' && s.weather.soilMoisture > DAMP_SOIL;
      const q = Math.max(0.8, harvestQuality(f) - (damp ? DAMP_QUALITY_LOSS : 0));
      if (damp) {
        addMoney(s, -t * DRYING_PER_T, 'Drying');
        log(s, `The ${crop.name.toLowerCase()} came in damp and had to be dried (${Math.round(t * DRYING_PER_T).toLocaleString('da-DK')} kr).`);
      }
      if (COMMODITIES[crop.product].direct) {
        // Sugar beet goes straight from the field to the factory.
        const income = sellDirect(s, crop.product, t, q);
        log(s, `Harvested ${t.toFixed(1)} t of ${crop.name.toLowerCase()} and delivered it to the factory for ${Math.round(income).toLocaleString('da-DK')} kr.`, 'good');
      } else {
        const kept = store(s, crop.product, t, q);
        const overflow = t - kept;
        const grade = crop.perennial ? '' : ` (${premiumName(crop.id, gradeLabel(q))})`;
        log(
          s,
          `Harvested ${t.toFixed(1)} t of ${crop.name.toLowerCase()}${grade}` +
            (overflow > 0.05 ? ` — storage full, ${overflow.toFixed(1)} t sold off the field.` : '.'),
          'good',
        );
      }
      addNitrogen(f, -crop.nUse);
      if (job.kind === 'harvest') {
        goalEvent(s, { kind: 'harvest', tonnes: t });
        addHarvested(s, t);
      }
      if (job.kind === 'harvest' && leavesStraw(crop.id)) {
        if (job.bale) {
          const straw = STRAW_PER_HA * effectiveHa(s, f) * f.health;
          const keptStraw = store(s, 'straw', straw);
          log(s, `Baled ${straw.toFixed(1)} t of straw${straw - keptStraw > 0.05 ? `; ${(straw - keptStraw).toFixed(1)} t sold, as storage is full` : ''}.`);
        } else addNitrogen(f, STRAW_CHOPPED_N); // chopped straw goes back into the soil
      }
      if (job.kind === 'mow') {
        f.growth = 0.08;
        f.sowFactor = 1; // a poor sowing only thins the first cut
      } else {
        clearHarvest(f, crop.id);
      }
      s.flags.harvested = true;
      break;
    }
  }
}

/** Advance jobs by the hour that just ended. */
export function hourlyJobs(s: GameState) {
  // `tickHour` has already moved the clock on, so this is the hour the map just animated.
  const hour = s.hour - 1;
  for (const job of Object.values(s.jobs)) {
    const { drive, work } = jobStint(s, job, 1, hour);
    job.travelH -= drive;
    job.progress = Math.min(1, job.progress + job.rate * work);
    if (work > 0) wear(s, job, work, hour);
    if (job.progress >= 1) completeJob(s, job.id);
  }
}

/** Own machines wear as they work; a worn-out one may break down and stop the job for a while. */
function wear(s: GameState, job: Job, work: number, hour: number) {
  const t = tuning(s);
  for (const id of job.machineIds) {
    const m = s.machines.find((x) => x.id === id);
    if (!m) continue;
    m.hours += work;
    m.condition = Math.max(0, m.condition - t.wearRate * work);
    if (m.condition < 0.3 && job.progress < 1 && rand(s) < t.breakdownChance * work) {
      const repair = 6 + Math.floor(rand(s) * 18);
      job.brokenUntil = hour + 1 + repair;
      addMoney(s, -Math.round(MACHINES[m.type].price * 0.02), 'Repairs');
      log(s, `Your ${MACHINES[m.type].name.toLowerCase()} broke down. A mechanic is on the way; repair it in the Machinery panel to stop it happening again.`, 'warn', job.fieldId);
      return;
    }
  }
}

/** True if the job's crew may work in game hour `hour`: daytime, workable weather, and not the hour it was ordered. */
export function jobWorking(s: GameState, job: Job, hour = s.hour): boolean {
  if (hour === job.createdHour) return false;
  if (job.startAfter !== undefined && hour < job.startAfter) return false;
  if (job.brokenUntil !== undefined && hour < job.brokenUntil) return false;
  return jobActive(s, job.kind, hour);
}

/**
 * How the first `x` (0–1) of game hour `hour` is spent: driving out, then working.
 * The sim and the map both use this, so the machines are drawn exactly where the work is.
 */
export function jobStint(s: GameState, job: Job, x: number, hour = s.hour): { drive: number; work: number } {
  const working = jobWorking(s, job, hour);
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
export function jobPhase(s: GameState, job: Job, x: number): JobPhase {
  const { drive, work } = jobStint(s, job, x);
  const left = job.travelH - drive;
  if (job.progress === 0 && left === job.travelTotal && work === 0) return { kind: 'queued' };
  if (left > 0) return { kind: 'driving', t: 1 - left / job.travelTotal };
  const t = job.progress + job.rate * work;
  if (t >= 1) return { kind: 'returning', hours: (t - 1) / job.rate };
  return { kind: 'working', t };
}

/** True if field work of this kind can be done in game hour `hour` (daytime and workable weather). */
export function jobActive(s: GameState, kind: JobKind, hour = s.hour): boolean {
  return isWorkHour(toDate(hour).hour) && canWork(s.weather, kind);
}

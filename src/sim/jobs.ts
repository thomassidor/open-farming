// Field work that changes the game: ordering a job (`startJob`) and running jobs hour by hour.
// The read-only side (quotes, blockers, where a crew is) is in `work.ts`.
import {
  DAMP_QUALITY_LOSS,
  DAMP_SOIL,
  DRYING_PER_T,
  COMMODITIES,
  CROPS,
  MACHINES,
  SPRAYS,
  SPREADS,
  WEAR,
  QUALITY,
  type CropId,
  type JobKind,
  type LedgerCategory,
} from './data';
import { toDate } from './calendar';
import { addMoney, formatMoney, gradeLabel, organicStatus, sellDirect, store } from './economy';
import { addLime, addNitrogen, effectiveHa, harvestField, leavesStraw, plowField, prepareSowing, sowField } from './crops';
import { applyHoeing, applySpray, seedWeeds } from './protection';
import { goalEvent } from './goals';
import { addHarvested } from './progress';
import { JOB_LABEL } from './labels';
import { fieldLabel } from './query';
import { rand } from './rng';
import { inputPerHa, jobBlocker, jobStint, manureNeeded, quoteJob, type JobOpts } from './work';
import { log, nextId, tuning, type GameState, type Job } from './state';

/** The ledger category for what was bought for a job. */
function inputCategory(kind: JobKind, opts: JobOpts): LedgerCategory {
  if (kind === 'spray') return 'Crop protection';
  if (kind === 'spread') return opts.source === 'lime' ? 'Lime' : 'Fertiliser';
  return 'Seed & fuel';
}

/** "malting barley", "bread wheat", or the plain grade name. */
function premiumName(crop: CropId, grade: string): string {
  if (grade !== 'Premium') return grade.toLowerCase();
  return CROPS[crop].premiumName ?? 'premium';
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

  const implType = q.machine;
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
      log(s, `${p.name} spread on field ${fieldLabel(f.id)}.`);
      break;
    }
    case 'spray': {
      const p = SPRAYS[job.product ?? 'herbicide'];
      if (f.crop && f.status === 'growing') applySpray(f, p.id);
      log(s, p.id === 'biocontrol' ? `Ladybirds released on field ${fieldLabel(f.id)}.` : `${p.name} sprayed on field ${fieldLabel(f.id)}.`);
      break;
    }
    case 'weed':
      if (f.crop && f.status === 'growing') applyHoeing(f);
      log(s, `Field ${fieldLabel(f.id)} hoed.`);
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
      const { tonnes: t, quality, straw } = harvestField(s, f, { mow: job.kind === 'mow', bale: job.bale });
      // Grain combined off wet ground has to be dried, and loses a little quality.
      const damp = job.kind === 'harvest' && crop.harvestWith === 'combine' && s.weather.soilMoisture > DAMP_SOIL;
      const q = Math.max(QUALITY.min, quality - (damp ? DAMP_QUALITY_LOSS : 0));
      if (damp) {
        addMoney(s, -t * DRYING_PER_T, 'Drying');
        log(s, `The ${crop.name.toLowerCase()} came in damp and had to be dried (${formatMoney(t * DRYING_PER_T)}).`);
      }
      if (COMMODITIES[crop.product].direct) {
        // Sugar beet goes straight from the field to the factory.
        const income = sellDirect(s, crop.product, t, q);
        log(s, `Harvested ${t.toFixed(1)} t of ${crop.name.toLowerCase()} and delivered it to the factory for ${formatMoney(income)}.`, 'good');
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
      if (job.kind === 'harvest') {
        goalEvent(s, { kind: 'harvest', tonnes: t });
        addHarvested(s, t);
      }
      if (straw > 0) {
        const keptStraw = store(s, 'straw', straw);
        log(s, `Baled ${straw.toFixed(1)} t of straw${straw - keptStraw > 0.05 ? `; ${(straw - keptStraw).toFixed(1)} t sold, as storage is full` : ''}.`);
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
    if (m.condition < WEAR.breakdownBelow && job.progress < 1 && rand(s) < t.breakdownChance * work) {
      const repair = WEAR.repairHours + Math.floor(rand(s) * WEAR.repairHoursExtra);
      job.brokenUntil = hour + 1 + repair;
      addMoney(s, -Math.round(MACHINES[m.type].price * WEAR.callOut), 'Repairs');
      log(s, `Your ${MACHINES[m.type].name.toLowerCase()} broke down. A mechanic is on the way; repair it in the Machinery panel to stop it happening again.`, 'warn', job.fieldId);
      return;
    }
  }
}

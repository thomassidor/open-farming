// Field work that changes the game: ordering a job (`startJob`) and running jobs hour by hour.
// The read-only side (quotes, blockers, where a crew is) is in `work.ts`.
import {
  DAMP_QUALITY_LOSS,
  DAMP_SOIL,
  DRYING_PER_T,
  COMMODITIES,
  CROPS,
  FARMSTEAD,
  MACHINES,
  SPRAYS,
  SPREADS,
  WEAR,
  QUALITY,
  isDelivery,
  type CropId,
  type JobKind,
  type LedgerCategory,
} from './data';
import { WORK_END, toDate } from './calendar';
import { hasWing } from './farmstead';
import { addMoney, formatMoney, gradeLabel, organicStatus, sellDirect, store } from './economy';
import { addLime, addNitrogen, effectiveHa, harvestField, leavesStraw, plowField, prepareSowing, sowField } from './crops';
import { applyHoeing, applySpray, seedWeeds } from './protection';
import { goalEvent } from './goals';
import { addHarvested } from './progress';
import { sownAsPlanned } from './planning';
import { recordHarvest } from './stats';
import { JOB_LABEL, jobWhat } from './labels';
import { lockedReason } from './progress';
import { fieldLabel } from './query';
import { farmRand } from './rng';
import { inputPerHa, jobBlocker, jobStint, manureNeeded, missingCrew, quoteJob } from './work';
import { loadFeed, loadTonnes, refillTroughs, unloadFeed } from './provisions';
import { burnFuel } from './fuel';
import { log, nextId, tuning, type Farm, type Job, type JobOpts, type QueuedJob, type Trip, type World } from './state';

/** The ledger category for what was bought for a job. */
function inputCategory(kind: JobKind, opts: JobOpts): LedgerCategory {
  if (kind === 'spray') return 'Crop protection';
  if (kind === 'spread') return opts.source === 'lime' ? 'Lime' : 'Fertiliser';
  return 'Seed';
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
  w: World,
  farm: Farm,
  fieldId: string,
  kind: JobKind,
  contractor: boolean,
  crop: CropId | null = null,
  trip: Trip | null = null,
  opts: JobOpts = {},
): string | null {
  const f = farm.fields[fieldId];
  if (!f) return 'You do not own this field.';
  if (kind === 'sow' && !crop) return 'Choose a crop.';
  const blocked = jobBlocker(w, farm, f, kind, crop, opts);
  if (blocked) return blocked;
  const q = quoteJob(w, farm, f, kind, contractor, crop, opts);
  if (!q.available) return q.reason ?? 'Not available.';
  if (farm.money < q.cost) return 'Not enough money.';
  const source = kind === 'spread' ? opts.source ?? 'fertiliser' : undefined;
  const product = kind === 'spray' ? opts.product ?? 'herbicide' : undefined;
  if (source && !SPREADS[source].organic && organicStatus(w, farm) !== 'none') return 'Organic farms can’t use mineral fertiliser. Spread manure or poultry pellets instead.';
  if (source === 'manure' && farm.manure < manureNeeded(farm, f) - 1e-6) {
    return `You need ${Math.ceil(manureNeeded(farm, f))} t of manure for this field, and have ${Math.floor(farm.manure)} t.`;
  }

  const implType = q.machine;
  const id = nextId(farm, 'j');
  farm.jobs[id] = {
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
    createdHour: w.hour,
  };
  if (q.waitHours) farm.jobs[id].startAfter = w.hour + 1 + q.waitHours;
  // A farmhand living in keeps your own machines going into the evening; baked in now, so the map agrees.
  if (!contractor && hasWing(farm, 'farmhand')) farm.jobs[id].workUntil = WORK_END + FARMSTEAD.extraHours;
  if (source) farm.jobs[id].source = source;
  if (product) farm.jobs[id].product = product;
  if (kind === 'harvest' && opts.bale && leavesStraw(f.crop)) farm.jobs[id].bale = true;
  for (const mid of q.machineIds) {
    const m = farm.machines.find((x) => x.id === mid);
    if (m) m.jobId = id;
  }
  f.jobId = id;
  if (kind === 'sow' && crop) {
    prepareSowing(w, f, crop, toDate(w.hour).dayOfYear);
    sownAsPlanned(w, farm, fieldId, crop);
  }
  if (source === 'manure') farm.manure = Math.max(0, farm.manure - manureNeeded(farm, f)); // loaded up now, so it can't be promised twice
  // Feed is loaded now, from storage or bought (paid in `loadFeed`), so it can't be promised twice.
  if (q.feed) farm.jobs[id].load = loadFeed(w, farm, q.feed);
  // Seed, fertiliser, lime or spray are bought either way; a contractor's charge covers their own diesel.
  const bought = q.feed ? q.feed.cost : inputPerHa(kind, crop, opts) * effectiveHa(farm, f);
  if (bought > 0 && !q.feed) addMoney(w, farm, -bought, inputCategory(kind, opts));
  const rest = q.cost - bought - (q.fuel?.cost ?? 0);
  if (contractor) addMoney(w, farm, -rest, 'Contractors');
  else if (Math.abs(rest) > 1e-9) addMoney(w, farm, -rest, q.feed ? 'Feed' : inputCategory(kind, opts)); // rounding
  log(w, farm, `${JOB_LABEL[kind]}ing ordered${contractor ? ' from a contractor' : ''}.`, 'info', isDelivery(kind) ? fieldId : undefined);
  // The machines are filled up from the tank, and what it lacks is bought on the spot.
  if (q.fuel) burnFuel(w, farm, q.fuel, fieldId);
  farm.flags[`job_${kind}`] = true;
  // The same work waiting in the queue has just been done another way.
  if (farm.queue) farm.queue = farm.queue.filter((q) => !(q.fieldId === fieldId && q.kind === kind));
  return null;
}

/** At most this many jobs wait in a farm's queue. */
export const MAX_QUEUE = 12;

/** Only the choices that matter for this kind of job, so the queue keeps nothing stray. */
function jobOpts(kind: JobKind, opts: JobOpts): JobOpts {
  if (kind === 'spread') return { source: opts.source ?? 'fertiliser' };
  if (kind === 'spray') return { product: opts.product ?? 'herbicide' };
  if (kind === 'harvest' && opts.bale) return { bale: true };
  return {};
}

/**
 * Queue field work for the farm's own machines: it starts by itself once they are free, and once
 * work already on the field (or queued before it there) is done, so a field can be ploughed and
 * then sown. Nothing is paid until it starts. The farm must own the machines it needs.
 */
export function queueJob(w: World, farm: Farm, fieldId: string, kind: JobKind, crop: CropId | null = null, trip: Trip | null = null, opts: JobOpts = {}): string | null {
  const f = farm.fields[fieldId];
  if (!f) return 'You do not own this field.';
  if (kind === 'sow' && !crop) return 'Choose a crop.';
  const queue = farm.queue ?? [];
  if (queue.length >= MAX_QUEUE) return `Up to ${MAX_QUEUE} jobs can wait at once.`;
  if (queue.some((q) => q.fieldId === fieldId && q.kind === kind)) return 'That work is already waiting for this field.';
  const missing = missingCrew(farm, f, kind, opts);
  if (missing) return missing;
  // Behind other work on the field, what the field will be like then decides; it is checked when the job starts.
  const behind = !!f.jobId || queue.some((q) => q.fieldId === fieldId);
  const blocked = behind ? (kind === 'sow' && crop ? lockedReason(farm, 'crop', crop) : null) : jobBlocker(w, farm, f, kind, crop, opts);
  if (blocked) return blocked;
  const job: QueuedJob = { id: nextId(farm, 'q'), fieldId, kind, crop: kind === 'sow' ? crop : null, opts: jobOpts(kind, opts), trip, hour: w.hour };
  farm.queue = [...queue, job];
  log(w, farm, `${capital(jobWhat(job))} on field ${fieldLabel(fieldId)} queued for your own machines.`, 'info', fieldId);
  return null;
}

/** Take a job out of the queue. */
export function cancelQueuedJob(w: World, farm: Farm, id: string): string | null {
  const job = farm.queue?.find((q) => q.id === id);
  if (!job) return 'That work is no longer waiting.';
  farm.queue = farm.queue!.filter((q) => q !== job);
  log(w, farm, `${capital(jobWhat(job))} on field ${fieldLabel(job.fieldId)} taken out of the queue.`, 'info', job.fieldId);
  return null;
}

/**
 * Start queued jobs whose machines and field are free, oldest first. A job behind another on the
 * same field waits its turn; one that can no longer be done (the field changed, money ran short)
 * is called off with a line in the diary.
 */
export function startQueued(w: World, farm: Farm) {
  if (!farm.queue?.length) return;
  const waiting = new Set<string>(); // fields with an older job still in the queue
  for (const q of [...farm.queue]) {
    const f = farm.fields[q.fieldId];
    if (f && (f.jobId || waiting.has(q.fieldId))) continue;
    const blocked = f ? jobBlocker(w, farm, f, q.kind, q.crop, q.opts) : 'The field is no longer yours.';
    if (!blocked && f) {
      const quote = quoteJob(w, farm, f, q.kind, false, q.crop, q.opts);
      if (!quote.available && quote.busy) {
        waiting.add(q.fieldId);
        continue;
      }
    }
    farm.queue = farm.queue.filter((x) => x !== q);
    const err = blocked ?? startJob(w, farm, q.fieldId, q.kind, false, q.crop, q.trip, q.opts);
    if (err) log(w, farm, `Queued ${jobWhat(q)} on field ${fieldLabel(q.fieldId)} called off: ${err}`, 'warn', q.fieldId);
  }
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function completeJob(w: World, farm: Farm, jobId: string) {
  const job = farm.jobs[jobId];
  const f = farm.fields[job.fieldId];
  for (const m of farm.machines) if (m.jobId === jobId) m.jobId = null;
  delete farm.jobs[jobId];
  if (!f) return;
  f.jobId = null;
  switch (job.kind) {
    case 'plow': {
      // Turning in grass or a catch crop returns its nitrogen to the soil.
      const turnedIn = plowField(f);
      log(w, farm, `Field ploughed (${f.ha.toFixed(1)} ha)${turnedIn ? `, ${CROPS[turnedIn].name.toLowerCase()} turned in` : ''}.`);
      break;
    }
    case 'spread': {
      const p = SPREADS[job.source ?? 'fertiliser'];
      addNitrogen(f, p.n);
      addLime(f, p.lime);
      log(w, farm, `${p.name} spread on field ${fieldLabel(f.id)}.`);
      break;
    }
    case 'spray': {
      const p = SPRAYS[job.product ?? 'herbicide'];
      if (f.crop && f.status === 'growing') applySpray(f, p.id);
      log(w, farm, p.id === 'biocontrol' ? `Ladybirds released on field ${fieldLabel(f.id)}.` : `${p.name} sprayed on field ${fieldLabel(f.id)}.`);
      break;
    }
    case 'weed':
      if (f.crop && f.status === 'growing') applyHoeing(f);
      log(w, farm, `Field ${fieldLabel(f.id)} hoed.`);
      break;
    case 'water':
      refillTroughs(farm, f.id);
      log(w, farm, `The troughs on field ${fieldLabel(f.id)} are full again.`, 'info', f.id);
      break;
    case 'feed':
      unloadFeed(f, job.load ?? {});
      log(w, farm, `${loadTonnes(job.load ?? {}).toFixed(1)} t of feed taken out to field ${fieldLabel(f.id)}.`, 'info', f.id);
      break;
    case 'sow':
      seedWeeds(w, farm, f, job.crop!);
      sowField(f, job.crop!);
      log(w, farm, `${CROPS[job.crop!].name} sown.`, 'good');
      goalEvent(w, farm, { kind: 'sow', crop: job.crop! });
      break;
    case 'harvest':
    case 'mow': {
      const crop = CROPS[f.crop!];
      const { tonnes: t, quality, straw } = harvestField(farm, f, { mow: job.kind === 'mow', bale: job.bale });
      // Grain combined off wet ground has to be dried, and loses a little quality.
      const damp = job.kind === 'harvest' && crop.harvestWith === 'combine' && w.weather.soilMoisture > DAMP_SOIL;
      const q = Math.max(QUALITY.min, quality - (damp ? DAMP_QUALITY_LOSS : 0));
      recordHarvest(w, farm, f.id, effectiveHa(farm, f), { crop: crop.id, tonnes: t, quality: q }, job.kind === 'mow');
      if (damp) {
        addMoney(w, farm, -t * DRYING_PER_T, 'Drying');
        log(w, farm, `The ${crop.name.toLowerCase()} came in damp and had to be dried (${formatMoney(t * DRYING_PER_T)}).`);
      }
      if (COMMODITIES[crop.product].direct) {
        // Sugar beet goes straight from the field to the factory.
        const income = sellDirect(w, farm, crop.product, t, q);
        log(w, farm, `Harvested ${t.toFixed(1)} t of ${crop.name.toLowerCase()} and delivered it to the factory for ${formatMoney(income)}.`, 'good');
      } else {
        const kept = store(w, farm, crop.product, t, q);
        const overflow = t - kept;
        const grade = crop.perennial ? '' : ` (${premiumName(crop.id, gradeLabel(q))})`;
        log(
          w,
          farm,
          `Harvested ${t.toFixed(1)} t of ${crop.name.toLowerCase()}${grade}` +
            (overflow > 0.05 ? ` — storage full, ${overflow.toFixed(1)} t sold off the field.` : '.'),
          'good',
        );
      }
      if (job.kind === 'harvest') {
        goalEvent(w, farm, { kind: 'harvest', tonnes: t });
        addHarvested(farm, t);
      }
      if (straw > 0) {
        const keptStraw = store(w, farm, 'straw', straw);
        log(w, farm, `Baled ${straw.toFixed(1)} t of straw${straw - keptStraw > 0.05 ? `; ${(straw - keptStraw).toFixed(1)} t sold, as storage is full` : ''}.`);
      }
      farm.flags.harvested = true;
      break;
    }
  }
}

/** Advance jobs by the hour that just ended. */
export function hourlyJobs(w: World, farm: Farm) {
  // `tickHour` has already moved the clock on, so this is the hour the map just animated.
  const hour = w.hour - 1;
  for (const job of Object.values(farm.jobs)) {
    const { drive, work } = jobStint(w, job, 1, hour);
    job.travelH -= drive;
    job.progress = Math.min(1, job.progress + job.rate * work);
    if (work > 0) wear(w, farm, job, work, hour);
    if (job.progress >= 1) completeJob(w, farm, job.id);
  }
}

/** Own machines wear as they work; a worn-out one may break down and stop the job for a while. */
function wear(w: World, farm: Farm, job: Job, work: number, hour: number) {
  const t = tuning(w);
  for (const id of job.machineIds) {
    const m = farm.machines.find((x) => x.id === id);
    if (!m) continue;
    m.hours += work;
    m.condition = Math.max(0, m.condition - t.wearRate * work);
    if (m.condition < WEAR.breakdownBelow && job.progress < 1 && farmRand(farm) < t.breakdownChance * work) {
      const repair = WEAR.repairHours + Math.floor(farmRand(farm) * WEAR.repairHoursExtra);
      // With a workshop at home it's mended sooner, and nobody needs calling out.
      const workshop = hasWing(farm, 'workshop');
      job.brokenUntil = hour + 1 + (workshop ? Math.ceil(repair * FARMSTEAD.workshopBreakdownShare) : repair);
      if (!workshop) addMoney(w, farm, -Math.round(MACHINES[m.type].price * WEAR.callOut), 'Repairs');
      log(w, farm, `Your ${MACHINES[m.type].name.toLowerCase()} broke down. ${workshop ? 'It is being mended in your workshop' : 'A mechanic is on the way'}; repair it in the Machinery panel to stop it happening again.`, 'warn', job.fieldId);
      return;
    }
  }
}

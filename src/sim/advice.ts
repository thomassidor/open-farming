// Advice for the player about a field: where it is in its year, what it is ready for, which
// spray or spread suits it, and what the rotation means for the next crop. Pure and read-only,
// so the field panel and the fields list agree, and the rules can be tested without the UI.
import { CROPS, FEED, GRASS, LIME, N_LOW, SPECIES, SPRAYS, SPREAD_UNTIL_GROWTH, SPREADS, WATER, isDelivery, type CropId, type SprayProduct, type SpreadSource } from './data';
import { BREAK_CROP_BONUS, rotationFactor } from './crops';
import { jobActive, jobStint, jobWorking, manureNeeded, quoteJob } from './work';
import { grazersOn, isWinterGrazing, stocking, waterShare, winterExposed } from './animals';
import { organicStatus } from './economy';
import { needsCare, sprayBlocker } from './protection';
import { weatherBlock } from './weather';
import { feedDaysLeft, waterDaysLeft } from './provisions';
import { WORK_END, formatShortDate, isWorkHour, toDate } from './calendar';
import { JOB_LABEL, herdLabel, jobWhat, stageLabel } from './labels';
import { tuning, type Farm, type FieldState, type Job, type QueuedJob, type World } from './state';

export type StepState = 'done' | 'now' | 'todo';

/** One step of a field's year ("Plough", "Sow", …) and how far it has come. */
export interface Step {
  label: string;
  state: StepState;
  /** How far the current step has come, 0–1. */
  fill: number;
}

const ARABLE_STEPS = ['Plough', 'Sow', 'Grow', 'Harvest'];
const GRASS_STEPS = ['Sow', 'Grow', 'Mow'];

/** "60 sheep", "12 dairy cows and 10 sheep": who grazes the field, or null if nobody. */
export function grazersText(farm: Farm, f: FieldState): string | null {
  const herds = grazersOn(farm, f.id);
  if (!herds.length) return null;
  const who = herds.map((h) => herdLabel(h.species, h.count)).join(' and ');
  return waterShare(farm, f.id) < 1 ? `${who}, short of water` : who;
}

/** Where the field is in its year, as steps, plus one line saying what is happening and, if the work is held up, why. */
export function progressOf(w: World, farm: Farm, f: FieldState): { steps: Step[]; text: string; wait?: string } {
  const job = f.jobId ? farm.jobs[f.jobId] : null;
  // Water and feed carted out aren't a step of the field's year: the steps stay where the field is.
  const work = job && !isDelivery(job.kind) ? job : null;
  // Ploughing grass up starts the arable year, so only mowing keeps the grass loop.
  const grass = work ? work.kind === 'mow' : f.status === 'grass';
  const labels = grass ? GRASS_STEPS : ARABLE_STEPS;
  const grazers = grazersText(farm, f);
  let at: number;
  let fill = 0;
  let text: string;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  if (work) {
    at = labels.indexOf(JOB_LABEL[work.kind]);
    fill = work.progress;
    text = '';
  } else if (grass) {
    // A grazed pasture isn't waiting for the mower: the animals keep it short.
    const ready = f.growth >= GRASS.mowFrom && !grazers;
    at = ready ? 2 : 1;
    // Grazed grass never "fills up" towards mowing; show how long it actually is.
    fill = ready ? 0 : grazers ? f.growth : Math.min(1, f.growth / GRASS.mowFrom);
    text = grazers ? `${stageLabel(f)} · grazed by ${grazers}` : ready ? `${stageLabel(f)} · ready to mow` : `${stageLabel(f)} · growing back`;
  } else {
    switch (f.status) {
      case 'stubble':
        at = grazers ? 1 : 0; // with animals on it, sowing grass is the next step, not ploughing
        text = grazers ? 'Stubble · no grass for the animals: sow grass' : 'Stubble · ready to plough or sow';
        break;
      case 'plowed':
        at = 1;
        text = grazers ? 'Ploughed · ready to sow grass for the animals' : 'Ploughed · ready to sow';
        break;
      case 'growing':
        at = 2;
        fill = f.growth;
        text = `${stageLabel(f)} · ${pct(f.growth)} grown`;
        break;
      default:
        at = 3;
        text = 'Ripe · ready to harvest';
    }
  }
  if (job) {
    const what = jobWhat(job);
    const who = job.contractor ? 'The contractor' : 'Your machines';
    if (job.travelH > 0 && jobWorking(w, job)) text = `🚜 ${who} ${job.contractor ? 'is' : 'are'} on the way`;
    else if (job.progress === 0 && job.travelH === job.travelTotal) text = `⏳ Waiting to start ${what}`;
    else text = `🚜 ${job.contractor ? 'A contractor is' : 'You are'} ${what} · ${pct(job.progress)}`;
  }
  const steps = labels.map((label, i) => ({ label, state: (i < at ? 'done' : i === at ? 'now' : 'todo') as StepState, fill: i === at ? fill : 0 }));
  // Nothing moves this hour: say why.
  const stint = job ? jobStint(w, job, 1) : null;
  return { steps, text, wait: job && stint && stint.drive + stint.work === 0 ? waitingReason(w, job) : undefined };
}

/** Why a job's machines aren't moving right now. */
export function waitingReason(w: World, job: Job): string {
  const kind = job.kind;
  if (job.createdHour === w.hour && jobActive(w, kind, w.hour, job.workUntil)) return `Setting off at ${toDate(w.hour + 1).hour}:00.`;
  const at = (h: number) => (toDate(h).dayOfYear === toDate(w.hour).dayOfYear ? `${toDate(h).hour}:00` : `${formatShortDate(h)}, ${toDate(h).hour}:00`);
  if (job.startAfter !== undefined && w.hour < job.startAfter) return `⏳ The contractor is busy elsewhere at this time of year: can start about ${at(job.startAfter)}.`;
  if (job.brokenUntil !== undefined && w.hour < job.brokenUntil) return `🔧 Broken down: back at work about ${at(job.brokenUntil)}.`;
  if (!isWorkHour(toDate(w.hour).hour, job.workUntil)) return `⏸ Waiting for morning: field work runs 6:00–${job.workUntil ?? WORK_END}:00.`;
  const block = weatherBlock(w.weather, kind);
  if (block === 'rain') return `⏸ Waiting for dry weather: too wet to ${kind === 'mow' ? 'mow' : kind === 'spray' ? 'spray' : 'harvest'}.`;
  if (block === 'wet') return '⏸ The ground is waterlogged. Waiting for it to dry out.';
  return `⏸ Waiting for the ${block === 'snow' ? 'snow' : 'storm'} to pass.`;
}

/** What a field is ready for, for the fields list. Lower ranks come first; below 3 counts as waiting for work. */
export interface Readiness {
  rank: number;
  label: string;
}

/** What a field without work under way is ready for, or null if it needs nothing now. */
export function fieldReadiness(farm: Farm, f: FieldState): Readiness | null {
  if (f.jobId) return null;
  // With animals on it, a field is a pasture: only bare ground needs you (to sow grass for them).
  if (grazersOn(farm, f.id).length) return f.status === 'stubble' || f.status === 'plowed' ? { rank: 1, label: 'Sow grass for the animals' } : null;
  if (f.status === 'ripe') return { rank: 0, label: 'Ready to harvest' };
  if (f.status === 'plowed') return { rank: 1, label: 'Ready to sow' };
  if (f.status === 'grass' && f.growth >= GRASS.mowFrom) return { rank: 2, label: 'Ready to mow' };
  if (f.status === 'stubble') return { rank: 3, label: 'Ready to plough or sow' };
  return null;
}

/** A sign the map can show on a field: work it is ready for, or care it needs. */
export type FieldSignKind = 'harvest' | 'animals' | 'care' | 'sow' | 'mow' | 'fertilise' | 'plough';

export interface FieldSign {
  kind: FieldSignKind;
  /** `work` for field work the field is ready for, `care` for crop care, fertility and the animals' needs. */
  group: 'work' | 'care';
  /** What it means, as the field list words it. */
  text: string;
}

/** Most urgent first: a ripe crop spoils, animals suffer, pests spread; ploughing can wait. */
const SIGN_ORDER: FieldSignKind[] = ['harvest', 'animals', 'care', 'sow', 'mow', 'fertilise', 'plough'];

/**
 * What a field needs, most urgent first, for signs on the map: the same readiness, crop care and
 * pasture notes as the field list, and low fertility while spreading still helps. Nothing while
 * work is ordered on the field, since the waiting badge or the machines show that.
 */
export function fieldSigns(w: World, farm: Farm, f: FieldState): FieldSign[] {
  if (f.jobId || farm.queue?.some((q) => q.fieldId === f.id)) return [];
  const signs: FieldSign[] = [];
  const ready = fieldReadiness(farm, f);
  if (ready) {
    const kind: FieldSignKind = f.status === 'ripe' ? 'harvest' : f.status === 'grass' ? 'mow' : f.status === 'stubble' ? 'plough' : 'sow';
    signs.push({ kind, group: 'work', text: ready.label });
  }
  const pasture = grazersOn(farm, f.id).length > 0;
  const trouble = pasture ? pastureNotes(w, farm, f).find((n) => n.warn) : undefined;
  if (trouble) signs.push({ kind: 'animals', group: 'care', text: trouble.text });
  if (needsCare(f)) signs.push({ kind: 'care', group: 'care', text: 'Weeds, pests or disease are getting a hold' });
  const spreadable = f.status === 'stubble' || f.status === 'plowed' || (f.status === 'growing' && !!f.crop && CROPS[f.crop].family !== 'cover' && f.growth < SPREAD_UNTIL_GROWTH);
  if (!pasture && spreadable && f.nitrogen < N_LOW) signs.push({ kind: 'fertilise', group: 'care', text: 'Low fertility: spread fertiliser or manure' });
  return signs.sort((a, b) => SIGN_ORDER.indexOf(a.kind) - SIGN_ORDER.indexOf(b.kind));
}

/** Something to know about a pasture; `warn` when the animals are worse off for it. */
export interface PastureNote {
  text: string;
  warn: boolean;
}

/** What to know about a grazed field, worst first: no grass, no water, overgrazing, a winter without shelter. Empty when all is well. */
export function pastureNotes(w: World, farm: Farm, f: FieldState): PastureNote[] {
  const herds = grazersOn(farm, f.id);
  if (!herds.length) return [];
  const month = toDate(w.hour).month;
  // In winter the grass rests and every herd is fed from the store, so short grass is no news then.
  const winter = isWinterGrazing(month);
  const notes: PastureNote[] = [];
  const grazers = herds.some((h) => SPECIES[h.species].grazes);
  if (grazers && f.status !== 'grass') notes.push({ text: 'No grass: the animals eat feed carted out to them', warn: true });
  else if (grazers && f.growth <= GRASS.grazeAbove) notes.push({ text: winter ? 'Grass resting for the winter: fed on hay carted out' : 'Grazed bare: the animals eat feed carted out to them', warn: !winter });
  const feedDays = feedDaysLeft(farm, f);
  if (feedDays < 1e-6) notes.push({ text: 'Out of feed: bring some out', warn: true });
  else if (feedDays <= FEED.warnDays) notes.push({ text: 'Feed running low: bring more out', warn: true });
  if (waterShare(farm, f.id) < 1) notes.push({ text: 'Short of water: refill the troughs', warn: true });
  else if (waterDaysLeft(farm, f) <= WATER.warnDays) notes.push({ text: 'Troughs nearly empty: refill them', warn: true });
  // Bare grass already says it: "overgrazed" is for grass that is still there but going fast.
  if (f.status === 'grass' && f.growth > GRASS.grazeAbove && !winter && stocking(farm, f.id) > 1) notes.push({ text: 'Overgrazed: expect to feed hay', warn: true });
  if (herds.some((h) => winterExposed(farm, h, month))) notes.push({ text: 'Out in the cold: a cowshed or barn here would shelter them', warn: true });
  return notes;
}

/** The spray for a crop's worst trouble: disease, then pests (ladybirds on an organic farm), then weeds. */
export function recommendedSpray(w: World, farm: Farm, f: FieldState): SprayProduct {
  const pestCure: SprayProduct = organicStatus(w, farm) !== 'none' ? 'biocontrol' : 'insecticide';
  return f.disease >= f.pests && f.disease >= f.weeds ? 'fungicide' : f.pests >= f.weeds ? pestCure : 'herbicide';
}

/** The spray to offer: the player's pick if it may be used, else the recommended one, else any that may. */
export function sprayChoice(w: World, farm: Farm, f: FieldState, picked: SprayProduct | null): SprayProduct {
  const usable = (p: SprayProduct) => !sprayBlocker(w, farm, f, p);
  const want = recommendedSpray(w, farm, f);
  if (picked && usable(picked)) return picked;
  if (usable(want)) return want;
  return (Object.keys(SPRAYS) as SprayProduct[]).find(usable) ?? want;
}

/** Whether a source may be spread here: manure only when the stores hold enough, mineral fertiliser not on an organic farm. */
export function spreadUsable(w: World, farm: Farm, f: FieldState, source: SpreadSource): boolean {
  if (source === 'manure') return farm.manure >= manureNeeded(farm, f);
  return SPREADS[source].organic || organicStatus(w, farm) === 'none';
}

/** The spread to offer: the player's pick if it may be used; else lime for sour soil, then your own manure, then what the farm may use. */
export function spreadChoice(w: World, farm: Farm, f: FieldState, picked: SpreadSource | null): SpreadSource {
  if (picked && spreadUsable(w, farm, f, picked)) return picked;
  if (f.lime < LIME.good - 0.1) return 'lime';
  if (spreadUsable(w, farm, f, 'manure')) return 'manure';
  return organicStatus(w, farm) !== 'none' ? 'pellets' : 'fertiliser';
}

/** "+10% harvest: a good break after rapeseed", "−8% harvest: …", or null when the rotation makes no difference. */
export function rotationNote(w: World, f: FieldState, crop: CropId): { text: string; good: boolean } | null {
  return rotationText(w, f.history, crop);
}

/** The same note for sowing `crop` after the crops in `history` (oldest first), as the crop plan uses for crops still to come. */
export function rotationText(w: World, history: CropId[], crop: CropId): { text: string; good: boolean } | null {
  const r = rotationFactor(history, crop, tuning(w).rotationPenalty);
  if (Math.abs(r - 1) < 0.005) return null;
  const pct = `${r > 1 ? '+' : '−'}${Math.round(Math.abs(r - 1) * 100)}%`;
  const prev = [...history].reverse().find((c) => !CROPS[c].cover);
  if (r >= BREAK_CROP_BONUS - 0.005) return { text: `${pct} harvest: a good break after ${CROPS[prev!].name.toLowerCase()}`, good: true };
  return { text: `${pct} harvest: ${CROPS[crop].family === 'cereal' ? 'cereal' : CROPS[crop].name.toLowerCase()} after ${CROPS[prev!].name.toLowerCase()} tires the soil`, good: false };
}

/** Why queued work hasn't started yet: other work on its field first, or busy machines. */
export function queuedReason(w: World, farm: Farm, q: QueuedJob): string {
  const f = farm.fields[q.fieldId];
  if (!f) return '';
  if (f.jobId && farm.jobs[f.jobId]) return `After the ${jobWhat(farm.jobs[f.jobId])} here.`;
  const before = farm.queue?.find((o) => o.fieldId === q.fieldId);
  if (before && before !== q) return `After the ${jobWhat(before)} queued here.`;
  const quote = quoteJob(w, farm, f, q.kind, false, q.crop, q.opts);
  return quote.available ? 'Setting off within the hour.' : `${quote.reason} Starts when it is free.`;
}

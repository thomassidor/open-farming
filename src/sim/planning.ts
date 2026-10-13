// The crop plan: crops a farm means to grow on its fields in the years ahead, unlocked by the farm
// office in the farm book. The plan is part of the farm's state, so the host can tell the player
// when each job is due (and, one day, do the work itself). Everything here is pure and draws no
// randomness: estimates use the region's mean climate, not the weather to come, so the plan pane,
// the notices and the tests always agree.
import { CROPS, RIPE, SOWING, type CropId } from './data';
import { dayHour, formatWindow, inWindow, toDate } from './calendar';
import { growthFactor } from './crops';
import { MEAN_TEMP } from './weather';
import { rotationText } from './advice';
import { hasPerk, isUnlocked, lockedReason } from './progress';
import { fieldLabel } from './query';
import { log, type Farm, type FieldState, type PlannedCrop, type World } from './state';

/** How many farm years the plan reaches, counting this one. */
export const PLAN_YEARS = 3;
/** Most plans a farm may keep, so the state stays small. */
export const MAX_PLANS = 500;
/** Days before the planned sowing that the plough notice comes. */
export const PLOUGH_AHEAD_DAYS = 7;
/** A crop planned outside its sowing window may be sown this many days either side of the planned day. */
export const OFF_WINDOW_SLACK_DAYS = 14;

/** The plan of a farm, earliest sowing first (old saves have none). */
export function farmPlan(farm: Farm): PlannedCrop[] {
  return farm.plan ?? [];
}

/** Days since 1 January of year 1, for a game year and day of year; the plan's unit of time. */
export function absDay(year: number, day: number): number {
  return (year - 1) * 365 + day - 1;
}

/** The day (as `absDay`) a game hour falls on. */
export function dayOf(hour: number): number {
  const d = toDate(hour);
  return absDay(d.year, d.dayOfYear);
}

/** Game year and day of year for an `absDay`. */
export function fromAbs(abs: number): { year: number; day: number } {
  return { year: Math.floor(abs / 365) + 1, day: (abs % 365) + 1 };
}

/** The first and last day (as `absDay`) the plan pane shows: 1 January this year to the end of the plan's last year. */
export function planSpan(w: World): { from: number; to: number } {
  const year = toDate(w.hour).year;
  return { from: absDay(year, 1), to: absDay(year + PLAN_YEARS - 1, 365) };
}

/** How fast crops grow in a month of an ordinary year: the mean temperature, no drought. */
export function expectedGrowth(month: number): number {
  return growthFactor(month, MEAN_TEMP[month - 1], 0);
}

function monthOfAbs(abs: number): number {
  return toDate(dayHour(fromAbs(abs).year, fromAbs(abs).day)).month;
}

/** The day (as `absDay`) a crop at `growth` on day `from` is expected to ripen, in an ordinary year. */
export function ripeDay(crop: CropId, from: number, growth = 0): number {
  const days = CROPS[crop].growDays;
  let g = growth;
  let d = from;
  while (g < 1 && d < from + 365 * 3) {
    g += expectedGrowth(monthOfAbs(d)) / days;
    d++;
  }
  return d;
}

/** The day (as `absDay`) a crop now at `growth` was probably sown, counting back from `today`. */
export function sownDay(crop: CropId, today: number, growth: number): number {
  const days = CROPS[crop].growDays;
  let g = growth;
  let d = today;
  while (g > 0 && d > today - 365 * 2) {
    d--;
    g -= expectedGrowth(monthOfAbs(d)) / days;
  }
  return d;
}

/** The first and last day (as `absDay`) of the sowing window a planned day falls in. */
export function windowAround(crop: CropId, abs: number): { from: number; to: number } {
  const { from, to } = CROPS[crop].sowWindow;
  const { year, day } = fromAbs(abs);
  const wraps = from > to;
  // For a window over the new year, the part after New Year belongs to last year's window.
  const startYear = wraps && day <= to ? year - 1 : year;
  return { from: absDay(startYear, from), to: absDay(wraps ? startYear + 1 : startYear, to) };
}

/**
 * The days a planned crop may be sown on, as `absDay`s: the sowing window the planned day falls in,
 * or, for a crop planned outside its window, a fortnight either side of the day.
 */
export function planWindow(crop: CropId, sow: number): { from: number; to: number } {
  if (inWindow(fromAbs(sow).day, CROPS[crop].sowWindow)) return windowAround(crop, sow);
  return { from: sow - OFF_WINDOW_SLACK_DAYS, to: sow + OFF_WINDOW_SLACK_DAYS };
}

/** Crops that stay until the next crop is sown: grass is mown and grazed, catch crops and meadows are ploughed in. */
export function staysPut(crop: CropId): boolean {
  const c = CROPS[crop];
  return !!(c.perennial || c.cover);
}

/** The days a planned crop holds the field: sowing to the end of its harvest time (just the sowing day for one that stays put). */
export function planBusy(p: { crop: CropId; year: number; day: number }): { from: number; to: number; ripe: number | null } {
  const sow = absDay(p.year, p.day);
  if (staysPut(p.crop)) return { from: sow, to: sow + 1, ripe: null };
  const ripe = ripeDay(p.crop, sow);
  return { from: sow, to: ripe + RIPE.spoilAfterDays, ripe };
}

/** Where to plan a crop: a field, a crop and a sowing day. */
export interface PlanSpot {
  fieldId: string;
  crop: CropId;
  year: number;
  day: number;
}

/** Why a crop can't be planned here, or null. `moving` is the plan being moved, which may overlap itself. */
export function planBlocker(w: World, farm: Farm, p: PlanSpot, moving?: string): string | null {
  const locked = lockedReason(farm, 'perk', 'planner');
  if (locked) return locked;
  if (!farm.fields[p.fieldId]) return 'You do not farm this field.';
  if (!CROPS[p.crop]) return 'No such crop.';
  if (!isUnlocked(farm, 'crop', p.crop)) return lockedReason(farm, 'crop', p.crop);
  if (!Number.isInteger(p.year) || !Number.isInteger(p.day) || p.day < 1 || p.day > 365) return 'No such day.';
  const sow = absDay(p.year, p.day);
  if (sow < dayOf(w.hour)) return 'That day has already passed.';
  if (sow > planSpan(w).to) return `The crop plan looks ${PLAN_YEARS} years ahead.`;
  const plans = farmPlan(farm);
  if (!moving && plans.length >= MAX_PLANS) return 'The crop plan is full.';
  const busy = planBusy(p);
  for (const o of plans) {
    if (o.id === moving || o.fieldId !== p.fieldId) continue;
    const b = planBusy(o);
    if (busy.from < b.to && b.from < busy.to) return `That clashes with the ${CROPS[o.crop].name.toLowerCase()} planned here for ${shortDay(absDay(o.year, o.day))}.`;
  }
  return null;
}

/** Put a crop in the plan. */
export function planCrop(w: World, farm: Farm, p: PlanSpot, id: string): string | null {
  const err = planBlocker(w, farm, p);
  if (err) return err;
  farm.plan = sortPlan([...farmPlan(farm), { id, fieldId: p.fieldId, crop: p.crop, year: p.year, day: p.day }]);
  return null;
}

/** Move a planned crop to another day or field. */
export function movePlan(w: World, farm: Farm, planId: string, to: Omit<PlanSpot, 'crop'>): string | null {
  const p = farmPlan(farm).find((x) => x.id === planId);
  if (!p) return 'No such plan.';
  const spot = { ...to, crop: p.crop };
  const err = planBlocker(w, farm, spot, planId);
  if (err) return err;
  farm.plan = sortPlan(farmPlan(farm).map((x) => (x.id === planId ? { id: x.id, fieldId: to.fieldId, crop: x.crop, year: to.year, day: to.day } : x)));
  return null;
}

/** Take a crop out of the plan. */
export function unplanCrop(farm: Farm, planId: string): string | null {
  if (!farmPlan(farm).some((x) => x.id === planId)) return 'No such plan.';
  farm.plan = farmPlan(farm).filter((x) => x.id !== planId);
  return null;
}

/** What placing a crop here would mean: why it can't go (`blocker`), or what isn't ideal about it. `moving` as in `planBlocker`. */
export function previewSpot(w: World, farm: Farm, p: PlanSpot, moving?: string): { blocker: string | null; warn: string | null; rotation: PlanSegment['rotation'] } {
  const blocker = planBlocker(w, farm, p, moving);
  if (blocker) return { blocker, warn: null, rotation: null };
  const id = 'preview';
  const plans = sortPlan([...farmPlan(farm).filter((x) => x.id !== moving), { id, fieldId: p.fieldId, crop: p.crop, year: p.year, day: p.day }]);
  const seg = fieldTimeline(w, farm, p.fieldId, plans).find((x) => x.planId === id);
  return { blocker: null, warn: seg?.warn ?? null, rotation: seg?.rotation ?? null };
}

/** Plans in a stable order: by sowing day, then id. */
function sortPlan(plans: PlannedCrop[]): PlannedCrop[] {
  return plans.sort((a, b) => absDay(a.year, a.day) - absDay(b.year, b.day) || (a.id < b.id ? -1 : 1));
}

/** Sowing has been ordered: the planned crop it fulfils, if any, leaves the plan (the field now shows it growing). */
export function sownAsPlanned(w: World, farm: Farm, fieldId: string, crop: CropId) {
  if (!farm.plan?.length) return;
  const today = dayOf(w.hour);
  const hit = farm.plan.find((p) => {
    if (p.fieldId !== fieldId || p.crop !== crop) return false;
    const win = planWindow(p.crop, absDay(p.year, p.day));
    return today >= win.from && today <= win.to;
  });
  if (hit) farm.plan = farm.plan.filter((p) => p !== hit);
}

/** A field let go takes its plans with it. */
export function dropFieldPlans(farm: Farm, fieldId: string) {
  if (farm.plan) farm.plan = farm.plan.filter((p) => p.fieldId !== fieldId);
}

/** "12 Sep Y2" for an `absDay`. */
export function shortDay(abs: number): string {
  const d = toDate(dayHour(fromAbs(abs).year, fromAbs(abs).day));
  return `${d.day} ${MONTHS_SHORT[d.month - 1]} Y${d.year}`;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The crop in the ground on a field as the plan sees it: probably sown on `sow`, ripe about `ripe`, and the field free after `end` (`open` for one that stays until the next crop). */
function inGround(w: World, f: FieldState): { crop: CropId; sow: number; ripe: number | null; end: number; open: boolean } | null {
  if (!f.crop || (f.status !== 'growing' && f.status !== 'ripe' && f.status !== 'grass')) return null;
  const today = dayOf(w.hour);
  const stays = staysPut(f.crop);
  const sow = f.status === 'grass' ? today - 365 : f.status === 'ripe' ? today - CROPS[f.crop].growDays : sownDay(f.crop, today, f.growth);
  const ripe = stays ? null : f.status === 'ripe' ? today : ripeDay(f.crop, today, f.growth);
  return { crop: f.crop, sow, ripe, end: ripe === null ? planSpan(w).to : Math.max(today, ripe) + RIPE.spoilAfterDays, open: ripe === null };
}

/** A crop still standing that sowing would have to wait for: a growing or ripe crop that is harvested, not ploughed in. */
function standingCrop(f: FieldState): CropId | null {
  if (!f.crop || (f.status !== 'growing' && f.status !== 'ripe')) return null;
  return staysPut(f.crop) ? null : f.crop;
}

// ---- The pane's picture of a field ----

/** One bar on a field's row of the plan: the crop in the ground now, or a planned one. Days are `absDay`s. */
export interface PlanSegment {
  kind: 'current' | 'plan';
  /** The plan's id, for planned crops. */
  planId?: string;
  crop: CropId;
  /** Sown (or, for the crop in the ground, probably sown) on this day. */
  sow: number;
  /** Expected to ripen on this day; null for grass and cover crops, which stay until the next crop. */
  ripe: number | null;
  /** The field is free again after this day: the end of the harvest time, or the next crop's sowing. */
  end: number;
  /** True when `end` is only where the next crop takes over, or the end of the plan. */
  open: boolean;
  /** For a planned crop: the sowing window it is sown in. */
  sowWindow?: { from: number; to: number };
  rotation: { text: string; good: boolean } | null;
  /** Something to watch: sown outside its window, a missed window, or a crop that may still be in the ground. */
  warn: string | null;
}

/** The crop in the ground and every planned crop on a field, in order, as the plan pane draws them. `plans` may stand in for the farm's plan, to preview a change. */
export function fieldTimeline(w: World, farm: Farm, fieldId: string, plans: readonly PlannedCrop[] = farmPlan(farm)): PlanSegment[] {
  const f = farm.fields[fieldId];
  if (!f) return [];
  const today = dayOf(w.hour);
  const horizon = planSpan(w).to;
  const segs: PlanSegment[] = [];
  const history = [...f.history];
  const now = inGround(w, f);
  if (now) {
    segs.push({ kind: 'current', ...now, rotation: null, warn: null });
    history.push(now.crop);
  }
  for (const p of plans) {
    if (p.fieldId !== fieldId) continue;
    const sow = absDay(p.year, p.day);
    const busy = planBusy(p);
    const sowWindow = planWindow(p.crop, sow);
    const c = CROPS[p.crop];
    // The crop before ends where this one is sown, if it was one that stays until then.
    const prev = segs[segs.length - 1];
    const warns: string[] = [];
    if (!inWindow(p.day, c.sowWindow)) warns.push(`Outside the sowing window (${formatWindow(c.sowWindow)}): expect about ${Math.round((1 - SOWING.outOfSeason) * 100)}% less.`);
    if (prev?.open) prev.end = sow;
    else if (prev && prev.end > sow) warns.push(`The ${CROPS[prev.crop].name.toLowerCase()} may still be in the ground then.`);
    if (today > sowWindow.to) warns.push('The sowing window has passed.');
    segs.push({ kind: 'plan', planId: p.id, crop: p.crop, sow, ripe: busy.ripe, end: busy.ripe === null ? horizon : busy.to, open: busy.ripe === null, sowWindow, rotation: rotationText(w, history, p.crop), warn: warns.join(' ') || null });
    history.push(p.crop);
  }
  return segs;
}

// ---- Notices ----

/** Each morning: tell the player when a planned crop's ploughing or sowing is due, and when a sowing window has passed. */
export function planNotices(w: World, farm: Farm) {
  if (!farm.plan?.length) return;
  if (!hasPerk(farm, 'planner')) return;
  const today = dayOf(w.hour);
  farm.plan = farm.plan.filter((p) => !!farm.fields[p.fieldId]); // the field was sold or handed back
  for (const p of farm.plan) {
    const f = farm.fields[p.fieldId];
    const sow = absDay(p.year, p.day);
    const win = planWindow(p.crop, sow);
    const told = p.told ?? [];
    const name = CROPS[p.crop].name.toLowerCase();
    const where = `field ${fieldLabel(p.fieldId)}`;
    const standing = standingCrop(f);
    const tell = (n: (typeof told)[number], msg: string, kind: 'reminder' | 'warn' = 'reminder') => {
      p.told = [...(p.told ?? []), n];
      log(w, farm, msg, kind, p.fieldId);
    };
    if (today > win.to) {
      const what = inWindow(p.day, CROPS[p.crop].sowWindow) ? 'sowing window' : 'time to sow';
      if (!told.includes('missed')) tell('missed', `The ${what} for the ${name} planned on ${where} has passed. Move it or take it out of the crop plan.`, 'warn');
      continue;
    }
    if (!told.includes('sow') && today >= sow) {
      const first = standing ? ` Harvest the ${CROPS[standing].name.toLowerCase()} first.` : '';
      tell('sow', `Time to sow ${name} on ${where}, as planned. Sow by ${shortDay(win.to)}.${first}`);
      continue;
    }
    if (!told.includes('plough') && !told.includes('sow') && today >= sow - PLOUGH_AHEAD_DAYS && today < sow && !standing && f.status !== 'plowed' && !f.jobId) {
      tell('plough', `Plough ${where} this week, ready to sow ${name} on ${shortDay(sow)}.`);
    }
  }
}


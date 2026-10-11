// Weeds, insect pests and fungal disease on growing crops, and what the farmer can do about them.
// Kept gentle: an untreated crop loses roughly 5–15% on Relaxed. Only the player's fields are
// touched, so the neighbours' random streams stay exactly as they were.
import { CROPS, HOEING, SPRAYS, type CropId, type Pressure, type SprayProduct } from './data';
import type { GameDate } from './calendar';
import { growthFactor } from './crops';
import { organicStatus } from './economy';
import { rand } from './rng';
import { log, tuning, type FieldState, type GameState } from './state';

/** Yield lost per day for each unit of pressure load, before the difficulty multiplier. */
const DAMAGE_PER_DAY = 0.002;
/** How fast weeds multiply as the crop grows: e^(2.8 × 0.5) ≈ 4× by canopy closure. */
const WEED_SPREAD = 2.8;
/** The most an untreated crop can lose. */
export const MAX_DAMAGE = 0.6;
/** Pressure above this is worth a warning, once, as it is crossed. */
const WARN_AT = 0.3;

/** How prone a crop is to one kind of pressure (1 = average). */
export function sensitivity(crop: CropId, kind: keyof Pressure): number {
  return CROPS[crop].pressure?.[kind] ?? 1;
}

/** True while a crop is in the ground that weeds, pests and disease can reach. */
export function exposed(f: FieldState): boolean {
  return f.status === 'growing' && !!f.crop && !CROPS[f.crop].cover;
}

/** How much the pressure on a field weighs on the crop: disease worst. */
export function pressureLoad(f: FieldState): number {
  return 0.6 * (f.weeds ?? 0) + 0.6 * (f.pests ?? 0) + 0.7 * (f.disease ?? 0);
}

/** Share of the farm under wildflowers; their insects keep pests down. */
export function beneficialShare(s: GameState): number {
  let all = 0;
  let wild = 0;
  for (const f of Object.values(s.fields)) {
    all += f.ha;
    if (f.crop === 'wildflowers' && f.status === 'growing') wild += f.ha;
  }
  return all ? wild / all : 0;
}

/** How much the wildflowers cut the chance of a pest outbreak: up to half, with a tenth of the farm in flower. */
export function outbreakReduction(s: GameState): number {
  return Math.min(0.5, 5 * beneficialShare(s));
}

/**
 * Weeds that come up with a new crop. Ploughing buries most seeds; drilling into stubble or
 * following the same family of crop leaves more, and organic farms start a little weedier.
 */
export function seedWeeds(s: GameState, f: FieldState, crop: CropId) {
  if (CROPS[crop].cover || CROPS[crop].perennial) return;
  const past = f.history.filter((h) => !CROPS[h].cover);
  const prev = past[past.length - 1];
  let w = 0.1 * (f.status === 'plowed' ? 1 : 1.8);
  if (prev && CROPS[prev].family === CROPS[crop].family) w += 0.1;
  if (organicStatus(s) !== 'none') w += 0.05;
  f.weeds = Math.min(1, w * sensitivity(crop, 'weeds'));
  f.pests = 0;
  f.disease = 0;
  f.damage = 0;
}

/** What the pests are called on this crop, for the diary. */
export function pestName(crop: CropId): string {
  if (crop === 'winterRapeseed') return 'pollen beetles';
  if (crop === 'sugarBeet') return 'beet flies';
  return 'aphids';
}

/** What the disease is called on this crop, for the diary. */
export function diseaseName(crop: CropId): string {
  if (crop === 'potatoes') return 'blight';
  if (crop === 'fieldBeans') return 'chocolate spot';
  if (CROPS[crop].family === 'cereal') return 'mildew';
  return 'leaf disease';
}

/** A calm word for a pressure level. */
export function pressureLabel(x: number): string {
  if (x < 0.08) return 'None';
  if (x < 0.25) return 'A few';
  if (x < 0.5) return 'Some';
  return 'Troublesome';
}

/** Once a day: weeds grow until the crop closes over them, pests break out in warm weather, disease spreads in the damp. */
export function dailyPressure(s: GameState, d: GameDate) {
  const t = tuning(s);
  const reduction = outbreakReduction(s);
  const w = s.weather;
  for (const f of Object.values(s.fields)) {
    if (!exposed(f)) continue;
    const crop = f.crop!;
    const before = { weeds: f.weeds, pests: f.pests, disease: f.disease };

    // Weeds grow with the crop until its leaves shade them out, halfway to ripeness.
    // They multiply from what is there, about fourfold by then however long the crop takes, so a
    // field sprayed or hoed early stays clean.
    const pace = growthFactor(d.month, w.temp, w.dryDays);
    const grew = pace / CROPS[crop].growDays;
    if (f.growth < 0.5) f.weeds = Math.min(1, f.weeds * (1 + WEED_SPREAD * grew));

    // Insects: an outbreak in a warm early summer, which then builds until it cools off.
    const warm = w.temp >= 12 && d.month >= 5 && d.month <= 7;
    if (f.pests === 0) {
      if (warm && rand(s) < 0.006 * sensitivity(crop, 'pests') * (1 - reduction)) f.pests = 0.2;
    } else f.pests = Math.min(1, Math.max(0, f.pests + (warm ? 0.01 : -0.01)));

    // Disease: spores spread on damp, mild days and stall in a dry spell.
    const damp = w.soilMoisture > 0.6 && w.temp >= 10 && d.month >= 5 && d.month <= 8;
    if (f.disease === 0) {
      if (damp && rand(s) < 0.03 * sensitivity(crop, 'disease')) f.disease = 0.1;
    } else if (damp) f.disease = Math.min(1, f.disease + 0.008 * sensitivity(crop, 'disease'));
    else if (w.dryDays > 3) f.disease = Math.max(0, f.disease - 0.005);

    // Weeds and pests only do harm while things grow, so winter costs little.
    f.damage = Math.min(MAX_DAMAGE, f.damage + DAMAGE_PER_DAY * t.pestDamage * pressureLoad(f) * pace);
    warn(s, f, before);
  }
}

/** Say so, once, when weeds, pests or disease become worth acting on. */
function warn(s: GameState, f: FieldState, before: Pressure) {
  const crop = f.crop!;
  const name = CROPS[crop].name.toLowerCase();
  const field = f.id.replace(/^f/, '#');
  if (before.weeds < WARN_AT && f.weeds >= WARN_AT) log(s, `Weeds are coming up in the ${name} on field ${field}. Spray or hoe them while the crop is small.`, 'warn', f.id);
  if (before.pests < WARN_AT && f.pests >= WARN_AT) log(s, `There are ${pestName(crop)} in the ${name} on field ${field}.`, 'warn', f.id);
  if (before.disease < WARN_AT && f.disease >= WARN_AT) log(s, `${capital(diseaseName(crop))} is spreading in the ${name} on field ${field}.`, 'warn', f.id);
}

function capital(x: string) {
  return x[0].toUpperCase() + x.slice(1);
}

/** Why this product can't go on this field now, or null. */
export function sprayBlocker(s: GameState, f: FieldState, product: SprayProduct): string | null {
  const p = SPRAYS[product];
  if (!exposed(f)) return f.status === 'ripe' ? 'The crop is ripe; harvest it instead.' : 'There is no crop here to treat.';
  if (!p.organic && organicStatus(s) !== 'none') return `Organic farms can’t use ${p.name.toLowerCase()}. Try ladybirds or the hoe.`;
  if (f.growth >= p.untilGrowth) return `The crop is too far grown for ${p.name.toLowerCase()}.`;
  return null;
}

/** Why the field can't be hoed now, or null. */
export function hoeBlocker(f: FieldState): string | null {
  if (!exposed(f)) return 'There is no crop here to hoe.';
  if (f.growth >= HOEING.untilGrowth) return 'The crop has closed over the rows; it is too late to hoe.';
  return null;
}

/** A spray has gone on: what it treats is (mostly) gone. */
export function applySpray(f: FieldState, product: SprayProduct) {
  const p = SPRAYS[product];
  f[p.treats] *= p.leaves;
}

/** The hoe has been through: most of the weeds are cut out. */
export function applyHoeing(f: FieldState) {
  f.weeds *= HOEING.leaves;
}

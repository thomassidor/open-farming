// Weeds, insect pests and fungal disease on growing crops, and what the farmer can do about them.
// Kept gentle: an untreated crop loses roughly 5–15% on Relaxed. Only the player's fields are
// touched, so the neighbours' random streams stay exactly as they were.
import { CROPS, HOEING, PRESSURE, SPRAYS, type CropId, type Pressure, type SprayProduct } from './data';
import { SEASON_MONTHS, inMonths, type GameDate } from './calendar';
import { growthFactor } from './crops';
import { organicStatus } from './economy';
import { fieldLabel } from './query';
import { rand } from './rng';
import { log, tuning, type FieldState, type GameState } from './state';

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
  const k = PRESSURE.load;
  return k.weeds * (f.weeds ?? 0) + k.pests * (f.pests ?? 0) + k.disease * (f.disease ?? 0);
}

/** The worst of a field's weeds, pests and disease. */
export function worstPressure(f: FieldState): number {
  return Math.max(f.weeds, f.pests, f.disease);
}

/** True if weeds, pests or disease are getting a hold on a crop and are worth treating. */
export function needsCare(f: FieldState): boolean {
  return exposed(f) && worstPressure(f) >= PRESSURE.careAt;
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
  const p = PRESSURE.weeds;
  let w = p.base * (f.status === 'plowed' ? 1 : p.unploughed);
  if (prev && CROPS[prev].family === CROPS[crop].family) w += p.sameFamily;
  if (organicStatus(s) !== 'none') w += p.organic;
  f.weeds = Math.min(1, w * sensitivity(crop, 'weeds'));
  f.pests = 0;
  f.disease = 0;
  f.damage = 0;
}

/** What the pests are called on this crop, for the diary. */
export function pestName(crop: CropId): string {
  return CROPS[crop].pestName ?? 'aphids';
}

/** What the disease is called on this crop, for the diary. */
export function diseaseName(crop: CropId): string {
  const c = CROPS[crop];
  return c.diseaseName ?? (c.family === 'cereal' ? 'mildew' : 'leaf disease');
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
    if (f.growth < PRESSURE.weeds.untilGrowth) f.weeds = Math.min(1, f.weeds * (1 + PRESSURE.weeds.spread * grew));

    // Insects: an outbreak in a warm early summer, which then builds until it cools off.
    const pests = PRESSURE.pests;
    const warm = w.temp >= pests.warmFrom && inMonths(d.month, SEASON_MONTHS.earlySummer);
    if (f.pests === 0) {
      if (warm && rand(s) < pests.chance * sensitivity(crop, 'pests') * (1 - reduction)) f.pests = pests.outbreak;
    } else f.pests = Math.min(1, Math.max(0, f.pests + (warm ? pests.change : -pests.change)));

    // Disease: spores spread on damp, mild days and stall in a dry spell.
    const disease = PRESSURE.disease;
    const damp = w.soilMoisture > disease.dampAbove && w.temp >= disease.mildFrom && inMonths(d.month, SEASON_MONTHS.summer);
    if (f.disease === 0) {
      if (damp && rand(s) < disease.chance * sensitivity(crop, 'disease')) f.disease = disease.outbreak;
    } else if (damp) f.disease = Math.min(1, f.disease + disease.spread * sensitivity(crop, 'disease'));
    else if (w.dryDays > disease.dryDays) f.disease = Math.max(0, f.disease - disease.fade);

    // Weeds and pests only do harm while things grow, so winter costs little.
    f.damage = Math.min(PRESSURE.maxDamage, f.damage + PRESSURE.damagePerDay * t.pestDamage * pressureLoad(f) * pace);
    warn(s, f, before);
  }
}

/** Say so, once, when weeds, pests or disease become worth acting on. */
function warn(s: GameState, f: FieldState, before: Pressure) {
  const crop = f.crop!;
  const name = CROPS[crop].name.toLowerCase();
  const field = fieldLabel(f.id);
  if (before.weeds < PRESSURE.careAt && f.weeds >= PRESSURE.careAt) log(s, `Weeds are coming up in the ${name} on field ${field}. Spray or hoe them while the crop is small.`, 'warn', f.id);
  if (before.pests < PRESSURE.careAt && f.pests >= PRESSURE.careAt) log(s, `There are ${pestName(crop)} in the ${name} on field ${field}.`, 'warn', f.id);
  if (before.disease < PRESSURE.careAt && f.disease >= PRESSURE.careAt) log(s, `${capital(diseaseName(crop))} is spreading in the ${name} on field ${field}.`, 'warn', f.id);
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

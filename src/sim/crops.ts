import { BUILDINGS, CATCH_CROP_N, CROPS, HONEY, LIME, N_MAX, N_MINERALISE, QUALITY, STRAW_CHOPPED_N, STRAW_PER_HA, type CropId } from './data';
import { inWindow, type GameDate } from './calendar';
import { log, tuning, type FieldState, type GameState } from './state';

/** Field area minus building footprints. */
export function effectiveHa(s: GameState, f: FieldState): number {
  const built = s.buildings
    .filter((b) => b.fieldId === f.id)
    .reduce((a, b) => a + (BUILDINGS[b.type].size[0] * BUILDINGS[b.type].size[1]) / 10_000, 0);
  return Math.max(0.05, f.ha - built);
}

/** Yield multiplier from soil quality. `weight` is how much the crop cares: hardy rye barely minds poor soil. */
export function soilFactor(soil: number, weight = 0.45) {
  return 1.15 - weight * (1 - soil);
}

/** Starting lime: better soils are usually better limed. */
export function initialLime(soil: number): number {
  return 0.55 + 0.4 * soil;
}

/** Add (or take) soil lime, keeping it within 0..1. */
export function addLime(f: FieldState, x: number) {
  f.lime = Math.min(1, Math.max(0, f.lime + x));
}

/** Yield multiplier on sour soil: nothing lost above `LIME.good`, down to `1 − limeSense` when fully sour. */
export function limeFactor(f: FieldState, crop: CropId): number {
  const sense = CROPS[crop].limeSense ?? 0.25;
  return 1 - (sense * Math.max(0, LIME.good - (f.lime ?? 1))) / LIME.good;
}

/** Hectares of the farm in flower for bees: rapeseed, beans and wildflowers, and clover grass at half weight. */
export function flowerHa(s: GameState): number {
  let ha = 0;
  for (const f of Object.values(s.fields)) {
    if (!f.crop || (f.status !== 'growing' && f.status !== 'grass')) continue;
    const c = CROPS[f.crop];
    if (c.pollinated || c.id === 'wildflowers') ha += f.ha;
    else if (c.id === 'grass') ha += f.ha * 0.5;
  }
  return ha;
}

/**
 * Bees raise the yield of crops they pollinate: up to `HONEY.pollination` with a hive for every
 * hectare of them. Only on your own fields, with your own hives.
 */
export function pollinationFactor(s: GameState, f: FieldState): number {
  if (!f.crop || !CROPS[f.crop].pollinated || s.fields[f.id] !== f) return 1;
  const hives = s.herds.reduce((a, h) => a + (h.species === 'bees' ? h.count : 0), 0);
  if (!hives) return 1;
  const ha = Object.values(s.fields).reduce((a, x) => a + (x.crop && CROPS[x.crop].pollinated ? x.ha : 0), 0);
  return 1 + HONEY.pollination * Math.min(1, hives / Math.max(1, ha));
}

/** Yield multiplier from soil nitrogen: worn-out soil still gives 70%, and there is no gain above 1. */
export function fertilityFactor(n: number): number {
  return 0.7 + 0.3 * Math.min(1, Math.max(0, n));
}

/** Add (or take) soil nitrogen, keeping it within 0..N_MAX. */
export function addNitrogen(f: FieldState, n: number) {
  f.nitrogen = Math.min(N_MAX, Math.max(0, f.nitrogen + n));
}

/** Remember what occupied the field, keeping the last three. */
export function pushHistory(f: FieldState, crop: CropId) {
  f.history = [...f.history, crop].slice(-3);
}

/** Crops that break a cereal rotation: roots, oilseeds and grass leave the soil in good heart. */
const BREAK_FAMILIES = new Set(['oilseed', 'pulse', 'ley', 'root']);
export const BREAK_CROP_BONUS = 1.1;

/**
 * Yield multiplier for sowing `crop` after the crops in `history`. Catch crops don't count:
 * they feed the soil but don't break a rotation. Each preceding crop of the same family costs
 * `penalty` (potatoes twice that, for soil-borne disease); a cereal after a break crop gains 10%.
 */
export function rotationFactor(history: CropId[], crop: CropId, penalty: number): number {
  const c = CROPS[crop];
  if (c.cover || c.perennial) return 1;
  const past = history.filter((h) => !CROPS[h].cover);
  if (!past.length) return 1;
  const prev = CROPS[past[past.length - 1]];
  let same = 0;
  for (let i = past.length - 1; i >= 0 && CROPS[past[i]].family === c.family; i--) same++;
  if (same > 0) return Math.max(0.5, 1 - penalty * same * (c.family === 'root' ? 2 : 1));
  if (c.family === 'cereal' && BREAK_FAMILIES.has(prev.family)) return BREAK_CROP_BONUS;
  return 1;
}

/**
 * Quality of a harvest (1 = standard). A healthy crop on well-fed soil makes premium grain
 * (protein needs nitrogen), and a break crop before it helps a little. Hay is just hay.
 */
export function harvestQuality(f: FieldState): number {
  if (!f.crop || CROPS[f.crop].perennial) return 1;
  // Weeds, pests and disease take the shine off a sample too.
  const q = 0.75 + 0.1 * f.health + 0.2 * Math.min(1, f.nitrogen) + (f.rotation > 1 ? 0.05 : 0) - 0.3 * (f.damage ?? 0);
  return Math.min(QUALITY.max, Math.max(QUALITY.min, q));
}

/** Expected harvest in tonnes if harvested now (or at ripeness). */
export function expectedYield(s: GameState, f: FieldState): number {
  if (!f.crop) return 0;
  const c = CROPS[f.crop];
  const ha = effectiveHa(s, f);
  // For grass, sowFactor only weighs on the first cut; mowing resets it to 1.
  const growth = c.perennial ? Math.min(1, f.growth) : 1;
  return (
    c.baseYield * ha * soilFactor(f.soil, c.soilWeight) * growth * f.health * f.sowFactor * f.rotation * fertilityFactor(f.nitrogen) *
    limeFactor(f, c.id) * pollinationFactor(s, f) * (1 - (f.damage ?? 0))
  );
}

function isWinter(month: number) {
  return month <= 2 || month >= 11;
}

/** How fast plants grow today (0..1). */
export function growthFactor(month: number, temp: number, dryDays: number): number {
  if (isWinter(month)) return temp > 4 ? 0.25 : 0.12;
  let g = temp < 5 ? 0.5 : 1;
  if (dryDays > 12 && month >= 5 && month <= 8) g *= 0.6;
  return g;
}

export function grassRegrowth(s: GameState, f: FieldState, d: GameDate): number {
  if (d.month < 4 || d.month > 10) return 0;
  return (growthFactor(d.month, s.weather.temp, s.weather.dryDays) / CROPS.grass.growDays) * (0.8 + 0.4 * f.soil);
}

/** Once per day at midnight. Grazing is handled in animals.ts. */
export function dailyCrops(s: GameState, d: GameDate) {
  const drought = isDrought(s, d);
  weatherDamage(s);
  for (const f of Object.values(s.fields)) {
    const event = growFieldDay(s, f, d, drought);
    if (event === 'ripe') log(s, `${CROPS[f.crop!].name} is ripe and ready to harvest.`, 'good');
    if (event === 'spoiling') log(s, `A ripe ${CROPS[f.crop!].name.toLowerCase()} field is starting to spoil.`, 'warn');
  }
}

/** Summer drought: a long dry spell in the growing season. */
export function isDrought(s: GameState, d: GameDate): boolean {
  return s.weather.dryDays > 12 && d.month >= 5 && d.month <= 8;
}

/**
 * One day of growth on one field. Shared by the player's fields and the neighbours' farms, so
 * it never logs: it returns what happened and the caller decides whether to say so.
 */
export function growFieldDay(s: GameState, f: FieldState, d: GameDate, drought: boolean): 'ripe' | 'spoiling' | null {
  addNitrogen(f, N_MINERALISE / 365);
  addLime(f, -LIME.lossPerYear / 365);
  if (f.jobId && f.status !== 'growing') return null;
  if (f.status === 'growing' && f.crop && CROPS[f.crop].cover) {
    // Catch crops grow until ploughed in and never ripen.
    f.growth = Math.min(1, f.growth + growthFactor(d.month, s.weather.temp, s.weather.dryDays) / CROPS[f.crop].growDays);
  } else if (f.status === 'growing' && f.crop) {
    const c = CROPS[f.crop];
    f.growth += growthFactor(d.month, s.weather.temp, s.weather.dryDays) / c.growDays;
    if (c.nFix) addNitrogen(f, c.nFix); // beans fix nitrogen from the air as they grow
    if (drought) f.health = Math.max(0.5, f.health - 0.006);
    else f.health = Math.min(1, f.health + 0.002);
    if (f.growth >= 1) {
      f.growth = 1;
      f.status = 'ripe';
      f.ripeDays = 0;
      return 'ripe';
    }
  } else if (f.status === 'ripe') {
    f.ripeDays++;
    if (f.ripeDays > 21) f.health = Math.max(0.35, f.health - 0.012);
    if (f.ripeDays === 22) return 'spoiling';
  } else if (f.status === 'grass') {
    const g = grassRegrowth(s, f, d);
    f.growth = Math.min(1, f.growth + g);
    if (g > 0) addNitrogen(f, CROPS.grass.nFix ?? 0); // clover fixes nitrogen while it grows
  }
  return null;
}

/** Winter crops sown late suffer in hard frost; tall cereals and rapeseed are flattened by storms. */
function weatherDamage(s: GameState) {
  let flattened = 0;
  for (const f of Object.values(s.fields)) {
    const frostHealth = f.health;
    const hit = weatherHit(s, f);
    // Only small plants freeze out; sowing in the window lets them harden off before winter.
    if (hit === 'frost' && frostHealth > 0.97) log(s, `Hard frost is hurting the young ${CROPS[f.crop!].name.toLowerCase()}. Sowing earlier in the window lets it harden off.`, 'warn', f.id);
    if (hit === 'storm') flattened++;
  }
  if (flattened) log(s, `The storm flattened some of your nearly ripe crops (${flattened} field${flattened > 1 ? 's' : ''}). Harvest them soon.`, 'warn');
}

/** Today's frost or storm damage to one field, if any. Doesn't log (see `weatherDamage`). */
export function weatherHit(s: GameState, f: FieldState): 'frost' | 'storm' | null {
  const kind = s.weather.kind;
  if (kind !== 'frost' && kind !== 'storm') return null;
  if (!f.crop || (f.status !== 'growing' && f.status !== 'ripe')) return null;
  const t = tuning(s);
  const c = CROPS[f.crop];
  if (kind === 'frost' && f.status === 'growing' && c.sowWindow.from > 200 && !c.cover && !c.hardy && f.growth < 0.12) {
    f.health = Math.max(0.4, f.health - t.frostKill);
    return 'frost';
  }
  if (kind === 'storm' && c.harvestWith === 'combine' && (f.status === 'ripe' || f.growth > 0.8)) {
    f.health = Math.max(0.4, f.health - t.stormLodging);
    return 'storm';
  }
  return null;
}

/** Ploughing finished: grass or a catch crop is turned in and gives back its nitrogen. Returns what was turned in. */
export function plowField(f: FieldState): CropId | null {
  const turnedIn = f.crop && (f.status === 'grass' || f.status === 'growing') ? f.crop : null;
  if (turnedIn === 'grass') addNitrogen(f, 0.1);
  if (turnedIn && CROPS[turnedIn].cover) addNitrogen(f, CATCH_CROP_N * f.growth);
  if (turnedIn) pushHistory(f, turnedIn);
  f.status = 'plowed';
  f.crop = null;
  f.growth = 0;
  clearPressure(f);
  return turnedIn;
}

/** No crop, no weeds, pests or disease to speak of, and nothing lost to them yet. */
export function clearPressure(f: FieldState) {
  f.weeds = 0;
  f.pests = 0;
  f.disease = 0;
  f.damage = 0;
}

/** Set when sowing is ordered: out-of-season or unploughed sowing yields less, and so does a poor rotation. */
export function prepareSowing(s: GameState, f: FieldState, crop: CropId, dayOfYear: number) {
  const inSeason = inWindow(dayOfYear, CROPS[crop].sowWindow);
  f.sowFactor = (inSeason ? 1 : 0.55) * (f.status === 'plowed' ? 1 : 0.85);
  f.rotation = rotationFactor(f.history, crop, tuning(s).rotationPenalty);
}

/** Sowing finished: the crop is in the ground. */
export function sowField(f: FieldState, crop: CropId) {
  f.crop = crop;
  f.health = 1;
  f.growth = crop === 'grass' ? 0.05 : 0;
  f.status = crop === 'grass' ? 'grass' : 'growing';
}

/** A harvested crop leaves stubble behind and joins the field's history. */
export function clearHarvest(f: FieldState, crop: CropId) {
  pushHistory(f, crop);
  f.rotation = 1;
  f.status = 'stubble';
  f.crop = null;
  f.growth = 0;
  f.health = 1;
  clearPressure(f);
}

/** True if harvesting this crop leaves straw worth baling (combined cereals, not chopped maize). */
export function leavesStraw(crop: CropId | null): boolean {
  return !!crop && CROPS[crop].family === 'cereal' && CROPS[crop].harvestWith === 'combine';
}

/** What came off a field: tonnes of the crop's product, its quality, and tonnes of baled straw. */
export interface Harvest {
  crop: CropId;
  tonnes: number;
  quality: number;
  straw: number;
}

/**
 * Bring in the crop on a field, or take a cut of grass with `mow`. Shared by the player and the
 * neighbours: it settles the field (nitrogen taken out, straw baled or chopped back in, stubble
 * or short grass left) and returns what came off, for the caller to store, sell and log.
 */
export function harvestField(s: GameState, f: FieldState, how: { mow?: boolean; bale?: boolean } = {}): Harvest {
  const c = CROPS[f.crop!];
  // Measured before the field is touched: what is taken out below lowers the next crop, not this one.
  const tonnes = expectedYield(s, f);
  const quality = harvestQuality(f);
  const straw = !how.mow && how.bale && leavesStraw(c.id) ? STRAW_PER_HA * effectiveHa(s, f) * f.health : 0;
  addNitrogen(f, -c.nUse);
  if (!how.mow && leavesStraw(c.id) && !how.bale) addNitrogen(f, STRAW_CHOPPED_N); // chopped straw goes back into the soil
  if (how.mow) {
    f.growth = 0.08;
    f.sowFactor = 1; // a poor sowing only thins the first cut
  } else clearHarvest(f, c.id);
  return { crop: c.id, tonnes, quality, straw };
}

/** Initial state when a field is acquired, based on what's really growing there. */
export function initialStatus(realCrop: string): Pick<FieldState, 'status' | 'crop' | 'growth'> {
  const r = realCrop.toLowerCase();
  if (r.includes('græs') || r.includes('kløver')) return { status: 'grass', crop: 'grass', growth: 0.5 };
  return { status: 'stubble', crop: null, growth: 0 };
}

/** The game crop closest to a real declared crop name (Danish), if any. */
export function realCropId(realCrop: string): CropId | null {
  const r = realCrop.toLowerCase();
  if (r.includes('græs') || r.includes('kløver')) return 'grass';
  if (r.includes('hvede')) return 'winterWheat';
  if (r.includes('byg')) return 'springBarley';
  if (r.includes('havre')) return 'oats';
  if (/(^|vinter|hybrid|vår)rug/.test(r)) return 'winterRye'; // not "landbrug" or "frugt"
  if (r.includes('raps')) return 'winterRapeseed';
  if (r.includes('bønne') || r.includes('ært')) return 'fieldBeans';
  if (r.includes('kartof')) return 'potatoes';
  if (r.includes('roe')) return 'sugarBeet';
  if (r.includes('majs')) return 'maize';
  return null;
}

/** Starting fertility: better soil holds more nitrogen. */
export function initialNitrogen(soil: number): number {
  return 0.6 + 0.3 * soil;
}

/** Growth stage label for the UI. */
export function stageLabel(f: FieldState): string {
  switch (f.status) {
    case 'stubble':
      return 'Stubble';
    case 'plowed':
      return 'Ploughed';
    case 'ripe':
      return 'Ripe';
    case 'grass':
      return f.growth > 0.6 ? 'Lush grass' : f.growth > 0.25 ? 'Grass' : 'Short grass';
    case 'growing': {
      const crop = f.crop ? CROPS[f.crop] : null;
      if (crop?.cover) return f.growth < 0.3 ? 'Catch crop, sprouting' : 'Catch crop';
      if (f.growth < 0.1) return 'Sown';
      if (f.growth < 0.35) return 'Sprouting';
      if (crop?.bloom && f.growth > 0.45 && f.growth < 0.65) return 'Flowering';
      if (f.growth < 0.75) return 'Growing';
      return 'Ripening';
    }
  }
}

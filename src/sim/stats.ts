// The farm's statistics, kept for the Farm stats panel: what came off each field and crop every
// year, what the animals made, and a monthly snapshot of the farm's size and worth. Recorded by
// every farm alike (neighbours too), so a farm can be compared with its district. Nothing here
// draws on randomness.
import { toDate } from './calendar';
import { CROPS, type CropId, type Species } from './data';
import { netWorth, statement, worthParts } from './finance';
import { farmHa } from './query';
import type { CropYear, Farm, FarmId, GameState, ProduceKind, StatSample, World, YearStats } from './state';

/** The unit each kind of produce is counted in. */
export const PRODUCE_UNITS: Record<ProduceKind, string> = {
  Milk: 'litres',
  'Goat milk': 'litres',
  Eggs: 'eggs',
  Wool: 'kg',
  Honey: 'kg',
  'Young sold': 'head',
  'Animals sold': 'head',
};

/** A year's record on a farm, started when first needed. */
function yearOf(w: World, farm: Farm): YearStats {
  const year = toDate(w.hour).year;
  return (farm.stats.years[year] ??= { crops: {}, fields: {}, produce: {} });
}

/** Note a harvest (or a cut of grass) of `ha` hectares on field `fieldId`. */
export function recordHarvest(w: World, farm: Farm, fieldId: string, ha: number, h: { crop: CropId; tonnes: number; quality: number }, mow = false) {
  const y = yearOf(w, farm);
  const c = (y.crops[h.crop] ??= { ha: 0, tonnes: 0, qualityT: 0 });
  c.ha += ha;
  c.tonnes += h.tonnes;
  c.qualityT += h.tonnes * h.quality;
  if (mow) c.cuts = (c.cuts ?? 0) + 1;
  // Rounded so years of harvests stay small in the save.
  (y.fields[fieldId] ??= []).push({
    crop: h.crop,
    tPerHa: Math.round((h.tonnes / Math.max(ha, 0.01)) * 100) / 100,
  });
}

/** Note what the farm's animals made (or how many were sold), in the kind's own unit. */
export function recordProduce(w: World, farm: Farm, kind: ProduceKind, amount: number) {
  if (!(amount > 0)) return;
  const p = yearOf(w, farm).produce;
  p[kind] = (p[kind] ?? 0) + amount;
}

/** The farm as it stands now, as a monthly sample would see it. */
export function statSample(w: World, farm: Farm): StatSample {
  const animals: Partial<Record<Species, number>> = {};
  for (const h of farm.herds) animals[h.species] = (animals[h.species] ?? 0) + h.count;
  const owned = Object.values(farm.fields).reduce((a, f) => a + (f.tenure === 'owned' ? f.ha : 0), 0);
  return {
    hour: w.hour,
    worth: Math.round(netWorth(worthParts(w, farm))),
    cash: Math.round(farm.money),
    ha: Math.round(farmHa(farm) * 100) / 100,
    owned: Math.round(owned * 100) / 100,
    animals,
    machines: farm.machines.length,
    buildings: farm.buildings.length,
  };
}

/** Take the monthly sample; called on the first of the month. */
export function sampleStats(w: World, farm: Farm) {
  farm.stats.monthly.push(statSample(w, farm));
}

// ---------- reading the record ----------

/** Tonnes per hectare; for grass, per cut. */
export function cropYield(c: CropYear): number {
  return c.ha > 0 ? c.tonnes / c.ha : 0;
}

/** Average quality of what was harvested (1 = standard). */
export function cropGrade(c: CropYear): number {
  return c.tonnes > 0 ? c.qualityT / c.tonnes : 1;
}

/** Every year the farm has a record for, statistics or books, earliest first. */
export function statYears(farm: Farm): number[] {
  const ys = new Set([...Object.keys(farm.stats.years), ...Object.keys(farm.ledger)].map(Number));
  for (const m of farm.stats.monthly) ys.add(toDate(m.hour).year);
  return [...ys].sort((a, b) => a - b);
}

/** The first year the statistics cover (older saves start their record later than their books). */
export function firstStatYear(farm: Farm): number | null {
  const ys = [...Object.keys(farm.stats.years).map(Number), ...farm.stats.monthly.map((m) => toDate(m.hour).year)];
  return ys.length ? Math.min(...ys) : null;
}

/** Hectares farmed through a year: the average of its monthly samples, or `fallback` with none. */
export function haInYear(farm: Farm, year: number, fallback = farmHa(farm)): number {
  const ss = farm.stats.monthly.filter((m) => toDate(m.hour).year === year);
  return ss.length ? ss.reduce((a, m) => a + m.ha, 0) / ss.length : fallback;
}

export interface FieldScore {
  fieldId: string;
  /** Average yield as a share of each crop's typical yield (1 = typical). */
  score: number;
  harvests: number;
  /** The most recent crop taken off it. */
  lastCrop: CropId;
}

/**
 * How well each field the farm still has has yielded since `fromYear`, against what its crops
 * typically give, so fields growing different crops can be compared. Best first.
 */
export function fieldRanking(farm: Farm, fromYear = 0): FieldScore[] {
  const by = new Map<string, { sum: number; n: number; last: CropId }>();
  for (const [y, ys] of Object.entries(farm.stats.years)) {
    if (Number(y) < fromYear) continue;
    for (const [id, hs] of Object.entries(ys.fields)) {
      if (!farm.fields[id]) continue;
      for (const h of hs) {
        const e = by.get(id) ?? { sum: 0, n: 0, last: h.crop };
        e.sum += h.tPerHa / CROPS[h.crop].baseYield;
        e.n++;
        e.last = h.crop;
        by.set(id, e);
      }
    }
  }
  return [...by.entries()]
    .map(([fieldId, e]) => ({
      fieldId,
      score: e.sum / e.n,
      harvests: e.n,
      lastCrop: e.last,
    }))
    .sort((a, b) => b.score - a.score);
}

export interface YearRow {
  year: number;
  /** Hectares farmed at the end of the year (or now, for this year). */
  ha: number;
  worth: number | null;
  /** Income less running costs. */
  operating: number;
  /** Tonnes harvested, grass cuts included. */
  tonnes: number;
  /** Head of animals at the end of the year (hives included). */
  animals: number | null;
  produce: Partial<Record<ProduceKind, number>>;
}

/** One row per year of the farm's life; this year's figures as they stand now. */
export function yearRows(w: World, farm: Farm): YearRow[] {
  const now = toDate(w.hour).year;
  const live = statSample(w, farm);
  return statYears(farm).map((year) => {
    // The year's last sample is the state it ended in; the year that is running ends now.
    const last = year === now ? live : farm.stats.monthly.filter((m) => toDate(m.hour).year === year).at(-1);
    const ys = farm.stats.years[year];
    const crops = Object.values(ys?.crops ?? {});
    return {
      year,
      ha: last?.ha ?? haInYear(farm, year),
      worth: last?.worth ?? null,
      operating: statement(farm, year).operating,
      tonnes: crops.reduce((a, c) => a + c.tonnes, 0),
      animals: last ? Object.values(last.animals).reduce((a, n) => a + n, 0) : null,
      produce: ys?.produce ?? {},
    };
  });
}

export interface DistrictCrop {
  crop: CropId;
  /** This farm's yield, if it harvested the crop. */
  mine: number | null;
  /** The area-weighted yield on the other farms, if any harvested it. */
  theirs: number | null;
  /** How many other farms harvested it. */
  farms: number;
}

export interface District {
  crops: DistrictCrop[];
  /** Farming result (income less running costs) per hectare: this farm's and the other farms' average. */
  resultPerHa: { mine: number; theirs: number | null };
  /** Other farms counted. */
  others: number;
}

/** This farm's year against every other farm in the region: yields per crop and the result per hectare. */
export function district(s: GameState, me: FarmId, year: number): District {
  const mine = s.farms[me];
  const others = Object.values(s.farms).filter((f) => f.id !== me);
  const ids = new Set<CropId>();
  for (const f of [mine, ...others]) for (const c of Object.keys(f.stats.years[year]?.crops ?? {})) ids.add(c as CropId);
  const crops = [...ids].map((crop) => {
    let ha = 0;
    let t = 0;
    let farms = 0;
    for (const f of others) {
      const c = f.stats.years[year]?.crops[crop];
      if (!c || c.ha <= 0) continue;
      ha += c.ha;
      t += c.tonnes;
      farms++;
    }
    const m = mine.stats.years[year]?.crops[crop];
    return {
      crop,
      mine: m && m.ha > 0 ? cropYield(m) : null,
      theirs: ha > 0 ? t / ha : null,
      farms,
    };
  });
  crops.sort((a, b) => Number(b.mine !== null) - Number(a.mine !== null) || CROPS[a.crop].name.localeCompare(CROPS[b.crop].name));
  const perHa = (f: Farm) => {
    const ha = haInYear(f, year);
    return ha > 0 ? statement(f, year).operating / ha : null;
  };
  const theirs = others.map(perHa).filter((v): v is number => v !== null);
  return {
    crops,
    resultPerHa: {
      mine: perHa(mine) ?? 0,
      theirs: theirs.length ? theirs.reduce((a, v) => a + v, 0) / theirs.length : null,
    },
    others: others.length,
  };
}

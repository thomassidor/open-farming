// The farm's progression: milestones earn know-how, know-how is spent in the farm book to learn
// new kinds of farming (crops, machines, buildings, animals), and the know-how earned sets the farm level.
import { toDate } from './calendar';
import {
  BASICS,
  BUILDINGS,
  CROPS,
  LEVELS,
  MACHINES,
  MILESTONE_SPECS,
  PERK_NAME,
  SPECIES,
  TREE,
  type MilestoneMeasure,
  type MilestoneSpec,
  type NodeDef,
  type NodeId,
  type Perk,
  type UnlockKind,
} from './data';
import { farmNetWorth, yearResult } from './finance';
import { animalCount, farmHa } from './query';
import { log, type Farm, type World } from './state';

// The farm book's content lives in data/progression.ts; these names are re-exported for the UI.
export { BASICS, BRANCHES, LEVELS, TREE } from './data';
export type { Branch, NodeArt, NodeDef, NodeId, Perk, UnlockKind } from './data';

export const NODE_IDS = Object.keys(TREE) as NodeId[];

/** Which node unlocks each crop, machine, building, species and perk. Anything missing is a basic. */
const UNLOCKED_BY: Record<UnlockKind | 'perk', Record<string, NodeId>> = {
  crop: {},
  machine: {},
  building: {},
  species: {},
  perk: {},
};
for (const n of Object.values(TREE)) {
  for (const id of n.crops ?? []) UNLOCKED_BY.crop[id] = n.id;
  for (const id of n.machines ?? []) UNLOCKED_BY.machine[id] = n.id;
  for (const id of n.buildings ?? []) UNLOCKED_BY.building[id] = n.id;
  for (const id of n.species ?? []) UNLOCKED_BY.species[id] = n.id;
  for (const id of n.perks ?? []) UNLOCKED_BY.perk[id] = n.id;
}

/** The node that unlocks something, or undefined for the basics. */
export function unlockedBy(kind: UnlockKind | 'perk', id: string): NodeId | undefined {
  return UNLOCKED_BY[kind][id];
}

export function isLearned(farm: Farm, id: NodeId): boolean {
  return farm.progress.learned.includes(id);
}

/** Whether this farm may use a crop, machine, building or species. */
export function isUnlocked(farm: Farm, kind: UnlockKind, id: string): boolean {
  const n = UNLOCKED_BY[kind][id];
  return !n || isLearned(farm, n);
}

export function hasPerk(farm: Farm, perk: Perk): boolean {
  return isLearned(farm, UNLOCKED_BY.perk[perk]);
}

/** A player-facing reason something is still locked, or null. */
export function lockedReason(farm: Farm, kind: UnlockKind | 'perk', id: string): string | null {
  const n = UNLOCKED_BY[kind][id];
  if (!n || isLearned(farm, n)) return null;
  return `Learn ${TREE[n].name} in the farm book first.`;
}

/** Everything a node unlocks, with display names, for the farm book and celebrations. */
export function unlocksOf(n: NodeDef | typeof BASICS): { kind: UnlockKind | 'perk'; id: string; name: string }[] {
  const perks = 'perks' in n ? (n.perks ?? []) : [];
  const species = 'species' in n ? (n.species ?? []) : [];
  return [
    ...(n.crops ?? []).map((id) => ({
      kind: 'crop' as const,
      id,
      name: CROPS[id].name,
    })),
    ...species.map((id) => ({
      kind: 'species' as const,
      id,
      name: SPECIES[id].plural,
    })),
    ...(n.buildings ?? []).map((id) => ({
      kind: 'building' as const,
      id,
      name: BUILDINGS[id].name,
    })),
    ...(n.machines ?? []).map((id) => ({
      kind: 'machine' as const,
      id,
      name: MACHINES[id].name,
    })),
    ...perks.map((id) => ({ kind: 'perk' as const, id, name: PERK_NAME[id] })),
  ];
}

/** Why a node can't be learned right now, or null. */
export function learnBlocker(farm: Farm, id: NodeId): string | null {
  const n = TREE[id];
  if (!n) return 'No such thing to learn.';
  if (isLearned(farm, id)) return 'You have already learned this.';
  const missing = n.requires.filter((r) => !isLearned(farm, r));
  if (missing.length) return `Learn ${missing.map((r) => TREE[r].name).join(' and ')} first.`;
  if (farm.progress.points < n.cost) return `You need ${n.cost} know-how; you have ${farm.progress.points}.`;
  return null;
}

/** Nodes the farm could learn now with the know-how it has. */
export function learnable(farm: Farm): NodeId[] {
  return NODE_IDS.filter((id) => !learnBlocker(farm, id));
}

/** Spend know-how to learn a node of the farm book. */
export function learnNode(w: World, farm: Farm, id: NodeId): string | null {
  const err = learnBlocker(farm, id);
  if (err) return err;
  const n = TREE[id];
  farm.progress.points -= n.cost;
  farm.progress.learned.push(id);
  const names = unlocksOf(n).map((u) => u.name.toLowerCase());
  log(w, farm, `You learned ${n.name.toLowerCase()}: ${names.join(', ')} now available.`, 'celebrate', undefined, { kind: 'node', id });
  return null;
}

/** Learn the whole farm book, for farms from before it existed. */
export function unlockAll(farm: Farm) {
  farm.progress.learned = [...NODE_IDS];
}

// ---- Levels ----

/** The farm level (1-based) for this much know-how earned. */
export function farmLevel(earned: number): number {
  let lv = 1;
  LEVELS.forEach((l, i) => {
    if (earned >= l.at) lv = i + 1;
  });
  return lv;
}

/** How far the farm is towards the next level, 0–1 (1 at the top level). */
export function levelProgress(farm: Farm): number {
  const lv = farm.progress.level;
  if (lv >= LEVELS.length) return 1;
  const from = LEVELS[lv - 1].at;
  const to = LEVELS[lv].at;
  return Math.max(0, Math.min(1, (farm.progress.earned - from) / (to - from)));
}

/** Add know-how, and celebrate a new farm level. */
export function earnKnowHow(w: World, farm: Farm, points: number, silent = false) {
  farm.progress.points += points;
  farm.progress.earned += points;
  const lv = farmLevel(farm.progress.earned);
  while (farm.progress.level < lv) {
    farm.progress.level++;
    if (!silent) {
      const title = LEVELS[farm.progress.level - 1].title;
      log(w, farm, `Your farm has grown into a ${title.toLowerCase()}: level ${farm.progress.level}!`, 'celebrate', undefined, {
        kind: 'level',
        id: String(farm.progress.level),
      });
    }
  }
}

// ---- Milestones ----

export interface MilestoneDef {
  id: string;
  name: string;
  text: string;
  points: number;
  /** Where the farm stands, for a progress bar: [now, target]. */
  measure?: (w: World, farm: Farm) => [number, number];
  done: (w: World, farm: Farm) => boolean;
}

/** How many finished calendar years ended with a profit. */
function profitableYears(w: World, farm: Farm): number {
  const year = toDate(w.hour).year;
  return Object.keys(farm.ledger).filter((y) => Number(y) < year && yearResult(farm, Number(y)) > 0).length;
}

/** How each milestone measure is read off the farm. */
const MEASURES: Record<MilestoneMeasure, (w: World, farm: Farm) => number> = {
  harvestedT: (_w, farm) => farm.progress.harvestedT,
  farmHa: (_w, farm) => farmHa(farm),
  animals: (_w, farm) => animalCount(farm),
  netWorth: farmNetWorth,
  profitableYears,
};

const hadProfitableYear = (w: World, farm: Farm) => profitableYears(w, farm) > 0;

function milestone(m: MilestoneSpec): MilestoneDef {
  const { id, name, text, points } = m;
  if ('flag' in m) return { id, name, text, points, done: (_w, farm) => !!farm.flags[m.flag] };
  if ('profitableYear' in m) return { id, name, text, points, done: hadProfitableYear };
  const now = MEASURES[m.measure];
  // Finished years only change at midnight on 1 January, and reading them goes through every ledger year,
  // so these are checked once a day rather than every hour.
  const daily = m.measure === 'profitableYears';
  const done = (w: World, farm: Farm) => (!daily || w.hour % 24 === 0) && now(w, farm) >= m.target;
  return { id, name, text, points, measure: (w, farm) => [now(w, farm), m.target], done };
}

export const MILESTONES: MilestoneDef[] = MILESTONE_SPECS.map(milestone);

export const MILESTONE_BY_ID: Record<string, MilestoneDef> = Object.fromEntries(MILESTONES.map((m) => [m.id, m]));

/** Award any milestones the farm has reached. Hourly, so the cheer comes right after the moment. */
export function checkMilestones(w: World, farm: Farm, silent = false) {
  if (!farm.homeFieldId) return;
  for (const m of MILESTONES) {
    if (farm.progress.milestones[m.id] || !m.done(w, farm)) continue;
    farm.progress.milestones[m.id] = true;
    if (!silent) log(w, farm, `Milestone: ${m.name}! +${m.points} know-how.`, 'celebrate', undefined, { kind: 'milestone', id: m.id });
    earnKnowHow(w, farm, m.points, silent);
  }
}

/** Count a harvest towards the lifetime total. */
export function addHarvested(farm: Farm, tonnes: number) {
  farm.progress.harvestedT += tonnes;
}

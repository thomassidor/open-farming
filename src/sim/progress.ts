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
import { playerNetWorth, yearResult } from './finance';
import { animalCount, farmHa } from './query';
import { log, type GameState } from './state';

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

export function isLearned(s: GameState, id: NodeId): boolean {
  return s.progress.learned.includes(id);
}

/** Whether this farm may use a crop, machine, building or species. */
export function isUnlocked(s: GameState, kind: UnlockKind, id: string): boolean {
  const n = UNLOCKED_BY[kind][id];
  return !n || isLearned(s, n);
}

export function hasPerk(s: GameState, perk: Perk): boolean {
  return isLearned(s, UNLOCKED_BY.perk[perk]);
}

/** A player-facing reason something is still locked, or null. */
export function lockedReason(s: GameState, kind: UnlockKind | 'perk', id: string): string | null {
  const n = UNLOCKED_BY[kind][id];
  if (!n || isLearned(s, n)) return null;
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
export function learnBlocker(s: GameState, id: NodeId): string | null {
  const n = TREE[id];
  if (!n) return 'No such thing to learn.';
  if (isLearned(s, id)) return 'You have already learned this.';
  const missing = n.requires.filter((r) => !isLearned(s, r));
  if (missing.length) return `Learn ${missing.map((r) => TREE[r].name).join(' and ')} first.`;
  if (s.progress.points < n.cost) return `You need ${n.cost} know-how; you have ${s.progress.points}.`;
  return null;
}

/** Nodes the farm could learn now with the know-how it has. */
export function learnable(s: GameState): NodeId[] {
  return NODE_IDS.filter((id) => !learnBlocker(s, id));
}

/** Spend know-how to learn a node of the farm book. */
export function learnNode(s: GameState, id: NodeId): string | null {
  const err = learnBlocker(s, id);
  if (err) return err;
  const n = TREE[id];
  s.progress.points -= n.cost;
  s.progress.learned.push(id);
  const names = unlocksOf(n).map((u) => u.name.toLowerCase());
  log(s, `You learned ${n.name.toLowerCase()}: ${names.join(', ')} now available.`, 'celebrate', undefined, { kind: 'node', id });
  return null;
}

/** Learn the whole farm book, for farms from before it existed. */
export function unlockAll(s: GameState) {
  s.progress.learned = [...NODE_IDS];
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
export function levelProgress(s: GameState): number {
  const lv = s.progress.level;
  if (lv >= LEVELS.length) return 1;
  const from = LEVELS[lv - 1].at;
  const to = LEVELS[lv].at;
  return Math.max(0, Math.min(1, (s.progress.earned - from) / (to - from)));
}

/** Add know-how, and celebrate a new farm level. */
export function earnKnowHow(s: GameState, points: number, silent = false) {
  s.progress.points += points;
  s.progress.earned += points;
  const lv = farmLevel(s.progress.earned);
  while (s.progress.level < lv) {
    s.progress.level++;
    if (!silent) {
      const title = LEVELS[s.progress.level - 1].title;
      log(s, `Your farm has grown into a ${title.toLowerCase()}: level ${s.progress.level}!`, 'celebrate', undefined, {
        kind: 'level',
        id: String(s.progress.level),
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
  measure?: (s: GameState) => [number, number];
  done: (s: GameState) => boolean;
}

/** How each milestone measure is read off the farm. */
const MEASURES: Record<MilestoneMeasure, (s: GameState) => number> = {
  harvestedT: (s) => s.progress.harvestedT,
  farmHa,
  animals: animalCount,
  netWorth: playerNetWorth,
};

/** Any finished calendar year that ended with a profit. */
function hadProfitableYear(s: GameState): boolean {
  const year = toDate(s.hour).year;
  return Object.keys(s.ledger).some((y) => Number(y) < year && yearResult(s, Number(y)) > 0);
}

function milestone(m: MilestoneSpec): MilestoneDef {
  const { id, name, text, points } = m;
  if ('flag' in m) return { id, name, text, points, done: (s) => !!s.flags[m.flag] };
  if ('profitableYear' in m) return { id, name, text, points, done: hadProfitableYear };
  const now = MEASURES[m.measure];
  return { id, name, text, points, measure: (s) => [now(s), m.target], done: (s) => now(s) >= m.target };
}

export const MILESTONES: MilestoneDef[] = MILESTONE_SPECS.map(milestone);

export const MILESTONE_BY_ID: Record<string, MilestoneDef> = Object.fromEntries(MILESTONES.map((m) => [m.id, m]));

/** Award any milestones the farm has reached. Hourly, so the cheer comes right after the moment. */
export function checkMilestones(s: GameState, silent = false) {
  if (!s.homeFieldId) return;
  for (const m of MILESTONES) {
    if (s.progress.milestones[m.id] || !m.done(s)) continue;
    s.progress.milestones[m.id] = true;
    if (!silent) log(s, `Milestone: ${m.name}! +${m.points} know-how.`, 'celebrate', undefined, { kind: 'milestone', id: m.id });
    earnKnowHow(s, m.points, silent);
  }
}

/** Count a harvest towards the lifetime total. */
export function addHarvested(s: GameState, tonnes: number) {
  s.progress.harvestedT += tonnes;
}

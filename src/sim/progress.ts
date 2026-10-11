// The farm's progression: milestones earn know-how, know-how is spent in the farm book to learn
// new kinds of farming (crops, machines, buildings, animals), and the know-how earned sets the farm level.
import { toDate } from './calendar';
import { BUILDINGS, CROPS, MACHINES, SPECIES, type BuildingType, type CropId, type MachineType, type Species } from './data';
import { yearResult } from './goals';
import { playerNetWorth } from './rivals';
import { log, type GameState } from './state';

export type UnlockKind = 'crop' | 'machine' | 'building' | 'species';
export type Perk = 'organic' | 'contracts';
export type Branch = 'fields' | 'machinery' | 'livestock' | 'business';
export type NodeId =
  | 'soilCare'
  | 'breakCrops'
  | 'rootCrops'
  | 'organic'
  | 'ownHarvest'
  | 'grainStorage'
  | 'bigMachinery'
  | 'grazing'
  | 'beefHerd'
  | 'dairy'
  | 'pigs'
  | 'contracts'
  | 'pulses'
  | 'sugarBeet'
  | 'cropProtection'
  | 'wildflowers'
  | 'goats'
  | 'silage'
  | 'poultry'
  | 'beekeeping';

/** What a node's badge shows: an asset of something it unlocks, or a symbol for a perk. */
export type NodeArt = { kind: UnlockKind; id: string } | { kind: 'symbol'; symbol: string };

export interface NodeDef {
  id: NodeId;
  name: string;
  text: string;
  branch: Branch;
  /** Know-how it costs to learn. */
  cost: number;
  requires: NodeId[];
  crops?: CropId[];
  machines?: MachineType[];
  buildings?: BuildingType[];
  species?: Species[];
  perks?: Perk[];
  art: NodeArt;
  /** Place in the farm book's tree: column (depth) and row. */
  x: number;
  y: number;
}

export const BRANCHES: Record<Branch, { name: string; color: string }> = {
  fields: { name: 'Fields', color: '#c79a2c' },
  machinery: { name: 'Machinery', color: '#b9553b' },
  livestock: { name: 'Livestock', color: '#5c9447' },
  business: { name: 'Business', color: '#4a77ad' },
};

/** What every farm can do from the start. */
export const BASICS = {
  name: 'The basics',
  text: 'Cereals and grass, a small tractor with a plough and seed drill, a farmhouse and a barn. Contractors will do any job, spraying included.',
  crops: ['springBarley', 'winterWheat', 'oats', 'winterRye', 'grass'] as CropId[],
  machines: ['tractorSmall', 'plow', 'seeder'] as MachineType[],
  buildings: ['farmhouse', 'barn'] as BuildingType[],
  art: { kind: 'building', id: 'farmhouse' } as NodeArt,
  x: 0,
  y: 5,
};

export const TREE: Record<NodeId, NodeDef> = {
  soilCare: {
    id: 'soilCare',
    name: 'Soil care',
    branch: 'fields',
    cost: 1,
    requires: [],
    x: 1,
    y: 0,
    text: 'Feed the soil: spread manure and fertiliser yourself, and sow catch crops after harvest.',
    machines: ['spreader'],
    crops: ['catchCrop'],
    art: { kind: 'machine', id: 'spreader' },
  },
  breakCrops: {
    id: 'breakCrops',
    name: 'Break crops',
    branch: 'fields',
    cost: 2,
    requires: ['soilCare'],
    x: 2,
    y: 0,
    text: 'Winter rapeseed breaks the cereal rotation, and the wheat after it yields more.',
    crops: ['winterRapeseed'],
    art: { kind: 'crop', id: 'winterRapeseed' },
  },
  rootCrops: {
    id: 'rootCrops',
    name: 'Root crops',
    branch: 'fields',
    cost: 3,
    requires: ['breakCrops'],
    x: 3,
    y: 0,
    text: 'Potatoes: hard work and a big harvest. Lift them yourself with a potato harvester.',
    crops: ['potatoes'],
    machines: ['potatoHarvester'],
    art: { kind: 'crop', id: 'potatoes' },
  },
  organic: {
    id: 'organic',
    name: 'Organic farming',
    branch: 'fields',
    cost: 4,
    requires: ['soilCare', 'breakCrops'],
    x: 3,
    y: 2,
    text: 'Convert the farm to organic, and after two years sell crops and milk at organic prices.',
    perks: ['organic'],
    art: { kind: 'symbol', symbol: '🌿' },
  },
  ownHarvest: {
    id: 'ownHarvest',
    name: 'Own harvest',
    branch: 'machinery',
    cost: 2,
    requires: [],
    x: 1,
    y: 4,
    text: 'Your own combine and baler: no waiting for the contractor in August, and straw for the animals.',
    machines: ['combine', 'baler'],
    art: { kind: 'machine', id: 'combine' },
  },
  grainStorage: {
    id: 'grainStorage',
    name: 'Grain storage',
    branch: 'machinery',
    cost: 2,
    requires: ['ownHarvest'],
    x: 2,
    y: 4,
    text: 'A grain silo keeps 900 t, so you can wait for a good price.',
    buildings: ['silo'],
    art: { kind: 'building', id: 'silo' },
  },
  bigMachinery: {
    id: 'bigMachinery',
    name: 'Big machinery',
    branch: 'machinery',
    cost: 3,
    requires: ['ownHarvest'],
    x: 2,
    y: 5,
    text: 'A large tractor works 1.7× faster, and a machine shed gives room for more.',
    machines: ['tractorLarge'],
    buildings: ['machineShed'],
    art: { kind: 'machine', id: 'tractorLarge' },
  },
  grazing: {
    id: 'grazing',
    name: 'Grazing',
    branch: 'livestock',
    cost: 1,
    requires: [],
    x: 1,
    y: 6,
    text: 'Sheep on fenced grass, and a mower to make hay for the winter.',
    species: ['sheep'],
    machines: ['mower'],
    art: { kind: 'species', id: 'sheep' },
  },
  beefHerd: {
    id: 'beefHerd',
    name: 'Beef herd',
    branch: 'livestock',
    cost: 2,
    requires: ['grazing'],
    x: 2,
    y: 6,
    text: 'Hardy suckler cows that winter outside. Weaners sell every October.',
    species: ['beef'],
    art: { kind: 'species', id: 'beef' },
  },
  dairy: {
    id: 'dairy',
    name: 'Dairy',
    branch: 'livestock',
    cost: 3,
    requires: ['beefHerd'],
    x: 3,
    y: 6,
    text: 'Dairy cows and a cowshed: milk every day, the steadiest income on the farm.',
    species: ['cow'],
    buildings: ['cowshed'],
    art: { kind: 'species', id: 'cow' },
  },
  pigs: {
    id: 'pigs',
    name: 'Pigs',
    branch: 'livestock',
    cost: 3,
    requires: ['grazing'],
    x: 2,
    y: 8,
    text: 'Free-range pigs and a pigsty. Piglets all year, fed on your own grain.',
    species: ['pig'],
    buildings: ['pigsty'],
    art: { kind: 'species', id: 'pig' },
  },
  contracts: {
    id: 'contracts',
    name: 'Forward contracts',
    branch: 'business',
    cost: 1,
    requires: [],
    x: 1,
    y: 10,
    text: 'Sign with buyers ahead of harvest, at a fixed price over the market.',
    perks: ['contracts'],
    art: { kind: 'symbol', symbol: '✍️' },
  },
  pulses: {
    id: 'pulses',
    name: 'Field beans',
    branch: 'fields',
    cost: 1,
    requires: ['soilCare'],
    x: 2,
    y: 1,
    text: 'Beans fix their own nitrogen, break the cereal rotation and sell as protein feed.',
    crops: ['fieldBeans'],
    art: { kind: 'crop', id: 'fieldBeans' },
  },
  sugarBeet: {
    id: 'sugarBeet',
    name: 'Sugar beet',
    branch: 'fields',
    cost: 2,
    requires: ['breakCrops'],
    x: 3,
    y: 1,
    text: 'A big root crop on contract with the sugar factory: lifted in autumn and delivered straight from the field.',
    crops: ['sugarBeet'],
    art: { kind: 'crop', id: 'sugarBeet' },
  },
  cropProtection: {
    id: 'cropProtection',
    name: 'Crop care',
    branch: 'fields',
    cost: 1,
    requires: ['soilCare'],
    x: 2,
    y: 3,
    text: 'Your own field sprayer and row hoe: deal with weeds, pests and disease the day you spot them.',
    machines: ['sprayer', 'weeder'],
    art: { kind: 'machine', id: 'sprayer' },
  },
  wildflowers: {
    id: 'wildflowers',
    name: 'Wildflower meadows',
    branch: 'fields',
    cost: 1,
    requires: ['cropProtection'],
    x: 3,
    y: 3,
    text: 'Sow a meadow for the biodiversity payment. Its ladybirds and hoverflies keep pests down all over the farm, and bees love it.',
    crops: ['wildflowers'],
    art: { kind: 'crop', id: 'wildflowers' },
  },
  goats: {
    id: 'goats',
    name: 'Dairy goats',
    branch: 'livestock',
    cost: 2,
    requires: ['grazing'],
    x: 2,
    y: 7,
    text: 'Goats milked for the cheese dairy. Kids every spring, and they winter in the barn.',
    species: ['goat'],
    art: { kind: 'species', id: 'goat' },
  },
  silage: {
    id: 'silage',
    name: 'Silage maize',
    branch: 'livestock',
    cost: 2,
    requires: ['beefHerd'],
    x: 3,
    y: 7,
    text: 'Grow maize for silage, chopped with your own forage harvester. Cows and goats milk better on it.',
    crops: ['maize'],
    machines: ['forageHarvester'],
    art: { kind: 'crop', id: 'maize' },
  },
  poultry: {
    id: 'poultry',
    name: 'Laying hens',
    branch: 'livestock',
    cost: 1,
    requires: ['grazing'],
    x: 2,
    y: 9,
    text: 'Hens and a henhouse: eggs every day, and free-range eggs fetch more.',
    species: ['hen'],
    buildings: ['henhouse'],
    art: { kind: 'species', id: 'hen' },
  },
  beekeeping: {
    id: 'beekeeping',
    name: 'Beekeeping',
    branch: 'livestock',
    cost: 1,
    requires: [],
    x: 1,
    y: 9,
    text: 'Hives need no fence. Honey in August, and the bees pollinate your rapeseed and beans.',
    species: ['bees'],
    art: { kind: 'species', id: 'bees' },
  },
};

export const NODE_IDS = Object.keys(TREE) as NodeId[];

const PERK_NAME: Record<Perk, string> = {
  organic: 'Organic conversion',
  contracts: 'Forward contracts',
};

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

/** Know-how earned (in total) for each farm level, and the level's title. */
export const LEVELS: { at: number; title: string }[] = [
  { at: 0, title: 'Smallholding' },
  { at: 4, title: 'Homestead' },
  { at: 8, title: 'Family farm' },
  { at: 13, title: 'Working farm' },
  { at: 19, title: 'Thriving farm' },
  { at: 26, title: 'Manor farm' },
  { at: 34, title: 'Estate' },
  { at: 43, title: 'Model farm' },
  { at: 53, title: 'Pride of the parish' },
  { at: 65, title: 'Landmark farm' },
];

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

const farmHa = (s: GameState) => Object.values(s.fields).reduce((a, f) => a + f.ha, 0);
const animals = (s: GameState) => s.herds.reduce((a, h) => a + h.count, 0);

/** Any finished calendar year that ended with a profit. */
function hadProfitableYear(s: GameState): boolean {
  const year = toDate(s.hour).year;
  return Object.keys(s.ledger).some((y) => Number(y) < year && yearResult(s, Number(y)) > 0);
}

function atLeast(id: string, name: string, text: string, points: number, target: number, now: (s: GameState) => number): MilestoneDef {
  return {
    id,
    name,
    text,
    points,
    measure: (s) => [now(s), target],
    done: (s) => now(s) >= target,
  };
}

function flag(id: string, name: string, text: string, f: string, points = 1): MilestoneDef {
  return { id, name, text, points, done: (s) => !!s.flags[f] };
}

export const MILESTONES: MilestoneDef[] = [
  flag('plough', 'First furrow', 'Plough a field', 'job_plow'),
  flag('sow', 'Seed in the ground', 'Sow a field', 'job_sow'),
  flag('harvest', 'First harvest', 'Bring in a harvest', 'harvested'),
  flag('sold', 'To market', 'Sell something at the market', 'sold'),
  flag('animals', 'First animals', 'Buy some animals', 'animals'),
  flag('contract', 'A deal kept', 'Fulfil a forward contract', 'contractDone'),
  {
    id: 'profit',
    name: 'In the black',
    text: 'End a year with a profit',
    points: 1,
    done: hadProfitableYear,
  },
  atLeast('harvest100', 'Full barn', 'Harvest 100 t in all', 1, 100, (s) => s.progress.harvestedT),
  atLeast('harvest500', 'Good years', 'Harvest 500 t in all', 2, 500, (s) => s.progress.harvestedT),
  atLeast('harvest2000', 'Breadbasket', 'Harvest 2,000 t in all', 2, 2000, (s) => s.progress.harvestedT),
  atLeast('land20', 'Room to grow', 'Farm 20 ha', 1, 20, farmHa),
  atLeast('land50', 'A proper farm', 'Farm 50 ha', 2, 50, farmHa),
  atLeast('land100', 'Broad acres', 'Farm 100 ha', 2, 100, farmHa),
  atLeast('herd50', 'Busy pastures', 'Keep 50 animals', 2, 50, animals),
  flag('goals', 'A year well done', 'Meet all of a year’s goals', 'allGoals', 2),
  atLeast('worth3', 'Three million', 'Reach a net worth of 3 M kr', 2, 3_000_000, playerNetWorth),
  atLeast('worth5', 'Five million', 'Reach a net worth of 5 M kr', 2, 5_000_000, playerNetWorth),
];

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

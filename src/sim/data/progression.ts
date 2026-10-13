// The farm book's content: what every farm starts with, the tree of things to learn, the farm
// levels and the milestones. The rules that use it are in `progress.ts`.
import type { BuildingType } from './buildings';
import type { CropId } from './crops';
import type { JobKind, MachineType } from './machines';
import type { Species } from './animals';

export type UnlockKind = 'crop' | 'machine' | 'building' | 'species';
export type Perk = 'organic' | 'contracts' | 'hedges' | 'planner' | 'feedContract';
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
  | 'beekeeping'
  | 'farmWorkshop'
  | 'farmhand'
  | 'farmShop'
  | 'farmOffice'
  | 'shelterbelts'
  | 'waterSupply'
  | 'feedContract'
  | 'fuelStore';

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
  buildings: ['farmhouse', 'barn', 'hayloft', 'trough'] as BuildingType[],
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
    cost: 4,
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
    cost: 6,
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
    cost: 10,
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
    cost: 3,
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
    cost: 4,
    requires: ['ownHarvest'],
    x: 2,
    y: 4,
    text: 'A grain silo keeps 900 t, so you can wait for a good price.',
    buildings: ['silo'],
    art: { kind: 'building', id: 'silo' },
  },
  fuelStore: {
    id: 'fuelStore',
    name: 'Fuel store',
    branch: 'machinery',
    cost: 2,
    requires: ['grainStorage'],
    x: 3,
    y: 4,
    text: 'A big diesel tank in the yard: buy fuel by the tanker when it’s cheap, and never pay the pump price in a busy week.',
    buildings: ['fuelTank'],
    art: { kind: 'building', id: 'fuelTank' },
  },
  bigMachinery: {
    id: 'bigMachinery',
    name: 'Big machinery',
    branch: 'machinery',
    cost: 6,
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
    text: 'Sheep on fenced grass, a mower to make hay for the winter, and a water tank and trailer to take water and feed out to them.',
    species: ['sheep'],
    machines: ['mower', 'waterTank', 'trailer'],
    art: { kind: 'species', id: 'sheep' },
  },
  beefHerd: {
    id: 'beefHerd',
    name: 'Beef herd',
    branch: 'livestock',
    cost: 4,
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
    cost: 10,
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
    cost: 5,
    requires: ['grazing'],
    x: 2,
    y: 8,
    text: 'Free-range pigs and a pigsty. Piglets all year, fed on your own grain.',
    species: ['pig'],
    buildings: ['pigsty'],
    art: { kind: 'species', id: 'pig' },
  },
  shelterbelts: {
    id: 'shelterbelts',
    name: 'Shelterbelts',
    branch: 'fields',
    cost: 2,
    requires: ['soilCare'],
    x: 2,
    y: 2,
    text: 'Plant hedges round your fields: in a few years they shelter the crop, feed the bees and keep pests down, and earn a small payment.',
    perks: ['hedges'],
    art: { kind: 'symbol', symbol: '🌳' },
  },
  farmWorkshop: {
    id: 'farmWorkshop',
    name: 'Farm workshop',
    branch: 'machinery',
    cost: 2,
    requires: [],
    x: 1,
    y: 5,
    text: 'A workshop wing on the farmhouse: servicing costs less, and a breakdown is mended at home in half the time.',
    buildings: ['workshop'],
    art: { kind: 'building', id: 'workshop' },
  },
  farmhand: {
    id: 'farmhand',
    name: 'Farmhand',
    branch: 'machinery',
    cost: 7,
    requires: ['bigMachinery'],
    x: 3,
    y: 5,
    text: 'A flat for a farmhand in a wing of the farmhouse. Your own machines work two hours longer each day, for a monthly wage.',
    buildings: ['farmhand'],
    art: { kind: 'building', id: 'farmhand' },
  },
  farmShop: {
    id: 'farmShop',
    name: 'Farm shop',
    branch: 'business',
    cost: 4,
    requires: ['contracts'],
    x: 2,
    y: 11,
    text: 'A shop in a wing of the farmhouse: eggs, honey and potatoes sold at the gate for more.',
    buildings: ['farmShop'],
    art: { kind: 'building', id: 'farmShop' },
  },
  farmOffice: {
    id: 'farmOffice',
    name: 'Farm office',
    branch: 'business',
    cost: 9,
    requires: ['farmShop', 'breakCrops'],
    x: 3,
    y: 11,
    text: 'An office in the farmhouse: plan every field’s crops years ahead, and be told when each job is due.',
    perks: ['planner'],
    art: { kind: 'symbol', symbol: '📅' },
  },
  contracts: {
    id: 'contracts',
    name: 'Forward contracts',
    branch: 'business',
    cost: 1,
    requires: [],
    x: 1,
    y: 11,
    text: 'Sign with buyers ahead of harvest, at a fixed price over the market.',
    perks: ['contracts'],
    art: { kind: 'symbol', symbol: '✍️' },
  },
  pulses: {
    id: 'pulses',
    name: 'Field beans',
    branch: 'fields',
    cost: 3,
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
    cost: 5,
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
    cost: 3,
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
    cost: 4,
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
    cost: 4,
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
    cost: 5,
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
    cost: 3,
    requires: ['grazing'],
    x: 2,
    y: 9,
    text: 'Hens and a henhouse: eggs every day, and free-range eggs fetch more.',
    species: ['hen'],
    buildings: ['henhouse'],
    art: { kind: 'species', id: 'hen' },
  },
  waterSupply: {
    id: 'waterSupply',
    name: 'Water supply',
    branch: 'livestock',
    cost: 2,
    requires: ['grazing'],
    x: 2,
    y: 10,
    text: 'Drill a well on a pasture, and its pump keeps the troughs there full: no more carting water.',
    buildings: ['well'],
    art: { kind: 'building', id: 'well' },
  },
  feedContract: {
    id: 'feedContract',
    name: 'Feed contract',
    branch: 'livestock',
    cost: 2,
    requires: ['waterSupply'],
    x: 3,
    y: 10,
    text: 'Sign with a feed merchant, who keeps the animals out in your fields topped up with feed all year, for a monthly fee.',
    perks: ['feedContract'],
    art: { kind: 'symbol', symbol: '🚛' },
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

/** Display names of the perks. */
export const PERK_NAME: Record<Perk, string> = {
  organic: 'Organic conversion',
  contracts: 'Forward contracts',
  hedges: 'Shelterbelts',
  planner: 'Crop plan',
  feedContract: 'Feed contract',
};

/** Know-how earned (in total) for each farm level, and the level's title. */
export const LEVELS: { at: number; title: string }[] = [
  { at: 0, title: 'Smallholding' },
  { at: 5, title: 'Homestead' },
  { at: 12, title: 'Family farm' },
  { at: 20, title: 'Working farm' },
  { at: 30, title: 'Thriving farm' },
  { at: 42, title: 'Manor farm' },
  { at: 56, title: 'Estate' },
  { at: 72, title: 'Model farm' },
  { at: 90, title: 'Pride of the parish' },
  { at: 110, title: 'Landmark farm' },
];

/** Things the farm has done at least once, kept in `GameState.flags` for the hints and milestones. */
export type GameFlag = 'fenced' | 'animals' | 'sold' | 'contract' | 'contractDone' | 'harvested' | 'allGoals' | `job_${JobKind}`;

/** What a milestone counts: see `MEASURES` in `progress.ts`. */
export type MilestoneMeasure = 'harvestedT' | 'farmHa' | 'animals' | 'netWorth' | 'profitableYears';

/** A milestone is reached when a flag is set, a measure reaches a target, or a year ends in profit. */
export type MilestoneGoal = { flag: GameFlag } | { measure: MilestoneMeasure; target: number } | { profitableYear: true };

export type MilestoneSpec = { id: string; name: string; text: string; points: number } & MilestoneGoal;

export const MILESTONE_SPECS: MilestoneSpec[] = [
  { id: 'plough', name: 'First furrow', text: 'Plough a field', points: 1, flag: 'job_plow' },
  { id: 'sow', name: 'Seed in the ground', text: 'Sow a field', points: 1, flag: 'job_sow' },
  { id: 'harvest', name: 'First harvest', text: 'Bring in a harvest', points: 1, flag: 'harvested' },
  { id: 'sold', name: 'To market', text: 'Sell something at the market', points: 1, flag: 'sold' },
  { id: 'animals', name: 'First animals', text: 'Buy some animals', points: 1, flag: 'animals' },
  { id: 'contract', name: 'A deal kept', text: 'Fulfil a forward contract', points: 1, flag: 'contractDone' },
  { id: 'profit', name: 'In the black', text: 'End a year with a profit', points: 1, profitableYear: true },
  // Early milestones pay 1, so the first deep nodes take a few years; later ones pay more, to reach them.
  { id: 'harvest100', name: 'Full barn', text: 'Harvest 100 t in all', points: 1, measure: 'harvestedT', target: 100 },
  { id: 'harvest500', name: 'Good years', text: 'Harvest 500 t in all', points: 3, measure: 'harvestedT', target: 500 },
  { id: 'harvest2000', name: 'Breadbasket', text: 'Harvest 2,000 t in all', points: 4, measure: 'harvestedT', target: 2000 },
  { id: 'harvest5000', name: 'Granary of the parish', text: 'Harvest 5,000 t in all', points: 5, measure: 'harvestedT', target: 5000 },
  { id: 'harvest10000', name: 'Feeding the county', text: 'Harvest 10,000 t in all', points: 6, measure: 'harvestedT', target: 10_000 },
  { id: 'land20', name: 'Room to grow', text: 'Farm 20 ha', points: 1, measure: 'farmHa', target: 20 },
  { id: 'land50', name: 'A proper farm', text: 'Farm 50 ha', points: 3, measure: 'farmHa', target: 50 },
  { id: 'land100', name: 'Broad acres', text: 'Farm 100 ha', points: 4, measure: 'farmHa', target: 100 },
  { id: 'land200', name: 'As far as the eye can see', text: 'Farm 200 ha', points: 5, measure: 'farmHa', target: 200 },
  { id: 'land300', name: 'Lord of the land', text: 'Farm 300 ha', points: 6, measure: 'farmHa', target: 300 },
  { id: 'herd50', name: 'Busy pastures', text: 'Keep 50 animals', points: 3, measure: 'animals', target: 50 },
  { id: 'herd200', name: 'Full stalls', text: 'Keep 200 animals', points: 4, measure: 'animals', target: 200 },
  { id: 'herd500', name: 'A farm full of life', text: 'Keep 500 animals', points: 6, measure: 'animals', target: 500 },
  { id: 'goals', name: 'A year well done', text: 'Meet all of a year’s goals', points: 3, flag: 'allGoals' },
  { id: 'profit3', name: 'Steady hands', text: 'End 3 years with a profit', points: 3, measure: 'profitableYears', target: 3 },
  { id: 'profit5', name: 'Sound finances', text: 'End 5 years with a profit', points: 5, measure: 'profitableYears', target: 5 },
  { id: 'profit8', name: 'A farm that lasts', text: 'End 8 years with a profit', points: 7, measure: 'profitableYears', target: 8 },
  { id: 'worth3', name: 'Three million', text: 'Reach a net worth of 3 M kr', points: 3, measure: 'netWorth', target: 3_000_000 },
  { id: 'worth5', name: 'Five million', text: 'Reach a net worth of 5 M kr', points: 4, measure: 'netWorth', target: 5_000_000 },
  { id: 'worth10', name: 'Ten million', text: 'Reach a net worth of 10 M kr', points: 6, measure: 'netWorth', target: 10_000_000 },
  { id: 'worth20', name: 'Twenty million', text: 'Reach a net worth of 20 M kr', points: 8, measure: 'netWorth', target: 20_000_000 },
];

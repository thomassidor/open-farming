// Farm buildings, and the water points animals out on a field drink from.

export type BuildingType = 'farmhouse' | 'barn' | 'silo' | 'machineShed' | 'cowshed' | 'pigsty' | 'henhouse' | 'trough' | 'pond';

/**
 * What a building is: a real `building` (lit at night, listed in the Build panel), or a `water`
 * point for animals on a field, which may stand on leased land too and is cheap to move.
 */
export type BuildingKind = 'building' | 'water';

export interface BuildingDef {
  type: BuildingType;
  kind: BuildingKind;
  name: string;
  price: number;
  /** Footprint in metres. */
  size: [number, number];
  /** Storage tonnes added. */
  storage: number;
  /** Animals housed (for the species housed here). */
  houses: number;
  /** Machines that fit under roof. */
  machineSlots: number;
  /** Tonnes of manure the yard or slurry store holds. */
  manureStore: number;
  /** Water points: the animal units it waters on its field. */
  water?: number;
  /** Water points: false if it can't be moved, only removed (a dug pond is filled in). */
  movable?: boolean;
  roof: string;
  description: string;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  farmhouse: { type: 'farmhouse', kind: 'building', name: 'Farmhouse', price: 0, size: [22, 12], storage: 120, houses: 0, machineSlots: 3, manureStore: 50, roof: '#b5503c', description: 'Your home. Small yard storage and room for 3 machines.' },
  barn: { type: 'barn', kind: 'building', name: 'Barn', price: 280_000, size: [34, 20], storage: 450, houses: 120, machineSlots: 0, manureStore: 150, roof: '#8a3b2e', description: '+450 t storage. Can winter-house up to 120 sheep.' },
  silo: { type: 'silo', kind: 'building', name: 'Grain silo', price: 210_000, size: [14, 14], storage: 900, houses: 0, machineSlots: 0, manureStore: 0, roof: '#c9ccd1', description: '+900 t storage.' },
  machineShed: { type: 'machineShed', kind: 'building', name: 'Machine shed', price: 160_000, size: [30, 16], storage: 0, houses: 0, machineSlots: 6, manureStore: 0, roof: '#6d7a85', description: 'Room for 6 more machines.' },
  cowshed: { type: 'cowshed', kind: 'building', name: 'Cowshed', price: 650_000, size: [48, 26], storage: 60, houses: 80, machineSlots: 0, manureStore: 800, roof: '#9e9a8f', description: 'Houses 80 cattle all year round. Its slurry store holds 800 t of manure.' },
  henhouse: { type: 'henhouse', kind: 'building', name: 'Henhouse', price: 380_000, size: [40, 14], storage: 0, houses: 1200, machineSlots: 0, manureStore: 120, roof: '#7d8b6a', description: 'Houses 1,200 laying hens. Their rich manure goes in the store.' },
  pigsty: { type: 'pigsty', kind: 'building', name: 'Pigsty', price: 480_000, size: [42, 18], storage: 0, houses: 250, machineSlots: 0, manureStore: 600, roof: '#a8a294', description: 'Houses 250 pigs. Its slurry store holds 600 t of manure.' },
  trough: { type: 'trough', kind: 'water', name: 'Water trough', price: 6_000, size: [4, 2], storage: 0, houses: 0, machineSlots: 0, manureStore: 0, water: 20, movable: true, roof: '#9aa3a8', description: 'Water for 20 cows (or 110 sheep) on its field. Fine on leased land too.' },
  pond: { type: 'pond', kind: 'water', name: 'Dug pond', price: 60_000, size: [20, 14], storage: 0, houses: 0, machineSlots: 0, manureStore: 0, water: 150, movable: false, roof: '#3f6f86', description: 'Water for 150 cows on its field, and room for frogs and dragonflies.' },
};

/** The building types of one kind, in table order. */
export function buildingsOfKind(kind: BuildingKind): BuildingType[] {
  return (Object.keys(BUILDINGS) as BuildingType[]).filter((t) => BUILDINGS[t].kind === kind);
}

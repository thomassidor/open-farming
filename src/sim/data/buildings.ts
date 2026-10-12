// Farm buildings.

export type BuildingType = 'farmhouse' | 'barn' | 'silo' | 'machineShed' | 'cowshed' | 'pigsty' | 'henhouse';

export interface BuildingDef {
  type: BuildingType;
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
  roof: string;
  description: string;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  farmhouse: { type: 'farmhouse', name: 'Farmhouse', price: 0, size: [22, 12], storage: 120, houses: 0, machineSlots: 3, manureStore: 50, roof: '#b5503c', description: 'Your home. Small yard storage and room for 3 machines.' },
  barn: { type: 'barn', name: 'Barn', price: 280_000, size: [34, 20], storage: 450, houses: 120, machineSlots: 0, manureStore: 150, roof: '#8a3b2e', description: '+450 t storage. Can winter-house up to 120 sheep.' },
  silo: { type: 'silo', name: 'Grain silo', price: 210_000, size: [14, 14], storage: 900, houses: 0, machineSlots: 0, manureStore: 0, roof: '#c9ccd1', description: '+900 t storage.' },
  machineShed: { type: 'machineShed', name: 'Machine shed', price: 160_000, size: [30, 16], storage: 0, houses: 0, machineSlots: 6, manureStore: 0, roof: '#6d7a85', description: 'Room for 6 more machines.' },
  cowshed: { type: 'cowshed', name: 'Cowshed', price: 650_000, size: [48, 26], storage: 60, houses: 80, machineSlots: 0, manureStore: 800, roof: '#9e9a8f', description: 'Houses 80 cattle all year round. Its slurry store holds 800 t of manure.' },
  henhouse: { type: 'henhouse', name: 'Henhouse', price: 380_000, size: [40, 14], storage: 0, houses: 1200, machineSlots: 0, manureStore: 120, roof: '#7d8b6a', description: 'Houses 1,200 laying hens. Their rich manure goes in the store.' },
  pigsty: { type: 'pigsty', name: 'Pigsty', price: 480_000, size: [42, 18], storage: 0, houses: 250, machineSlots: 0, manureStore: 600, roof: '#a8a294', description: 'Houses 250 pigs. Its slurry store holds 600 t of manure.' },
};

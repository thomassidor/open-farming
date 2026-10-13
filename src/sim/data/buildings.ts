// Farm buildings, and the water points animals out on a field drink from.

export type BuildingType =
  | 'farmhouse'
  | 'barn'
  | 'silo'
  | 'machineShed'
  | 'cowshed'
  | 'pigsty'
  | 'henhouse'
  | 'trough'
  | 'pond'
  | 'hayloft'
  | 'workshop'
  | 'farmShop'
  | 'farmhand'
  | 'well'
  | 'fuelTank';

/**
 * What a building is: a real `building` (lit at night, listed in the Build panel); a `wing` of the
 * farmhouse, built onto one of its sides around the courtyard (`WING_SLOTS`) and moving with it;
 * or a `water` point for animals on a field, which may stand on leased land and is cheap to move.
 */
export type BuildingKind = 'building' | 'wing' | 'water';

/** The sides of the farmhouse's courtyard a wing can be built on. */
export type WingSide = 'left' | 'right' | 'back';
export const WING_SIDES: WingSide[] = ['left', 'right', 'back'];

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
  /** Troughs: days a full one lasts with its `water` animal units drinking from it, before it needs refilling. */
  lasts?: number;
  /** A well: keeps the troughs on its field full. */
  supplies?: boolean;
  /** Litres of diesel its tank holds (see `fuel.ts`). */
  fuel?: number;
  /** No longer built; ones already standing keep working. */
  retired?: boolean;
  roof: string;
  description: string;
}

/** Every wing of the farmhouse has this footprint (metres), so it fits any side of the courtyard. */
export const WING_SIZE: [number, number] = [34, 10];

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  farmhouse: { type: 'farmhouse', kind: 'building', name: 'Farmhouse', price: 0, size: [22, 12], storage: 120, houses: 0, machineSlots: 3, manureStore: 50, fuel: 1_500, roof: '#b5503c', description: 'Your home. Small yard storage, room for 3 machines and a 1,500 L diesel tank.' },
  barn: { type: 'barn', kind: 'building', name: 'Barn', price: 280_000, size: [34, 20], storage: 450, houses: 120, machineSlots: 0, manureStore: 150, roof: '#8a3b2e', description: '+450 t storage. Can winter-house up to 120 sheep.' },
  silo: { type: 'silo', kind: 'building', name: 'Grain silo', price: 210_000, size: [14, 14], storage: 900, houses: 0, machineSlots: 0, manureStore: 0, roof: '#c9ccd1', description: '+900 t storage.' },
  machineShed: { type: 'machineShed', kind: 'building', name: 'Machine shed', price: 160_000, size: [30, 16], storage: 0, houses: 0, machineSlots: 6, manureStore: 0, roof: '#6d7a85', description: 'Room for 6 more machines.' },
  cowshed: { type: 'cowshed', kind: 'building', name: 'Cowshed', price: 650_000, size: [48, 26], storage: 60, houses: 80, machineSlots: 0, manureStore: 800, roof: '#9e9a8f', description: 'Houses 80 cattle all year round. Its slurry store holds 800 t of manure.' },
  henhouse: { type: 'henhouse', kind: 'building', name: 'Henhouse', price: 380_000, size: [40, 14], storage: 0, houses: 1200, machineSlots: 0, manureStore: 120, roof: '#7d8b6a', description: 'Houses 1,200 laying hens. Their rich manure goes in the store.' },
  pigsty: { type: 'pigsty', kind: 'building', name: 'Pigsty', price: 480_000, size: [42, 18], storage: 0, houses: 250, machineSlots: 0, manureStore: 600, roof: '#a8a294', description: 'Houses 250 pigs. Its slurry store holds 600 t of manure.' },
  trough: { type: 'trough', kind: 'water', name: 'Water trough', price: 6_000, size: [4, 2], storage: 0, houses: 0, machineSlots: 0, manureStore: 0, water: 20, lasts: 21, movable: true, roof: '#9aa3a8', description: 'Water for 20 cows (or 110 sheep) on its field for about three weeks; refill it with a water tank. Fine on leased land too.' },
  hayloft: { type: 'hayloft', kind: 'wing', name: 'Hayloft', price: 150_000, size: WING_SIZE, storage: 300, houses: 0, machineSlots: 0, manureStore: 0, roof: '#a0452f', description: 'A wing of the farmstead with +300 t storage, cheaper than a barn.' },
  workshop: { type: 'workshop', kind: 'wing', name: 'Workshop', price: 180_000, size: WING_SIZE, storage: 0, houses: 0, machineSlots: 1, manureStore: 0, roof: '#7a6a5c', description: 'Service your machines for less, and mend a breakdown in half the time with no mechanic to call out.' },
  farmShop: { type: 'farmShop', kind: 'wing', name: 'Farm shop', price: 140_000, size: WING_SIZE, storage: 0, houses: 0, machineSlots: 0, manureStore: 0, roof: '#b86a3c', description: 'Sell eggs, honey and potatoes at the gate, for more than the packer or the merchant pays.' },
  farmhand: { type: 'farmhand', kind: 'wing', name: "Farmhand's flat", price: 220_000, size: WING_SIZE, storage: 0, houses: 0, machineSlots: 0, manureStore: 0, roof: '#9b4b3a', description: 'A farmhand lives in: your own machines work two hours longer each day, for a monthly wage.' },
  pond: { type: 'pond', kind: 'water', name: 'Dug pond', price: 60_000, size: [20, 14], storage: 0, houses: 0, machineSlots: 0, manureStore: 0, water: 150, movable: false, retired: true, roof: '#3f6f86', description: 'Water for 150 cows on its field, and room for frogs and dragonflies.' },
  fuelTank: { type: 'fuelTank', kind: 'building', name: 'Diesel tank', price: 60_000, size: [9, 4], storage: 0, houses: 0, machineSlots: 0, manureStore: 0, fuel: 10_000, roof: '#7f9a7a', description: '+10,000 L of diesel. Fill up when the price is low.' },
  well: { type: 'well', kind: 'water', name: 'Well', price: 45_000, size: [3, 3], storage: 0, houses: 0, machineSlots: 0, manureStore: 0, water: 0, supplies: true, movable: false, roof: '#6f7f86', description: 'A drilled well and pump that keep the troughs on its field full. Fine on leased land too.' },
};

/** The building types of one kind, in table order. */
export function buildingsOfKind(kind: BuildingKind): BuildingType[] {
  return (Object.keys(BUILDINGS) as BuildingType[]).filter((t) => BUILDINGS[t].kind === kind);
}

/**
 * The farmstead around the courtyard, in metres in the farmhouse's own frame (x along the house,
 * y away from it into the courtyard, turned with the house). The courtyard lies in front of the
 * house; the wings stand on its left and right sides and across its far end, so the house and
 * three wings make a four-winged farm (firelænget gård). Every wing has the same footprint.
 */
export const COURTYARD = { x: 0, y: 17, w: 22, h: 22 };
export const WING_SLOTS: Record<WingSide, { x: number; y: number; turn: number }> = {
  left: { x: -16, y: 11, turn: 90 },
  right: { x: 16, y: 11, turn: 90 },
  back: { x: 0, y: 33, turn: 0 },
};

/**
 * The gravel yard round the farmstead: it reaches `margin` metres past the house, its courtyard
 * and the sides kept for wings, with rounded corners, and its edge wanders by up to `wobble`
 * metres so it looks laid by hand (drawn by `geo/farmstead.yardOutline`).
 */
export const YARD = { margin: 6, wobble: 1.2 };

/** The box (metres, in the farmhouse's frame) round the house, its courtyard and the wing sides `slots`. */
export function farmsteadBox(slots: readonly WingSide[] = []): { x0: number; y0: number; x1: number; y1: number } {
  const [hw, hh] = BUILDINGS.farmhouse.size;
  let [x0, y0, x1, y1] = [-hw / 2, -hh / 2, hw / 2, hh / 2];
  const grow = (cx: number, cy: number, w: number, h: number) => {
    [x0, y0, x1, y1] = [Math.min(x0, cx - w / 2), Math.min(y0, cy - h / 2), Math.max(x1, cx + w / 2), Math.max(y1, cy + h / 2)];
  };
  grow(COURTYARD.x, COURTYARD.y, COURTYARD.w, COURTYARD.h);
  for (const side of slots) {
    const s = WING_SLOTS[side];
    const turned = s.turn % 180 !== 0;
    grow(s.x, s.y, turned ? WING_SIZE[1] : WING_SIZE[0], turned ? WING_SIZE[0] : WING_SIZE[1]);
  }
  return { x0, y0, x1, y1 };
}

/** Square metres the farmstead's yard takes: its box grown by `YARD.margin`, with rounded corners. */
export function yardArea(slots: readonly WingSide[] = []): number {
  const b = farmsteadBox(slots);
  const m = YARD.margin;
  return (b.x1 - b.x0 + 2 * m) * (b.y1 - b.y0 + 2 * m) - (4 - Math.PI) * m * m;
}

/** What the farmstead's wings do: see `farmstead.ts`. */
export const FARMSTEAD = {
  /** Workshop: a service costs this share of the usual, and a breakdown takes this share of the time, with no call-out. */
  workshopRepairShare: 0.6,
  workshopBreakdownShare: 0.5,
  /** Farmhand: extra working hours a day for your own machines, and the monthly wage. */
  extraHours: 2,
  farmhandWage: 8_000,
  /** Farm shop: eggs a day and honey (kg) a year sold at the gate for `premium` × the usual price; potatoes (t) a week at `potatoPremium` × market. */
  shopEggsPerDay: 150,
  shopHoneyKg: 150,
  shopPotatoesPerWeek: 0.4,
  premium: 1.5,
  potatoPremium: 2,
};

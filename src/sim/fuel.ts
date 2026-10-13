// Diesel for the farm's own machines. It is kept in the farm's tanks (the farmhouse's yard tank and
// any diesel tanks built) and bought whenever the player likes, at the day's price; work that finds
// the tank short buys the rest on the spot, for more. Contractors bring their own.
import { BUILDINGS, FUEL, FUEL_PER_HA, ROOT_HARVEST_LITRES, implementFor, isDelivery, type CropId, type JobKind } from './data';
import { addMoney, formatMoney, fuelPrice } from './economy';
import { log, type Farm, type World } from './state';

/** Litres the farm's tanks hold together. */
export function fuelCapacity(farm: Farm): number {
  return farm.buildings.reduce((a, b) => a + (BUILDINGS[b.type].fuel ?? 0), 0);
}

/** Litres a job burns: by the hectare for field work (more with a baler behind), a fixed amount for a delivery. */
export function jobLitres(kind: JobKind, crop: CropId | null | undefined, ha: number, bale = false): number {
  if (isDelivery(kind)) return FUEL.tripLitres;
  const perHa = implementFor(kind, crop ?? undefined) === 'potatoHarvester' ? ROOT_HARVEST_LITRES : FUEL_PER_HA[kind];
  return (perHa + (bale ? FUEL.baleLitres : 0)) * ha;
}

/** Where a job's diesel comes from: the tank first, the rest bought on the spot for `cost`. */
export interface FuelPlan {
  litres: number;
  fromTank: number;
  bought: number;
  cost: number;
}

/** What `litres` of diesel for a job would take from the tank and cost. Changes nothing. */
export function planFuel(w: World, farm: Farm, litres: number): FuelPlan {
  const fromTank = Math.min(Math.max(0, farm.fuel), litres);
  const bought = litres - fromTank > 1e-6 ? litres - fromTank : 0;
  return { litres, fromTank, bought, cost: Math.round(bought * spotPrice(w)) };
}

/** What a litre bought on the spot costs today, when the tank runs short. */
export function spotPrice(w: World): number {
  return Math.round(fuelPrice(w) * FUEL.shortfallFactor * 100) / 100;
}

/** Fill the machines for a job: take what the tank has and pay for the rest. */
export function burnFuel(w: World, farm: Farm, plan: FuelPlan, fieldId?: string) {
  farm.fuel = Math.max(0, farm.fuel - plan.fromTank);
  if (plan.cost <= 0) return;
  addMoney(w, farm, -plan.cost, 'Fuel');
  log(
    w,
    farm,
    `The diesel tank ran short: ${Math.ceil(plan.bought)} L bought on the spot at ${formatLitre(spotPrice(w))}. Fill up in the Machinery panel when the price is good.`,
    'warn',
    fieldId,
  );
}

/** "11,40 kr/L". */
export function formatLitre(p: number): string {
  return `${p.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr/L`;
}

/** Buy `litres` of diesel into the farm's tanks at today's price. */
export function buyFuel(w: World, farm: Farm, litres: number): string | null {
  const l = Math.round(litres);
  if (!(l > 0)) return 'Choose how much diesel to buy.';
  const cap = fuelCapacity(farm);
  if (cap <= 0) return 'Place your farmhouse first: its yard tank holds the diesel.';
  const room = Math.floor(cap - farm.fuel);
  if (room <= 0) return 'The tanks are full.';
  if (l > room) return `The tanks hold only ${room.toLocaleString('da-DK')} L more.`;
  const cost = Math.round(l * fuelPrice(w));
  if (farm.money < cost) return 'Not enough money.';
  addMoney(w, farm, -cost, 'Fuel');
  farm.fuel += l;
  log(w, farm, `${l.toLocaleString('da-DK')} L of diesel delivered at ${formatLitre(fuelPrice(w))} (${formatMoney(cost)}).`, 'money');
  return null;
}

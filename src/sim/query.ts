// Small read-only questions about a farm, asked all over the sim (and by the UI).
import type { Farm, FieldState, Herd } from './state';

/** Hectares farmed, owned and leased. */
export function farmHa(farm: Farm): number {
  return fieldsHa(farm.fields);
}

/** Hectares of a set of fields. */
export function fieldsHa(fields: Record<string, FieldState>): number {
  return Object.values(fields).reduce((a, f) => a + f.ha, 0);
}

/** Animals on the farm, every species counted alike (beehives included). */
export function animalCount(farm: Farm): number {
  return farm.herds.reduce((a, h) => a + h.count, 0);
}

/** Beehives among these herds. */
export function hiveCount(herds: Herd[]): number {
  return herds.reduce((a, h) => a + (h.species === 'bees' ? h.count : 0), 0);
}

/** How a field is named to the player: "f12" is field "#12". */
export function fieldLabel(id: string): string {
  return id.replace(/^f/, '#');
}

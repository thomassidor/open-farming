// Small read-only questions about a farm, asked all over the sim (and by the UI).
import type { FieldState, GameState, Herd } from './state';

/** Hectares farmed, owned and leased. */
export function farmHa(s: GameState): number {
  return fieldsHa(s.fields);
}

/** Hectares of a set of fields: the player's or a neighbour's. */
export function fieldsHa(fields: Record<string, FieldState>): number {
  return Object.values(fields).reduce((a, f) => a + f.ha, 0);
}

/** Animals on the farm, every species counted alike (beehives included). */
export function animalCount(s: GameState): number {
  return s.herds.reduce((a, h) => a + h.count, 0);
}

/** Beehives among these herds. */
export function hiveCount(herds: Herd[]): number {
  return herds.reduce((a, h) => a + (h.species === 'bees' ? h.count : 0), 0);
}

/** How a field is named to the player: "f12" is field "#12". */
export function fieldLabel(id: string): string {
  return id.replace(/^f/, '#');
}

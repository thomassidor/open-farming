// Small read-only questions about a farm, asked all over the sim.
import type { GameState } from './state';

/** Hectares farmed, owned and leased. */
export function farmHa(s: GameState): number {
  return Object.values(s.fields).reduce((a, f) => a + f.ha, 0);
}

/** Animals on the farm, every species counted alike (beehives included). */
export function animalCount(s: GameState): number {
  return s.herds.reduce((a, h) => a + h.count, 0);
}

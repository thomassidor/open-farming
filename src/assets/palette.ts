// Colours shared by the map and the UI.
import type { JobKind } from '../sim/data';

/**
 * Outline colours for other farms' fields, by `Farm.colour`: the computer neighbours use 0–3,
 * other players 4 on (`PLAYER_COLOURS_FROM`). Kept clear of your yellow and leased blue.
 */
export const RIVAL_COLOURS = ['#ff8a7a', '#c7a2ff', '#74e0a8', '#ffad5c', '#ff7fd0', '#9ad94f', '#f2e46b', '#c9a27a'];

/** Colour of the strip left behind by each kind of field work. */
export const WORK_COLOR: Record<JobKind, string> = {
  plow: '#6e4b33',
  sow: '#5a4430',
  harvest: '#cdb47c',
  mow: '#8fbf62',
  spread: '#9a8a6a',
  // A sprayed crop looks freshly glossy; a hoed one shows a little soil between the rows.
  spray: '#4c7d40',
  weed: '#7a6446',
};

/** Body colours: your own tractors are red, contractors' blue; markers for contractors use the blue too. */
export const OWN_COLOUR = '#c8302a';
export const HIRE_COLOUR = '#2f6fb3';
/** Harvesters come in their own colours: green for yours, yellow for the contractor's. */
export const OWN_HARVESTER_COLOUR = '#3c8c3a';
export const HIRE_HARVESTER_COLOUR = '#d0a21e';

/** Body colours for ambient traffic; index matches the `car-<i>` assets. */
export const CAR_BODIES = ['#d8dadc', '#2c2f33', '#a3242a', '#2d5d9f', '#8c9399', '#f1f1ee'];

// Colours shared by the map and the UI.

/** Outline colours for the neighbours' fields, by `Rival.colour`. Kept clear of your yellow and leased blue. */
export const RIVAL_COLOURS = ['#ff8a7a', '#c7a2ff', '#74e0a8', '#ffad5c'];

/** Colour of the strip left behind by each kind of field work. */
export const WORK_COLOR: Record<string, string> = {
  plow: '#6e4b33',
  sow: '#5a4430',
  harvest: '#cdb47c',
  mow: '#8fbf62',
  spread: '#9a8a6a',
};

/** Body colours: your own machines are red, contractors' blue (and a yellow combine). */
export const OWN_COLOUR = '#c8302a';
export const HIRE_COLOUR = '#2f6fb3';

/** Body colours for ambient traffic; index matches the `car-<i>` assets. */
export const CAR_BODIES = ['#d8dadc', '#2c2f33', '#a3242a', '#2d5d9f', '#8c9399', '#f1f1ee'];

/** One release's changes, as a player would notice them. */
export interface ChangelogEntry {
  /** The day it was released, ISO: `2026-10-12`. */
  date: string;
  changes: string[];
}

/**
 * What's new, newest first: one entry per release, written when deploying from what changed since
 * the last one (see docs/development.md#deploying). Brief bullets a player can see, not every change.
 */
export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-10-13',
    changes: [
      'The first release of Homefield Farms.',
      'Farm real fields in five Danish villages, seen from the air, with neighbouring farms working the land around you.',
      'Plough, sow, spray and harvest with contractors or your own machines, and plan your crops years ahead.',
      'Keep cows, pigs, sheep, goats, hens and bees on fenced and watered fields.',
      'Build up your farmstead, plant shelterbelts, and sell at the market or on contract.',
      'Seasons, weather, and day and night on the map, with a farm book of skills to learn and stats to follow how the farm grows.',
    ],
  },
];

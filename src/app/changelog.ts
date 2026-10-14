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
    date: '2026-10-14',
    changes: [
      'The first release of Barley Bay.',
      'Farm real fields around six Danish villages, seen from the air, with neighbouring farms working the land around you.',
      'Name your farm, and take a dinghy out to fish where the fields run down to the sea.',
      'Plough, sow, spray and harvest with contractors or your own machines, and plan your crops years ahead.',
      'Keep cows, pigs, sheep, goats, hens and bees on fenced and watered fields.',
      'Build up your farmstead, plant shelterbelts, and sell at the market or on contract.',
      'Seasons, weather, and day and night on the map, with a farm book of skills to learn and stats to follow how the farm grows.',
    ],
  },
];

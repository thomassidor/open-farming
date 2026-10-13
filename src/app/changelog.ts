/** One day's changes, as a player would notice them. */
export interface ChangelogEntry {
  /** ISO date, `2026-10-12`. */
  date: string;
  changes: string[];
}

/** What's new, newest first. Keep it short: a line per change a player can see. */
export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-10-13',
    changes: [
      'Diesel: your own machines run on the diesel in your yard tank. Fill it up in the Machinery panel when the price is low; if it runs dry, the rest is bought on the spot for more. Learn Fuel store in the farm book to build a 10,000 L diesel tank.',
      'Troughs run dry after about three weeks: refill them with a water tank, or drill a well (new in the farm book) to keep them full. Ponds can no longer be dug.',
      'Animals out in the fields eat feed you cart out to them with a trailer when the grass is short, and pigs and hens all year. Sign a feed contract (new in the farm book) to have a merchant do it for you.',
      'Machines work the fields at their own working speed and width, slower than they drive on the roads, and hitch up in the yard before setting off. Most field work takes a little longer.',
      'The farm book is a longer journey: advanced kinds of farming cost more know-how, and bigger milestones pay more.',
      'The crop plan fills the screen and lets you plan a crop on any free day; a day outside its sowing window or a poor rotation is marked ⚠.',
      'The crop plan shows what is in the ground now in a colour of its own.',
      'The farm book fills the screen, with the skill you pick shown beside the tree.',
      'Shop tiles for machines, buildings and animals have their own Buy, Place or Choose button, so a stray click buys nothing.',
      'Signs on the map show what a field needs: harvest, sow, mow or plough, crop care, low fertility, or animals in need. Turn them on or off in Settings.',
    ],
  },
  {
    date: '2026-10-12',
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

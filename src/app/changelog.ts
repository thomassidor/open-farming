/** One day's changes, as a player would notice them. */
export interface ChangelogEntry {
  /** ISO date, `2026-10-12`. */
  date: string;
  changes: string[];
}

/** What's new, newest first. Keep it short: a line per change a player can see. */
export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-10-12',
    changes: [
      'Learn Farm office in the farm book for a crop plan: drag crops onto your fields on a three-year timeline, see when each is sown and harvested, and be told when to plough and sow.',
      'Open Farming is now Markland Farms, with this About page.',
      'Round maps around each village, and a new start screen for setting up a farm.',
      'Neighbouring farms buy, lease and farm the land around you under the same rules as you.',
      'The game runs in the background, so the map stays smooth at Very fast.',
      'A calm note when a save can’t be opened or written.',
      'Crop fields and pastures are told apart in the Fields list and the field pane: a pasture shows its animals, grass, water and herd health first.',
      'A new Neighbours pane: every farm on one race track and one net-worth chart, and a card per farm with its land, crops, animals, loan and the work under way.',
      'Animals out on a field need water: put up a trough, dig a pond, or graze a field with a natural pond.',
      'Build your farmhouse out into a four-winged farm round a cobbled courtyard: a hayloft, a workshop, a farm shop and a farmhand’s flat.',
      'The farmstead stands in its own gravel yard, carved out of the field, with a gravel driveway to the nearest road.',
      'Plant shelterbelts round your fields: in a few years they shelter the crop, feed the bees and keep pests down.',
      'The start screen shows the aerial map straight away; the fields load when you begin.',
      'The machine, building and animal shops open on what you already own, say why something can’t be bought yet, and show where things go with a Show link to the map.',
    ],
  },
  {
    date: '2026-10-11',
    changes: [
      'The farm book: levels, milestones and skills to learn.',
      'New crops, animals, fertilisers and crop protection.',
      'Redrawn crop textures on the fields.',
    ],
  },
];

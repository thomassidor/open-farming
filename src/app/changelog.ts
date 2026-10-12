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
      'Smoother map and quicker start: cars, machines, animals and night lights take far less work to draw, a game opens faster, and the villages download in about half the time.',
      'Anonymous usage counts help shape the game; turn them off in Settings.',
      'A Farm stats panel: yields by crop and field, your herds and what they give, every year of the farm side by side, and how your yields compare with the district’s.',
      'New game speeds: Calm is slow enough to watch a tractor work a field, about a minute for a middling one, Normal sits between Calm and Fast, and Very fast is gone.',
      'Prices and yields retuned: pigs, sheep and free-range hens earn a fair living rather than a fortune, hay sells for about what barley does, oats and rye suit poorer soil, and machines are cheaper to own and wear more slowly.',
      'The land changes with the seasons: snow lies and thaws in winter, frost whitens the mornings, the woods turn gold in autumn and go bare, and spring is fresh and green. Turn it off in the menu.',
      'Learn Farm office in the farm book for a crop plan: drag crops onto your fields on a three-year timeline, see when each is sown and harvested, and be told when to plough and sow.',
      'Open Farming is now Marklands, with this About page.',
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
      'An encyclopedia of every crop and animal, in the menu, and a card with the essentials when you rest the mouse on a crop to sow or an animal to buy.',
      'Queue field work while your machines are out: it starts by itself when they are free. While a field is ploughed, sowing can be queued to follow.',
      'Choose where your beehives stand: click Move hives and then a spot on their field. Hives are drawn larger and always stay inside their field.',
      'More life on the roads: vans, lorries, milk tankers and yellow buses drive among the cars.',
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

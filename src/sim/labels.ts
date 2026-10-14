// Player-facing words and symbols for things in the sim: pure, display-only helpers that the
// UI reads and the sim's own diary lines share.
import { BLOOM, COMMODITIES, CROPS, LIME, SPECIES, type JobKind, type Species } from './data';
import { DAY } from './calendar';
import { fieldLabel } from './query';
import type { FieldState, Goal, Job, Offer, Temper, Weather, World } from './state';

/** What each kind of field work is called. */
export const JOB_LABEL: Record<JobKind, string> = {
  plow: 'Plough',
  sow: 'Sow',
  harvest: 'Harvest',
  mow: 'Mow',
  spread: 'Spread',
  spray: 'Spray',
  weed: 'Hoe',
  water: 'Water',
  feed: 'Feed',
};

/** "ploughing", "sowing spring barley", … */
export function jobWhat(job: Pick<Job, 'kind' | 'crop'>): string {
  return `${JOB_LABEL[job.kind].toLowerCase()}ing${job.kind === 'sow' && job.crop ? ` ${CROPS[job.crop].name.toLowerCase()}` : ''}`;
}

/** "field #31" */
export function fieldName(fieldId: string): string {
  return `field ${fieldLabel(fieldId)}`;
}

/** "1 dairy cow", "12 sheep": a number of animals of one species, in lower case. */
export function herdLabel(species: Species, count: number): string {
  const sp = SPECIES[species];
  return `${count} ${(count === 1 ? sp.name : sp.plural).toLowerCase()}`;
}

/** How sweet the soil is, from its lime level. */
export function limeLabel(lime: number): string {
  return lime >= LIME.good ? 'Good' : lime > 0.5 ? 'A little sour' : 'Sour';
}

/** How fertile the soil is, from its nitrogen. */
export function fertilityLabel(n: number): string {
  return n > 0.95 ? 'Rich' : n > 0.75 ? 'Good' : n > 0.5 ? 'Fair' : n > 0.25 ? 'Low' : 'Worn out';
}

/** A symbol for the day's weather. */
export const WEATHER_ICON: Record<Weather, string> = {
  sun: '☀️',
  cloud: '⛅',
  rain: '🌧️',
  storm: '⛈️',
  snow: '🌨️',
  frost: '❄️',
};

/** True while a flowering crop (rapeseed, beans, wildflowers) is in bloom. */
export function inBloom(f: FieldState): boolean {
  return f.status === 'growing' && !!f.crop && !!CROPS[f.crop].bloom && f.growth > BLOOM.from && f.growth < BLOOM.to;
}

/** Growth stage label for the UI. */
export function stageLabel(f: FieldState): string {
  switch (f.status) {
    case 'stubble':
      return 'Stubble';
    case 'plowed':
      return 'Ploughed';
    case 'ripe':
      return 'Ripe';
    case 'grass':
      return f.growth > 0.6 ? 'Lush grass' : f.growth > 0.25 ? 'Grass' : 'Short grass';
    case 'growing': {
      const crop = f.crop ? CROPS[f.crop] : null;
      if (crop?.cover) return f.growth < 0.3 ? 'Catch crop, sprouting' : 'Catch crop';
      if (f.growth < 0.1) return 'Sown';
      if (f.growth < 0.35) return 'Sprouting';
      if (inBloom(f)) return 'Flowering';
      if (f.growth < 0.75) return 'Growing';
      return 'Ripening';
    }
  }
}

/** A calm word for a pressure level. */
export function pressureLabel(x: number): string {
  if (x < 0.08) return 'None';
  if (x < 0.25) return 'A few';
  if (x < 0.5) return 'Some';
  return 'Troublesome';
}

/** Readable progress, e.g. "120 / 200 t" or "40 / 60 animals". */
export function goalProgressText(g: Goal): string {
  switch (g.kind) {
    case 'harvest':
      return `${Math.floor(g.progress)} / ${g.target} t`;
    case 'herd':
      return `${g.progress} / ${g.target} animals`;
    case 'land':
      return `${g.progress} / ${g.target} ha`;
    case 'fertility':
      return `${Math.round(g.progress * 100)}% of fields`;
    default:
      return '';
  }
}

/** Player-facing line for an active offer, for the panels. */
export function offerText(w: World, o: Offer): string {
  const days = Math.max(1, Math.ceil((o.until - w.hour) / DAY));
  const left = `${days} day${days > 1 ? 's' : ''} left`;
  switch (o.kind) {
    case 'land':
      return `🏡 Land sells for ${Math.round((o.discount ?? 0) * 100)}% less · ${left}`;
    case 'machines':
      return `🚜 ${Math.round((o.discount ?? 0) * 100)}% off machines · ${left}`;
    case 'buyer':
      return `🤝 ${COMMODITIES[o.commodity!].name}: ${Math.round((o.premium ?? 0) * 100)}% over market · ${left}`;
  }
}

/** How a neighbour's temper is described. */
export const TEMPER_LABEL: Record<Temper, string> = { careful: 'careful', steady: 'steady', bold: 'bold' };

/** What a farm is called on this player's screen: its name, marked "(you)" for their own, or "Your farm" before it has one. */
export function farmLabel(farm: { id: string; name: string; named?: boolean }, me: string): string {
  if (farm.id !== me) return farm.name;
  return farm.named ? `${farm.name} (you)` : 'Your farm';
}

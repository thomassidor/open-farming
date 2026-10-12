import type { JobKind } from './data';
import { WET_SOIL } from './data';
import type { GameState, Weather } from './state';
import { SEASON_MONTHS, inMonths } from './calendar';
import { rand, randn } from './rng';

// Rough Zealand climate: mean temperature and rain chance per month.
const MEAN_TEMP = [1, 1, 3, 7, 12, 15, 18, 17.5, 14, 9.5, 5, 2];
const RAIN_CHANCE = [0.45, 0.38, 0.38, 0.3, 0.3, 0.32, 0.35, 0.38, 0.4, 0.45, 0.5, 0.5];

/** More dry days in a row than this, in summer, is a drought. */
export const DROUGHT_DRY_DAYS = 12;

/** True if a run of `dryDays` dry days is a drought in this month: it slows growth and weakens crops. */
export function isDroughtDay(month: number, dryDays: number): boolean {
  return dryDays > DROUGHT_DRY_DAYS && inMonths(month, SEASON_MONTHS.summer);
}

export function rollWeather(s: GameState, month: number) {
  const temp = Math.round((MEAN_TEMP[month - 1] + randn(s) * 3) * 10) / 10;
  const r = rand(s);
  let kind: Weather;
  if (r < RAIN_CHANCE[month - 1]) {
    if (temp < 0.5) kind = 'snow';
    else kind = rand(s) < 0.1 ? 'storm' : 'rain';
  } else if (temp < -0.5) kind = 'frost';
  else kind = rand(s) < 0.5 ? 'sun' : 'cloud';
  const dryDays = kind === 'rain' || kind === 'storm' || kind === 'snow' ? 0 : s.weather.dryDays + 1;
  s.weather = { kind, temp, dryDays, soilMoisture: nextMoisture(s.weather.soilMoisture ?? 0.5, kind) };
}

/**
 * A simple bucket: the soil drains a fifth of its water a day, rain tops it up and sun dries it.
 * A day of rain rarely stops work; two or three in a row waterlog the ground for a day or so.
 */
export function nextMoisture(m: number, w: Weather): number {
  const add = w === 'storm' ? 0.4 : w === 'rain' ? 0.3 : w === 'snow' ? 0.1 : w === 'sun' ? -0.05 : 0;
  return Math.min(1, Math.max(0, m * 0.8 + add));
}

/** Why field work of this kind can't go on in this weather, or null if it can. */
export function weatherBlock(w: { kind: Weather; soilMoisture: number }, job: JobKind): 'storm' | 'snow' | 'rain' | 'wet' | null {
  if (w.kind === 'storm' || w.kind === 'snow') return w.kind;
  const harvesting = job === 'harvest' || job === 'mow';
  // Spray washes off in the rain, so the sprayer waits for a dry day too.
  if ((harvesting || job === 'spray') && w.kind === 'rain') return 'rain';
  if (w.soilMoisture > (harvesting ? WET_SOIL.harvest : WET_SOIL.work)) return 'wet';
  return null;
}

/** Field work stops in storms and snow and on waterlogged ground; harvest also stops in rain. */
export function canWork(w: { kind: Weather; soilMoisture: number }, job: JobKind): boolean {
  return weatherBlock(w, job) === null;
}

export const WEATHER_ICON: Record<Weather, string> = {
  sun: '☀️',
  cloud: '⛅',
  rain: '🌧️',
  storm: '⛈️',
  snow: '🌨️',
  frost: '❄️',
};

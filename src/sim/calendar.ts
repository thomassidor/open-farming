import type { Window } from './data';

/**
 * The game starts on 1 March of year 1. Every game year has 365 days (laid out like 2027),
 * so the day-of-year sow windows in data/crops.ts mean the same dates every year.
 */
/** Hours in a day. */
export const DAY = 24;

const START_DAY = 59; // days from 1 January to 1 March
const START_WEEKDAY = 1; // 1 March 2027 was a Monday
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface GameDate {
  year: number; // 1-based game year
  month: number; // 1-12
  day: number;
  hour: number;
  weekday: string;
  dayOfYear: number; // 1-365
}

/** Month and day of month for a day of the year (1-365). */
function monthDay(doy: number): [month: number, day: number] {
  let d = doy;
  let m = 0;
  while (m < 11 && d > MONTH_DAYS[m]) d -= MONTH_DAYS[m++];
  return [m + 1, d];
}

export function toDate(hour: number): GameDate {
  const h = Math.floor(hour);
  const days = Math.floor(h / 24);
  const fromJan1 = START_DAY + days;
  const doy = (fromJan1 % 365) + 1;
  const [month, day] = monthDay(doy);
  return {
    year: Math.floor(fromJan1 / 365) + 1,
    month,
    day,
    hour: h - days * 24,
    weekday: WEEKDAYS[(START_WEEKDAY + days) % 7],
    dayOfYear: doy,
  };
}

export function formatDate(hour: number, withTime = true): string {
  const d = toDate(hour);
  const base = `${d.weekday} ${d.day} ${MONTHS[d.month - 1]}, Year ${d.year}`;
  return withTime ? `${base} · ${String(d.hour).padStart(2, '0')}:00` : base;
}

export function formatShortDate(hour: number): string {
  const d = toDate(hour);
  return `${d.day} ${MONTHS_SHORT[d.month - 1]} Y${d.year}`;
}

/** Months since January of year 1, so finance buckets sort and subtract as plain numbers. */
export function monthIndex(hour: number): number {
  const d = toDate(hour);
  return (d.year - 1) * 12 + d.month - 1;
}

/** The hour 1 January of a game year starts (negative for year 1, which starts in March). */
export function yearStartHour(year: number): number {
  return ((year - 1) * 365 - START_DAY) * 24;
}

/** The hour day `day` (1-365) of a game year starts. */
export function dayHour(year: number, day: number): number {
  return yearStartHour(year) + (day - 1) * DAY;
}

/** "Mar", or "Mar Y2" with the year. */
export function formatMonth(index: number, withYear = false): string {
  const m = MONTHS_SHORT[index % 12];
  return withYear ? `${m} Y${Math.floor(index / 12) + 1}` : m;
}

export function monthName(m: number): string {
  return MONTHS[m - 1];
}

export function inWindow(doy: number, w: Window): boolean {
  return w.from <= w.to ? doy >= w.from && doy <= w.to : doy >= w.from || doy <= w.to;
}

/** "1 Sep – 31 Oct" */
export function formatWindow(w: Window): string {
  const f = (doy: number) => {
    const [m, d] = monthDay(doy);
    return `${d} ${MONTHS_SHORT[m - 1]}`;
  };
  return `${f(w.from)} – ${f(w.to)}`;
}

/** A span of months, inclusive; one with `from` after `to` wraps the new year. */
export interface MonthRange {
  from: number;
  to: number;
}

/** True if `month` (1-12) falls in the range. */
export function inMonths(month: number, r: MonthRange): boolean {
  return r.from <= r.to ? month >= r.from && month <= r.to : month >= r.from || month <= r.to;
}

/**
 * The farming year's named stretches of months. They overlap on purpose: each rule uses the one
 * that fits it, so check which before reusing one.
 */
export const SEASON_MONTHS = {
  /** November to February: crops barely grow. */
  dormant: { from: 11, to: 2 },
  /** November to March: no grass to speak of, and dairy animals want a roof over their heads. */
  housing: { from: 11, to: 3 },
  /** April to October: grass grows back after grazing and mowing. */
  grassGrowth: { from: 4, to: 10 },
  /** May to August: a long dry spell is a drought, and disease spreads on damp days. */
  summer: { from: 5, to: 8 },
  /** May to July: insects break out in warm weather, and bees forage. */
  earlySummer: { from: 5, to: 7 },
  /** November to March: bare-root hedge plants go in while they are dormant. */
  hedgePlanting: { from: 11, to: 3 },
  /** April to October: Danish summer time, approximated by month. */
  summerTime: { from: 4, to: 10 },
} satisfies Record<string, MonthRange>;

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export function season(month: number): Season {
  if (month <= 2 || month === 12) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}

export const WORK_START = 6;
export const WORK_END = 20;
export function isWorkHour(h: number, end = WORK_END) {
  return h >= WORK_START && h < end;
}

/**
 * Sun height above the horizon in degrees at a game hour and latitude. Game hours are local
 * Danish clock time, so solar noon is about 12:12 in winter and 13:12 in summer time.
 */
export function sunElevation(hour: number, lat: number, lon = 11.9): number {
  const d = toDate(hour);
  const clock = d.hour + (hour - Math.floor(hour));
  const summerTime = inMonths(d.month, SEASON_MONTHS.summerTime);
  // equation of time: the sun runs up to ~16 minutes early or late over the year
  const b = (2 * Math.PI * (d.dayOfYear - 81)) / 364;
  const eotMin = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const solarNoon = 12 + (15 - lon) / 15 - eotMin / 60 + (summerTime ? 1 : 0);
  const decl = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + d.dayOfYear)) / 365);
  const ha = ((clock - solarNoon) * 15 * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  return (Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha)) * 180) / Math.PI;
}

/** How dark it is, 0 (day) to 1 (night): fades from sunset through civil twilight. */
export function darkness(hour: number, lat: number, lon?: number): number {
  const t = Math.min(1, Math.max(0, (2 - sunElevation(hour, lat, lon)) / 9)); // +2° → 0, −7° → 1
  return t * t * (3 - 2 * t);
}

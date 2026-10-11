// Yearly goals: three gentle objectives each calendar year (the first set when the farm starts),
// sized to the farm, each paid out as a small grant when met. Years match the Finance ledger.
import { CROPS, SPECIES, type CropId, type Species } from './data';
import { addMoney, formatMoney } from './economy';
import { rand } from './rng';
import { earnKnowHow, hasPerk, isUnlocked } from './progress';
import { log, nextId, type GameState, type Goal } from './state';

type Kind = Goal['kind'];
const BREAK_CROPS: CropId[] = ['winterRapeseed', 'fieldBeans', 'potatoes', 'sugarBeet', 'grass'];
/** Fertility the UI calls "good". */
const GOOD_FERTILITY = 0.75;

function farmHa(s: GameState): number {
  return Object.values(s.fields).reduce((a, f) => a + f.ha, 0);
}

function animalCount(s: GameState): number {
  return s.herds.reduce((a, h) => a + h.count, 0);
}

const round = (v: number, to: number) => Math.max(to, Math.round(v / to) * to);

/** Build one goal of a kind for this farm, or null if it doesn't fit the farm right now. */
function makeGoal(s: GameState, kind: Kind): Omit<Goal, 'id' | 'progress' | 'done'> | null {
  const ha = farmHa(s);
  switch (kind) {
    case 'harvest': {
      const target = round(ha * 4, 10);
      return { kind, target, reward: round(target * 120, 5_000), text: `Bring in ${target} t of harvest` };
    }
    case 'breakCrop':
      return { kind, target: 1, reward: 20_000, text: 'Sow a break crop: rapeseed, beans, roots or grass' };
    case 'catchCrop':
      return { kind, target: 1, reward: 15_000, text: 'Sow a catch crop after harvest' };
    case 'fertility':
      // Only worth setting when some field needs it, or it would pay out on day one.
      if (Object.values(s.fields).every((f) => f.nitrogen >= GOOD_FERTILITY)) return null;
      return { kind, target: 1, reward: 25_000, text: 'Bring every field to good fertility' };
    case 'contract':
      if (!hasPerk(s, 'contracts')) return null;
      return { kind, target: 1, reward: 20_000, text: 'Fulfil a forward contract' };
    case 'profit':
      return { kind, target: 1, reward: 40_000, text: 'End the year with a profit' };
    case 'herd': {
      const now = animalCount(s);
      if (!(Object.keys(SPECIES) as Species[]).some((sp) => isUnlocked(s, 'species', sp))) return null;
      if (now === 0) return { kind, target: 10, reward: 15_000, text: 'Keep a herd of at least 10 animals' };
      const target = round(now * 1.5, 10);
      return { kind, target, reward: 30_000, text: `Grow your herds to ${target} animals` };
    }
    case 'land': {
      const target = Math.ceil(ha * 1.4 + 3);
      return { kind, target, reward: 30_000, text: `Farm ${target} ha of land` };
    }
  }
}

const KINDS: Kind[] = ['harvest', 'breakCrop', 'catchCrop', 'fertility', 'contract', 'profit', 'herd', 'land'];

/** Pick three different goals for the coming farm year. */
export function rollGoals(s: GameState) {
  const pool = [...KINDS];
  s.goals = [];
  while (s.goals.length < 3 && pool.length) {
    const kind = pool.splice(Math.floor(rand(s) * pool.length), 1)[0];
    const g = makeGoal(s, kind);
    if (g) s.goals.push({ ...g, id: nextId(s, 'g'), progress: 0, done: false });
  }
  log(s, `New goals for the year: ${s.goals.map((g) => g.text.toLowerCase()).join('; ')}.`, 'reminder');
}

function complete(s: GameState, g: Goal) {
  if (g.done) return;
  g.done = true;
  g.progress = g.target;
  addMoney(s, g.reward, 'Grants');
  log(s, `Goal met: ${g.text.toLowerCase()}. A grant of ${formatMoney(g.reward)} is paid out, and +1 know-how.`, 'good');
  earnKnowHow(s, 1);
}

/** Report something that happened, for goals that count events. */
export function goalEvent(s: GameState, e: { kind: 'harvest'; tonnes: number } | { kind: 'sow'; crop: CropId } | { kind: 'contract' }) {
  for (const g of s.goals ?? []) {
    if (g.done) continue;
    if (e.kind === 'harvest' && g.kind === 'harvest') {
      g.progress += e.tonnes;
      if (g.progress >= g.target) complete(s, g);
    } else if (e.kind === 'sow' && g.kind === 'breakCrop' && BREAK_CROPS.includes(e.crop)) complete(s, g);
    else if (e.kind === 'sow' && g.kind === 'catchCrop' && CROPS[e.crop].cover) complete(s, g);
    else if (e.kind === 'contract' && g.kind === 'contract') complete(s, g);
  }
}

/** Once a day: goals about the state of the farm. */
export function checkGoals(s: GameState) {
  for (const g of s.goals) {
    if (g.done) continue;
    if (g.kind === 'fertility') {
      const fields = Object.values(s.fields);
      g.progress = fields.filter((f) => f.nitrogen >= GOOD_FERTILITY).length / Math.max(1, fields.length);
      if (fields.length && g.progress >= 1) complete(s, g);
    } else if (g.kind === 'herd') {
      g.progress = animalCount(s);
      if (g.progress >= g.target) complete(s, g);
    } else if (g.kind === 'land') {
      g.progress = Math.floor(farmHa(s));
      if (farmHa(s) >= g.target) complete(s, g);
    }
  }
}

/** Last year's result, as the Finance panel shows it (without loans, starting capital and the home field). */
export function yearResult(s: GameState, year: number): number {
  return Object.entries(s.ledger[year] ?? {})
    .filter(([k]) => k !== 'Loan' && k !== 'Starting capital' && k !== 'Home field')
    .reduce((a, [, v]) => a + v, 0);
}

/** On 1 January: settle the profit goal, sum up the year, and set new goals. */
export function newGoalYear(s: GameState, endedYear: number) {
  const profit = s.goals.find((g) => g.kind === 'profit' && !g.done);
  if (profit && yearResult(s, endedYear) > 0) complete(s, profit);
  if (s.goals.length) {
    const met = s.goals.filter((g) => g.done).length;
    if (met === s.goals.length) s.flags.allGoals = true;
    log(s, `Year ${endedYear} is over: you met ${met} of ${s.goals.length} goals.`, met === s.goals.length ? 'good' : 'info');
  }
  rollGoals(s);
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

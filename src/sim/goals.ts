// Yearly goals: three gentle objectives each calendar year (the first set when the farm starts),
// sized to the farm, each paid out as a small grant when met. Years match the Finance ledger.
import { CROPS, SPECIES, type CropId, type Species } from './data';
import { isBreakCrop } from './crops';
import { addMoney, formatMoney } from './economy';
import { yearResult } from './finance';
import { farmRand } from './rng';
import { earnKnowHow, hasPerk, isUnlocked } from './progress';
import { animalCount, farmHa } from './query';
import { log, nextId, type Farm, type Goal, type World } from './state';

type Kind = Goal['kind'];
/** Fertility the UI calls "good". */
const GOOD_FERTILITY = 0.75;

const round = (v: number, to: number) => Math.max(to, Math.round(v / to) * to);

/** Build one goal of a kind for this farm, or null if it doesn't fit the farm right now. */
function makeGoal(farm: Farm, kind: Kind): Omit<Goal, 'id' | 'progress' | 'done'> | null {
  const ha = farmHa(farm);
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
      if (Object.values(farm.fields).every((f) => f.nitrogen >= GOOD_FERTILITY)) return null;
      return { kind, target: 1, reward: 25_000, text: 'Bring every field to good fertility' };
    case 'contract':
      if (!hasPerk(farm, 'contracts')) return null;
      return { kind, target: 1, reward: 20_000, text: 'Fulfil a forward contract' };
    case 'profit':
      return { kind, target: 1, reward: 40_000, text: 'End the year with a profit' };
    case 'herd': {
      const now = animalCount(farm);
      if (!(Object.keys(SPECIES) as Species[]).some((sp) => isUnlocked(farm, 'species', sp))) return null;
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
export function rollGoals(w: World, farm: Farm) {
  const pool = [...KINDS];
  farm.goals = [];
  while (farm.goals.length < 3 && pool.length) {
    const kind = pool.splice(Math.floor(farmRand(farm) * pool.length), 1)[0];
    const g = makeGoal(farm, kind);
    if (g) farm.goals.push({ ...g, id: nextId(farm, 'g'), progress: 0, done: false });
  }
  log(w, farm, `New goals for the year: ${farm.goals.map((g) => g.text.toLowerCase()).join('; ')}.`, 'reminder');
}

function complete(w: World, farm: Farm, g: Goal) {
  if (g.done) return;
  g.done = true;
  g.progress = g.target;
  addMoney(w, farm, g.reward, 'Grants');
  log(w, farm, `Goal met: ${g.text.toLowerCase()}. A grant of ${formatMoney(g.reward)} is paid out, and +1 know-how.`, 'good');
  earnKnowHow(w, farm, 1);
}

/** Report something that happened, for goals that count events. */
export function goalEvent(w: World, farm: Farm, e: { kind: 'harvest'; tonnes: number } | { kind: 'sow'; crop: CropId } | { kind: 'contract' }) {
  for (const g of farm.goals ?? []) {
    if (g.done) continue;
    if (e.kind === 'harvest' && g.kind === 'harvest') {
      g.progress += e.tonnes;
      if (g.progress >= g.target) complete(w, farm, g);
    } else if (e.kind === 'sow' && g.kind === 'breakCrop' && isBreakCrop(e.crop)) complete(w, farm, g);
    else if (e.kind === 'sow' && g.kind === 'catchCrop' && CROPS[e.crop].cover) complete(w, farm, g);
    else if (e.kind === 'contract' && g.kind === 'contract') complete(w, farm, g);
  }
}

/** Once a day: goals about the state of the farm. */
export function checkGoals(w: World, farm: Farm) {
  for (const g of farm.goals) {
    if (g.done) continue;
    if (g.kind === 'fertility') {
      const fields = Object.values(farm.fields);
      g.progress = fields.filter((f) => f.nitrogen >= GOOD_FERTILITY).length / Math.max(1, fields.length);
      if (fields.length && g.progress >= 1) complete(w, farm, g);
    } else if (g.kind === 'herd') {
      g.progress = animalCount(farm);
      if (g.progress >= g.target) complete(w, farm, g);
    } else if (g.kind === 'land') {
      g.progress = Math.floor(farmHa(farm));
      if (farmHa(farm) >= g.target) complete(w, farm, g);
    }
  }
}

/** On 1 January: settle the profit goal, sum up the year, and set new goals. */
export function newGoalYear(w: World, farm: Farm, endedYear: number) {
  const profit = farm.goals.find((g) => g.kind === 'profit' && !g.done);
  if (profit && yearResult(farm, endedYear) > 0) complete(w, farm, profit);
  if (farm.goals.length) {
    const met = farm.goals.filter((g) => g.done).length;
    if (met === farm.goals.length) farm.flags.allGoals = true;
    log(w, farm, `Year ${endedYear} is over: you met ${met} of ${farm.goals.length} goals.`, met === farm.goals.length ? 'good' : 'info');
  }
  rollGoals(w, farm);
}

export { goalProgressText } from './labels';

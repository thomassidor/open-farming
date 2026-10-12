import { formatWindow, inWindow, toDate, type GameDate } from './calendar';
import { CROPS } from './data';
import { dailyAnimals } from './animals';
import { dailyCrops } from './crops';
import { dailyPressure } from './protection';
import { farmShopDay, payWages } from './farmstead';
import { monthlyBills, payAreaSupport, samplePrices, updateMarket } from './economy';
import { CONTRACT_DUE, dailyContracts, offerContracts } from './contracts';
import { checkGoals, newGoalYear } from './goals';
import { dailyEvents } from './events';
import { hourlyJobs, startQueued } from './jobs';
import { checkMilestones } from './progress';
import { planNotices } from './planning';
import { sampleFinance } from './finance';
import { sampleStats } from './stats';
import { fieldLabel } from './query';
import { farmIds, isNpc, log, type Farm, type GameState, type World } from './state';
import { rollWeather } from './weather';
import { checkRace, dailyNeighbour, monthlyNeighbour } from './rivals';

/**
 * Advance the game by one in-game hour. At midnight the world moves first (weather, market), then
 * every farm takes its day in a stable order (sorted farm ids): players' farms the full farm sim,
 * neighbours their controller. Each farm draws only on its own random stream, so the order of
 * farms changes nothing but the order of their diary entries.
 */
export function tickHour(s: GameState) {
  const w = s.world;
  w.hour++;
  const d = toDate(w.hour);
  const ids = farmIds(s);
  if (d.hour === 0) {
    rollWeather(w, d.month);
    updateMarket(w);
    const weekly = Math.floor(w.hour / 24) % 7 === 0;
    if (weekly) samplePrices(w);
    for (const id of ids) {
      const farm = s.farms[id];
      if (isNpc(farm)) dailyNeighbour(w, farm, d);
      else playerDay(w, farm, d);
      if (weekly) sampleFinance(w, farm);
      if (d.day === 1) sampleStats(w, farm);
      if (isNpc(farm)) {
        if (d.day === 1) monthlyNeighbour(s, farm, d);
      } else {
        if (d.day === 1) playerMonth(w, farm, d);
        checkGoals(w, farm);
      }
    }
    checkRace(s);
  }
  for (const id of ids) {
    const farm = s.farms[id];
    if (isNpc(farm)) continue;
    if (d.hour === 6) {
      sowReminders(w, farm, d.dayOfYear);
      planNotices(w, farm);
    }
    hourlyJobs(w, farm);
    startQueued(w, farm);
    checkMilestones(w, farm);
  }
}

/** A player's farm at midnight: crops, pests, animals, contracts and events. */
function playerDay(w: World, farm: Farm, d: GameDate) {
  dailyCrops(w, farm, d);
  dailyPressure(w, farm, d);
  dailyAnimals(w, farm, d);
  farmShopDay(w, farm, d);
  dailyContracts(w, farm);
  dailyEvents(w, farm);
}

/** A player's farm on the 1st of the month: bills, and the new year's goals, contract offers and area payment. */
function playerMonth(w: World, farm: Farm, d: GameDate) {
  monthlyBills(w, farm);
  payWages(w, farm);
  if (d.month === 1) {
    log(w, farm, `Happy new year! Welcome to year ${d.year}.`, 'good');
    newGoalYear(w, farm, d.year - 1);
  }
  if (d.month === 3) offerContracts(w, farm, CONTRACT_DUE.spring);
  if (d.month === 9) offerContracts(w, farm, CONTRACT_DUE.autumn);
  if (d.month === 12) payAreaSupport(w, farm);
}

/** In the morning, let the player know when a crop they are waiting for can be sown. */
function sowReminders(w: World, farm: Farm, dayOfYear: number) {
  farm.reminders = farm.reminders.filter((r) => {
    if (!farm.fields[r.fieldId]) return false; // the field was sold or handed back
    const c = CROPS[r.crop];
    if (!inWindow(dayOfYear, c.sowWindow)) return true;
    log(w, farm, `Time to sow ${c.name.toLowerCase()} on field ${fieldLabel(r.fieldId)}. Sow ${formatWindow(c.sowWindow)}.`, 'reminder', r.fieldId);
    return false;
  });
}

export function tickHours(s: GameState, n: number) {
  for (let i = 0; i < n; i++) tickHour(s);
}

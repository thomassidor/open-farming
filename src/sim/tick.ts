import { formatWindow, inWindow, toDate } from './calendar';
import { CROPS } from './data';
import { dailyAnimals } from './animals';
import { dailyCrops } from './crops';
import { dailyPressure } from './protection';
import { monthlyBills, payAreaSupport, samplePrices, updateMarket } from './economy';
import { CONTRACT_DUE, dailyContracts, offerContracts } from './contracts';
import { checkGoals, newGoalYear } from './goals';
import { dailyEvents } from './events';
import { hourlyJobs } from './jobs';
import { checkMilestones } from './progress';
import { sampleFinance } from './finance';
import { fieldLabel } from './query';
import { log, type GameState } from './state';
import { rollWeather } from './weather';
import { dailyRivals, monthlyRivals } from './rivals';

/** Advance the world by one in-game hour. */
export function tickHour(s: GameState) {
  s.hour++;
  const d = toDate(s.hour);
  if (d.hour === 0) {
    rollWeather(s, d.month);
    updateMarket(s);
    dailyCrops(s, d);
    dailyPressure(s, d);
    dailyRivals(s, d);
    dailyAnimals(s, d);
    dailyContracts(s);
    dailyEvents(s);
    if (Math.floor(s.hour / 24) % 7 === 0) {
      samplePrices(s);
      sampleFinance(s);
    }
    if (d.day === 1) {
      monthlyBills(s);
      monthlyRivals(s, d);
      if (d.month === 1) {
        log(s, `Happy new year! Welcome to year ${d.year}.`, 'good');
        newGoalYear(s, d.year - 1);
      }
      if (d.month === 3) offerContracts(s, CONTRACT_DUE.spring);
      if (d.month === 9) offerContracts(s, CONTRACT_DUE.autumn);
      if (d.month === 12) payAreaSupport(s);
    }
    checkGoals(s);
  }
  if (d.hour === 6) sowReminders(s, d.dayOfYear);
  hourlyJobs(s);
  checkMilestones(s);
}

/** In the morning, let the player know when a crop they are waiting for can be sown. */
function sowReminders(s: GameState, dayOfYear: number) {
  s.reminders = s.reminders.filter((r) => {
    if (!s.fields[r.fieldId]) return false; // the field was sold or handed back
    const c = CROPS[r.crop];
    if (!inWindow(dayOfYear, c.sowWindow)) return true;
    log(s, `Time to sow ${c.name.toLowerCase()} on field ${fieldLabel(r.fieldId)}. Sow ${formatWindow(c.sowWindow)}.`, 'reminder', r.fieldId);
    return false;
  });
}

export function tickHours(s: GameState, n: number) {
  for (let i = 0; i < n; i++) tickHour(s);
}

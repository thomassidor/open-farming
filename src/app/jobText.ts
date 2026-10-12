// Player-facing wording for field jobs, shared by the field panel and the map popups.
import { CROPS } from '../sim/data';
import { JOB_LABEL, jobActive } from '../sim/jobs';
import { formatShortDate, isWorkHour, toDate } from '../sim/calendar';
import { weatherBlock } from '../sim/weather';
import { fieldLabel } from '../sim/query';
import type { GameState, Job } from '../sim/state';

/** "ploughing", "sowing spring barley", … */
export function jobWhat(job: Job): string {
  return `${JOB_LABEL[job.kind].toLowerCase()}ing${job.kind === 'sow' && job.crop ? ` ${CROPS[job.crop].name.toLowerCase()}` : ''}`;
}

/** "field #31" */
export function fieldName(fieldId: string): string {
  return `field ${fieldLabel(fieldId)}`;
}

/** Why a job's machines aren't moving right now. */
export function waitingReason(g: GameState, job: Job): string {
  const kind = job.kind;
  if (job.createdHour === g.hour && jobActive(g, kind)) return `Setting off at ${toDate(g.hour + 1).hour}:00.`;
  const at = (h: number) => (toDate(h).dayOfYear === toDate(g.hour).dayOfYear ? `${toDate(h).hour}:00` : `${formatShortDate(h)}, ${toDate(h).hour}:00`);
  if (job.startAfter !== undefined && g.hour < job.startAfter) return `⏳ The contractor is busy elsewhere at this time of year: can start about ${at(job.startAfter)}.`;
  if (job.brokenUntil !== undefined && g.hour < job.brokenUntil) return `🔧 Broken down: back at work about ${at(job.brokenUntil)}.`;
  if (!isWorkHour(toDate(g.hour).hour)) return '⏸ Waiting for morning: field work runs 6:00–20:00.';
  const block = weatherBlock(g.weather, kind);
  if (block === 'rain') return `⏸ Waiting for dry weather: too wet to ${kind === 'mow' ? 'mow' : kind === 'spray' ? 'spray' : 'harvest'}.`;
  if (block === 'wet') return '⏸ The ground is waterlogged. Waiting for it to dry out.';
  return `⏸ Waiting for the ${block === 'snow' ? 'snow' : 'storm'} to pass.`;
}

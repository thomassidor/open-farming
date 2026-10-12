// Difficulty: every penalty knob, per difficulty.

export type Difficulty = 'cozy' | 'hard';

/**
 * Every penalty knob, per difficulty. "Relaxed" (cozy) rewards good planning and forgives neglect;
 * "Challenging" (hard) makes the same mistakes cost two to three times as much.
 */
export interface Tuning {
  name: string;
  description: string;
  /** Yield lost when a crop follows one of its own family. */
  rotationPenalty: number;
  /** Share of milk lost by dairy cows out on pasture in winter without a cowshed or barn on the field. */
  winterMilkLoss: number;
  /** Daily health lost by those cows; recovery from good feeding is +0.01 a day. */
  winterHealthLoss: number;
  /** Share of the contract value charged on tonnes not delivered in time. */
  contractPenalty: number;
  /** Health lost by a small winter crop on each night of hard frost. */
  frostKill: number;
  /** Health lost by a nearly ripe cereal or rapeseed crop flattened in a storm. */
  stormLodging: number;
  /** Machine condition lost per working hour. */
  wearRate: number;
  /** Chance per working hour that a worn machine (condition below `WEAR.breakdownBelow`) breaks down. */
  breakdownChance: number;
  /** Longest wait, in hours, for a contractor at the height of the season. */
  contractorPeakWait: number;
  /** Contractors are also booked up in the spring rush. */
  springRush: boolean;
  /** How hard weeds, pests and disease hit an untreated crop. */
  pestDamage: number;
}

export const DIFFICULTY: Record<Difficulty, Tuning> = {
  cozy: {
    name: 'Relaxed',
    description: 'Good planning is rewarded, and mistakes cost a little.',
    rotationPenalty: 0.08,
    winterMilkLoss: 0.15,
    winterHealthLoss: 0,
    contractPenalty: 0.1,
    frostKill: 0.03,
    stormLodging: 0.04,
    wearRate: 0.0015,
    breakdownChance: 0.03,
    contractorPeakWait: 30,
    springRush: false,
    pestDamage: 1,
  },
  hard: {
    name: 'Challenging',
    description: 'Rotation, weather and wear matter more. For experienced farmers.',
    rotationPenalty: 0.2,
    winterMilkLoss: 0.35,
    winterHealthLoss: 0.015,
    contractPenalty: 0.25,
    frostKill: 0.08,
    stormLodging: 0.1,
    wearRate: 0.003,
    breakdownChance: 0.08,
    contractorPeakWait: 72,
    springRush: true,
    pestDamage: 2,
  },
};

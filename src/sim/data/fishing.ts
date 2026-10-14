// The fish that jump in the bay: a small treat for a quick click, never a living.

export type FishKind = 'herring' | 'mackerel' | 'cod' | 'garfish';

export interface FishDef {
  name: string;
  /** Share of catches. */
  chance: number;
  /** What it fetches, in DKK: a random amount between these. */
  value: [number, number];
}

export const FISH: Record<FishKind, FishDef> = {
  herring: { name: 'herring', chance: 0.6, value: [40, 80] },
  mackerel: { name: 'mackerel', chance: 0.25, value: [90, 140] },
  cod: { name: 'cod', chance: 0.12, value: [150, 200] },
  garfish: { name: 'garfish', chance: 0.03, value: [220, 280] },
};

export const FISHING = {
  /** Fish a farm can land in one game day; the rest swim off. */
  perDay: 3,
};

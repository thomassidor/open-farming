// Fish jumping in the bay: the map shows them, a click lands one. The catch and what it fetches
// are drawn here, from the farm's own stream, so a click can't pick its fish or its price.
import { FISH, FISHING, type FishKind } from './data';
import { addMoney, formatMoney } from './economy';
import { farmRand } from './rng';
import { log, type Farm, type World } from './state';

/** Land a fish that jumped in the sea by the farm: refused without sea or once the day's catch is in. */
export function catchFish(w: World, farm: Farm, hasSea: boolean): string | null {
  if (!hasSea) return 'There’s no sea here to fish in.';
  const day = Math.floor(w.hour / 24);
  const caught = farm.fishing?.day === day ? farm.fishing.caught : 0;
  if (caught >= FISHING.perDay) return 'The fish aren’t biting any more today.';
  const kind = pickFish(farmRand(farm));
  const [lo, hi] = FISH[kind].value;
  const value = Math.round(lo + (hi - lo) * farmRand(farm));
  farm.fishing = { day, caught: caught + 1 };
  addMoney(w, farm, value, 'Fishing');
  log(w, farm, `Caught a ${FISH[kind].name} in the bay (${formatMoney(value)}).`, 'good');
  return null;
}

/** The kind of fish for a draw `r` in [0, 1). */
function pickFish(r: number): FishKind {
  for (const [kind, f] of Object.entries(FISH) as [FishKind, (typeof FISH)[FishKind]][]) {
    if ((r -= f.chance) < 0) return kind;
  }
  return 'herring';
}

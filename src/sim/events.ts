// Calm, occasional happenings: short-lived offers, small pleasant moments and, on Challenging
// only, the odd setback. Rolled at most once a day from the farm's own random stream, so they
// replay exactly and never touch the weather or the market.
import { COMMODITIES, CROPS, SPECIES, type Commodity } from './data';
import { DAY } from './calendar';
import { addMoney, formatMoney } from './economy';
import { fieldLabel } from './query';
import { farmRand } from './rng';
import { log, nextId, type Farm, type Offer, type World } from './state';

/** Chance of something happening on a given day: roughly once every five or six weeks. */
export const EVENT_CHANCE = 0.025;

type Happening = { weight: number; run: () => void } | null;

/** Once a day: maybe something happens. */
export function dailyEvents(w: World, farm: Farm) {
  farm.offers = (farm.offers ?? []).filter((o) => o.until > w.hour);
  if (!farm.homeFieldId || farmRand(farm) >= EVENT_CHANCE) return;
  const options = happenings(w, farm).filter((h): h is NonNullable<Happening> => !!h);
  const total = options.reduce((a, h) => a + h.weight, 0);
  let r = farmRand(farm) * total;
  for (const h of options) {
    r -= h.weight;
    if (r <= 0) return h.run();
  }
}

function offer(w: World, farm: Farm, o: Omit<Offer, 'id'>, msg: string) {
  farm.offers = farm.offers.filter((x) => x.kind !== o.kind);
  farm.offers.push({ ...o, id: nextId(farm, 'o') });
  log(w, farm, msg, 'reminder');
}

function happenings(w: World, farm: Farm): Happening[] {
  const hard = w.difficulty === 'hard';
  const herds = farm.herds.filter((h) => h.count > 0);
  const growing = Object.values(farm.fields).filter((f) => f.status === 'growing' && f.crop && f.growth > 0.3);
  const stored = (Object.keys(farm.storage) as Commodity[]).filter((c) => farm.storage[c] >= 5);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(farmRand(farm) * xs.length)];
  // Animals behind a fence (beehives have none), and hens out on a field with no henhouse to shut them in.
  const fenced = herds.filter((h) => h.location.kind === 'field' && h.species !== 'bees');
  const foxPrey = fenced.filter((h) => h.species === 'hen' && h.count > 1 && !farm.buildings.some((b) => b.fieldId === h.location.id && b.type === 'henhouse'));
  return [
    {
      weight: 2,
      run: () =>
        offer(w, farm, { kind: 'land', discount: 0.1, until: w.hour + 14 * DAY }, 'A neighbour is retiring: for the next two weeks, land around here sells for 10% less.'),
    },
    {
      weight: 2,
      run: () =>
        offer(w, farm, { kind: 'machines', discount: 0.15, until: w.hour + 7 * DAY }, 'The machinery dealer is having a sale: 15% off every machine this week.'),
    },
    stored.length
      ? {
          weight: 3,
          run: () => {
            const commodity = pick(stored);
            offer(
              w,
              farm,
              { kind: 'buyer', commodity, premium: 0.2, until: w.hour + 7 * DAY },
              `A buyer from the co-op wants ${COMMODITIES[commodity].name.toLowerCase()}: 20% over market price for a week.`,
            );
          },
        }
      : null,
    herds.length
      ? {
          weight: 2,
          run: () => {
            const visitors = 40 + Math.floor(farmRand(farm) * 120);
            const income = visitors * 75;
            addMoney(w, farm, income, 'Farm visits');
            log(w, farm, `Open farm day! ${visitors} visitors came to see your animals and bought ${formatMoney(income)} of coffee and cake.`, 'good');
          },
        }
      : null,
    herds.length
      ? {
          weight: 1,
          run: () => {
            for (const h of herds) h.health = Math.min(1, h.health + 0.1);
            log(w, farm, 'The vet came by for a check-up. Your animals are in fine shape.', 'good');
          },
        }
      : null,
    hard && growing.length
      ? {
          weight: 1.5,
          run: () => {
            const f = pick(growing);
            f.health = Math.max(0.4, f.health - 0.15);
            log(w, farm, `A hailstorm swept across field ${fieldLabel(f.id)} and damaged the ${f.crop ? CROPS[f.crop].name.toLowerCase() : 'crop'}.`, 'warn', f.id);
          },
        }
      : null,
    hard && herds.length
      ? {
          weight: 1,
          run: () => {
            const h = pick(herds);
            const vet = Math.round(h.count * SPECIES[h.species].buyPrice * 0.03);
            h.health = Math.max(0.3, h.health - 0.2);
            addMoney(w, farm, -vet, 'Vet');
            log(w, farm, `Some of your ${SPECIES[h.species].plural.toLowerCase()} fell ill. The vet's bill came to ${formatMoney(vet)}.`, 'warn');
          },
        }
      : null,
    hard && foxPrey.length
      ? {
          weight: 1,
          run: () => {
            const h = pick(foxPrey);
            const lost = Math.min(h.count - 1, Math.max(1, Math.round(h.count * (0.02 + 0.03 * farmRand(farm)))));
            h.count -= lost;
            log(w, farm, `A fox got in among the free-range hens one night and took ${lost}. A henhouse on the field would keep them safe.`, 'warn', h.location.id);
          },
        }
      : null,
    hard && fenced.length
      ? {
          weight: 1,
          run: () => {
            const h = pick(fenced);
            const f = farm.fields[h.location.id];
            const cost = Math.round((f?.perimeterM ?? 500) * 4);
            h.health = Math.max(0.3, h.health - 0.05);
            addMoney(w, farm, -cost, 'Fencing');
            log(w, farm, `A storm knocked down part of a fence and the ${SPECIES[h.species].plural.toLowerCase()} got out. Rounding them up and mending the fence cost ${formatMoney(cost)}.`, 'warn', f?.id);
          },
        }
      : null,
  ];
}

export { offerText } from './labels';

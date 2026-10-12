// Calm, occasional happenings: short-lived offers, small pleasant moments and, on Challenging
// only, the odd setback. Rolled at most once a day from the game's own RNG, so they replay exactly.
import { COMMODITIES, CROPS, SPECIES, type Commodity } from './data';
import { DAY } from './calendar';
import { addMoney, formatMoney } from './economy';
import { fieldLabel } from './query';
import { rand } from './rng';
import { log, nextId, type GameState, type Offer } from './state';

/** Chance of something happening on a given day: roughly once every five or six weeks. */
export const EVENT_CHANCE = 0.025;

type Happening = { weight: number; run: () => void } | null;

/** Once a day: maybe something happens. */
export function dailyEvents(s: GameState) {
  s.offers = (s.offers ?? []).filter((o) => o.until > s.hour);
  if (!s.homeFieldId || rand(s) >= EVENT_CHANCE) return;
  const options = happenings(s).filter((h): h is NonNullable<Happening> => !!h);
  const total = options.reduce((a, h) => a + h.weight, 0);
  let r = rand(s) * total;
  for (const h of options) {
    r -= h.weight;
    if (r <= 0) return h.run();
  }
}

function offer(s: GameState, o: Omit<Offer, 'id'>, msg: string) {
  s.offers = s.offers.filter((x) => x.kind !== o.kind);
  s.offers.push({ ...o, id: nextId(s, 'o') });
  log(s, msg, 'reminder');
}

function happenings(s: GameState): Happening[] {
  const hard = s.difficulty === 'hard';
  const herds = s.herds.filter((h) => h.count > 0);
  const growing = Object.values(s.fields).filter((f) => f.status === 'growing' && f.crop && f.growth > 0.3);
  const stored = (Object.keys(s.storage) as Commodity[]).filter((c) => s.storage[c] >= 5);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand(s) * xs.length)];
  // Animals behind a fence (beehives have none), and hens out on a field with no henhouse to shut them in.
  const fenced = herds.filter((h) => h.location.kind === 'field' && h.species !== 'bees');
  const foxPrey = fenced.filter((h) => h.species === 'hen' && h.count > 1 && !s.buildings.some((b) => b.fieldId === h.location.id && b.type === 'henhouse'));
  return [
    {
      weight: 2,
      run: () =>
        offer(s, { kind: 'land', discount: 0.1, until: s.hour + 14 * DAY }, 'A neighbour is retiring: for the next two weeks, land around here sells for 10% less.'),
    },
    {
      weight: 2,
      run: () =>
        offer(s, { kind: 'machines', discount: 0.15, until: s.hour + 7 * DAY }, 'The machinery dealer is having a sale: 15% off every machine this week.'),
    },
    stored.length
      ? {
          weight: 3,
          run: () => {
            const commodity = pick(stored);
            offer(
              s,
              { kind: 'buyer', commodity, premium: 0.2, until: s.hour + 7 * DAY },
              `A buyer from the co-op wants ${COMMODITIES[commodity].name.toLowerCase()}: 20% over market price for a week.`,
            );
          },
        }
      : null,
    herds.length
      ? {
          weight: 2,
          run: () => {
            const visitors = 40 + Math.floor(rand(s) * 120);
            const income = visitors * 75;
            addMoney(s, income, 'Farm visits');
            log(s, `Open farm day! ${visitors} visitors came to see your animals and bought ${formatMoney(income)} of coffee and cake.`, 'good');
          },
        }
      : null,
    herds.length
      ? {
          weight: 1,
          run: () => {
            for (const h of herds) h.health = Math.min(1, h.health + 0.1);
            log(s, 'The vet came by for a check-up. Your animals are in fine shape.', 'good');
          },
        }
      : null,
    hard && growing.length
      ? {
          weight: 1.5,
          run: () => {
            const f = pick(growing);
            f.health = Math.max(0.4, f.health - 0.15);
            log(s, `A hailstorm swept across field ${fieldLabel(f.id)} and damaged the ${f.crop ? CROPS[f.crop].name.toLowerCase() : 'crop'}.`, 'warn', f.id);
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
            addMoney(s, -vet, 'Vet');
            log(s, `Some of your ${SPECIES[h.species].plural.toLowerCase()} fell ill. The vet's bill came to ${formatMoney(vet)}.`, 'warn');
          },
        }
      : null,
    hard && foxPrey.length
      ? {
          weight: 1,
          run: () => {
            const h = pick(foxPrey);
            const lost = Math.min(h.count - 1, Math.max(1, Math.round(h.count * (0.02 + 0.03 * rand(s)))));
            h.count -= lost;
            log(s, `A fox got in among the free-range hens one night and took ${lost}. A henhouse on the field would keep them safe.`, 'warn', h.location.id);
          },
        }
      : null,
    hard && fenced.length
      ? {
          weight: 1,
          run: () => {
            const h = pick(fenced);
            const f = s.fields[h.location.id];
            const cost = Math.round((f?.perimeterM ?? 500) * 4);
            h.health = Math.max(0.3, h.health - 0.05);
            addMoney(s, -cost, 'Fencing');
            log(s, `A storm knocked down part of a fence and the ${SPECIES[h.species].plural.toLowerCase()} got out. Rounding them up and mending the fence cost ${formatMoney(cost)}.`, 'warn', f?.id);
          },
        }
      : null,
  ];
}

/** Player-facing line for an active offer, for the panels. */
export function offerText(s: GameState, o: Offer): string {
  const days = Math.max(1, Math.ceil((o.until - s.hour) / DAY));
  const left = `${days} day${days > 1 ? 's' : ''} left`;
  switch (o.kind) {
    case 'land':
      return `🏡 Land sells for ${Math.round((o.discount ?? 0) * 100)}% less · ${left}`;
    case 'machines':
      return `🚜 ${Math.round((o.discount ?? 0) * 100)}% off machines · ${left}`;
    case 'buyer':
      return `🤝 ${COMMODITIES[o.commodity!].name}: ${Math.round((o.premium ?? 0) * 100)}% over market · ${left}`;
  }
}

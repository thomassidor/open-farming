import { useState } from 'react';
import { BUILDINGS, HONEY, SPECIES, type Species } from '../../sim/data';
import { locationError } from '../../sim/rules';
import { animalPrice, formatMoney } from '../../sim/economy';
import { isWinterGrazing, manureCapacity, sheltered, spaceFor } from '../../sim/animals';
import { toDate } from '../../sim/calendar';
import { fieldLabel as fieldNumber } from '../../sim/query';
import { tuning } from '../../sim/state';
import type { Herd } from '../../sim/state';
import type { Region } from '../../geo/region';
import { useGame, useStore, type GameView } from '../store';
import { AssetIcon, HERD_HEALTH_OK, LevelBar, PriceButton, ShopTile, TileArt } from '../ui';
import { TREE, isUnlocked, unlockedBy } from '../../sim/progress';
import { animalAsset } from '../../assets';

const MILK = SPECIES.cow.produce!;
const EGGS = SPECIES.hen.produce!;
const GOAT_MILK = SPECIES.goat.produce!;
const WEANERS = SPECIES.beef.weaners!;

const BLURB: Record<Species, string> = {
  cow: `~${MILK.perDay} L of milk a day at ${MILK.price} kr/L, minus ${MILK.costPerUnit} kr/L running costs. Calves in April.`,
  sheep: 'Easy keepers. Lambs in April, wool sold every June.',
  pig: 'Piglets all year round. Need grain feed, even outdoors.',
  beef: `Hardy suckler cows that winter outside. Calves in April, sold as weaners in October for about ${WEANERS.price.toLocaleString('da-DK')} kr each.`,
  hen: `Eggs every day at ${EGGS.price.toLocaleString('da-DK')} kr each, more if they range free. Need grain, and a henhouse keeps the fox out.`,
  goat: `~${GOAT_MILK.perDay.toLocaleString('da-DK')} L a day for the cheese dairy at ${GOAT_MILK.price.toLocaleString('da-DK')} kr/L. Kids in April; winter them in the barn.`,
  bees: `No fence needed: set hives on any field, up to ${HONEY.hivesPerHa} per ha. Honey in August, more with flowers about.`,
};

/** How many animals can be bought at once: hens come by the hundred. */
const MAX_BUY: Partial<Record<Species, number>> = { hen: 2000 };

type Loc = Herd['location'];
const locKey = (l: Loc) => `${l.kind}:${l.id}`;
const fieldLabel = (region: Region | null, id: string) =>
  `Field ${fieldNumber(id)} · ${region?.info.get(id)?.ha.toFixed(1)} ha`;
const parseLoc = (k: string): Loc => {
  const [kind, id] = k.split(':');
  return { kind: kind as Loc['kind'], id };
};

function locations(g: GameView, region: Region | null, sp: Species) {
  const { farm } = g;
  const out: { loc: Loc; label: string }[] = [];
  for (const f of Object.values(farm.fields)) {
    if (!f.fenced && sp !== 'bees') continue; // hives need no fence
    out.push({ loc: { kind: 'field', id: f.id }, label: `${fieldLabel(region, f.id)}${f.status === 'grass' ? ' (grass)' : ''}` });
  }
  for (const b of farm.buildings) {
    if (BUILDINGS[b.type].type === SPECIES[sp].housedIn) out.push({ loc: { kind: 'building', id: b.id }, label: BUILDINGS[b.type].name });
  }
  return out.filter((o) => !locationError(farm, sp, o.loc));
}

export function AnimalsPanel() {
  const g = useGame();
  const { w, farm } = g;
  const region = useStore((s) => s.region);
  const send = useStore((s) => s.send);
  const [pickedSp, setSp] = useState<Species>('sheep');
  // Until sheep are learned, show the first species the farm can keep (if any).
  const sp = isUnlocked(farm, 'species', pickedSp) ? pickedSp : ((Object.keys(SPECIES) as Species[]).find((x) => isUnlocked(farm, 'species', x)) ?? pickedSp);
  const spLocked = !isUnlocked(farm, 'species', sp);
  const [count, setCount] = useState(10);
  const locs = locations(g, region, sp);
  const selectedField = useStore((s) => s.selectedFieldId);
  // The pick is remembered per selected field, so opening this panel from a field's
  // "Manage animals…" button targets that field instead of the first fenced one.
  const [pick, setPick] = useState<{ forField: string | null; key: string }>({ forField: null, key: '' });
  const locK = pick.forField === selectedField ? pick.key : selectedField ? `field:${selectedField}` : '';
  const setLocK = (key: string) => setPick({ forField: selectedField, key });
  const chosen = locs.find((l) => locKey(l.loc) === locK) ?? locs[0];
  const space = chosen ? spaceFor(farm, sp, chosen.loc) : 0;
  const price = animalPrice(w, sp, 'buy');
  const maxBuy = MAX_BUY[sp] ?? 500;
  const housing = SPECIES[sp].housedIn;

  const where = (h: Herd) => {
    if (h.location.kind === 'field') return fieldLabel(region, h.location.id);
    const b = farm.buildings.find((x) => x.id === h.location.id);
    return b ? BUILDINGS[b.type].name : '?';
  };

  return (
    <>
      <div className="species">
        {(Object.keys(SPECIES) as Species[]).map((s) => {
          const node = unlockedBy('species', s);
          const locked = !!node && !isUnlocked(farm, 'species', s);
          return (
            <ShopTile
              key={s}
              art={<TileArt id={animalAsset(s)} size={44} />}
              name={SPECIES[s].plural}
              description={BLURB[s]}
              lockedBy={locked ? TREE[node].name : null}
              on={sp === s}
              priceLabel={`${formatMoney(animalPrice(w, s, 'buy'))} each`}
              onClick={() => setSp(s)}
            />
          );
        })}
      </div>
      {spLocked ? (
        <p className="muted small">
          No animals yet. Learn <b>{TREE.grazing.name}</b> in the farm book to keep sheep, then beef, dairy, pigs, goats and hens, or <b>{TREE.beekeeping.name}</b> for hives.
        </p>
      ) : locs.length === 0 ? (
        <p className="warn small">
          {SPECIES[sp].plural} need a fenced field with water (ideally grass){housing ? ` or a ${BUILDINGS[housing].name.toLowerCase()}` : ''}. Fence a field and put up a trough first.
        </p>
      ) : (
        <div className="buy-row">
          <input type="number" min={1} max={maxBuy} step={1} value={count} onChange={(e) => setCount(wholeCount(e.target.value, maxBuy))} />
          <select value={chosen ? locKey(chosen.loc) : ''} onChange={(e) => setLocK(e.target.value)}>
            {locs.map((l) => (
              <option key={locKey(l.loc)} value={locKey(l.loc)}>
                {l.label}
              </option>
            ))}
          </select>
          <PriceButton className="btn primary small" price={price * count} disabled={!chosen || count > space} onClick={() => chosen && send({ type: 'buyAnimals', species: sp, count, location: chosen.loc })}>
            Buy · {formatMoney(price * count)}
          </PriceButton>
          <span className="muted small">Room for {space}</span>
        </div>
      )}

      {farm.herds.length > 0 && (
        <>
          <h3>Your animals</h3>
          <WinterNote g={g} />
          <ul className="list herds">
            {farm.herds.map((h) => (
              <HerdRow key={h.id} g={g} h={h} where={where(h)} region={region} />
            ))}
          </ul>
          <p className="muted small">
            Manure in store: {Math.floor(farm.manure)} / {manureCapacity(farm)} t. Spread it on your fields from the field panel.
            {manureCapacity(farm) === 0 && ' Housed animals need a cowshed or pigsty to keep their manure.'}
          </p>
        </>
      )}
    </>
  );
}

/** From mid-October, warn about dairy cows and goats that will spend the winter out without shelter. */
function WinterNote({ g }: { g: GameView }) {
  const { w, farm } = g;
  const d = toDate(w.hour);
  const soon = isWinterGrazing(d.month) || (d.month === 10 && d.day >= 15);
  if (!soon || d.month === 3) return null;
  const out = farm.herds.filter((h) => (h.species === 'cow' || h.species === 'goat') && !sheltered(farm, h));
  if (!out.length) return null;
  return (
    <p className="warn small">
      ❄️ Dairy cows and goats out on pasture in winter give {Math.round(tuning(w).winterMilkLoss * 100)}% less milk. Move them indoors, or build a cowshed or barn on their field.
    </p>
  );
}

/** Animals come whole: typed counts are rounded down and kept between 1 and `max`. */
function wholeCount(v: string, max: number): number {
  return Math.max(1, Math.min(max, Math.floor(Number(v)) || 1));
}

function HerdRow({ g, h, where, region }: { g: GameView; h: Herd; where: string; region: Region | null }) {
  const send = useStore((s) => s.send);
  const [n, setN] = useState(Math.min(5, h.count));
  const targets = locations(g, region, h.species).filter((l) => locKey(l.loc) !== locKey(h.location));
  return (
    <li>
      <span className="icon-line">
        <AssetIcon id={animalAsset(h.species)} size={22} /> {h.count} · {where}
        {(h.calves ?? 0) > 0 && <span className="muted"> · {h.calves} calves</span>}
      </span>
      <LevelBar value={h.health} warnBelow={HERD_HEALTH_OK} label="Health" />
      <span className="inline">
        <input type="number" min={1} max={h.count} step={1} value={n} onChange={(e) => setN(wholeCount(e.target.value, h.count))} />
        <button className="btn small" onClick={() => send({ type: 'sellAnimals', herdId: h.id, count: n })}>
          Sell
        </button>
      </span>
      {targets.length === 0 ? (
        <span />
      ) : (
        <select value="" onChange={(e) => e.target.value && send({ type: 'moveHerd', herdId: h.id, location: parseLoc(e.target.value) })}>
          <option value="">Move to…</option>
          {targets.map((t) => (
            <option key={locKey(t.loc)} value={locKey(t.loc)}>
              {t.label}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}

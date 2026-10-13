import { useRef, useState } from 'react';
import { BUILDINGS, FEED, SPECIES, WATER, type Species } from '../../sim/data';
import { locationError } from '../../sim/rules';
import { animalPrice, formatMoney } from '../../sim/economy';
import { isWinterGrazing, manureCapacity, sheltered, spaceFor } from '../../sim/animals';
import { toDate } from '../../sim/calendar';
import { feedDaysLeft, waterDaysLeft } from '../../sim/provisions';
import { fieldLabel as fieldNumber } from '../../sim/query';
import { tuning } from '../../sim/state';
import type { Herd } from '../../sim/state';
import type { Region } from '../../geo/region';
import { useGame, useStore, type GameView } from '../store';
import { AssetIcon, HERD_HEALTH_OK, LevelBar, PriceButton, ShopTabs, ShopTile, ShowOnMap, TileArt, useFreshIds, useShopTab } from '../ui';
import { TREE, hasPerk, isUnlocked, unlockedBy } from '../../sim/progress';
import { animalAsset } from '../../assets';
import { animalTagline } from '../encyclopedia';
import { AboutLink, AnimalCard } from '../encyclopediaUi';
import { setDownHives } from '../PlacementBar';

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
  const [tab, setTab] = useShopTab(farm.herds.length);
  const [pickedSp, setSp] = useState<Species>('sheep');
  // Until sheep are learned, show the first species the farm can keep (if any).
  const sp = isUnlocked(farm, 'species', pickedSp) ? pickedSp : ((Object.keys(SPECIES) as Species[]).find((x) => isUnlocked(farm, 'species', x)) ?? pickedSp);
  const spLocked = !isUnlocked(farm, 'species', sp);
  const [count, setCount] = useState(10);
  const [bought, setBought] = useState<string | null>(null);
  /** Hives just bought for a field, to offer setting them down. */
  const [hivesFor, setHivesFor] = useState<string | null>(null);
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
  const fresh = useFreshIds(farm.herds.map((h) => h.id));
  // Picking a species brings its buy form into view below the tiles.
  const form = useRef<HTMLDivElement>(null);
  const pickSpecies = (s: Species) => {
    setSp(s);
    setBought(null);
    setHivesFor(null);
    requestAnimationFrame(() => form.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  const where = (h: Herd) => {
    if (h.location.kind === 'field') return fieldLabel(region, h.location.id);
    const b = farm.buildings.find((x) => x.id === h.location.id);
    return b ? BUILDINGS[b.type].name : '?';
  };
  const buy = () => {
    if (!chosen) return;
    const note = `${headCount(sp, count)} bought for the ${chosen.loc.kind === 'field' ? `field ${fieldNumber(chosen.loc.id)}` : chosen.label.toLowerCase()}`;
    const loc = chosen.loc;
    void send({ type: 'buyAnimals', species: sp, count, location: loc }).then((ok) => {
      if (!ok) return;
      setBought(note);
      setHivesFor(sp === 'bees' && loc.kind === 'field' ? loc.id : null);
    });
  };

  return (
    <>
      <ShopTabs tab={tab} onTab={setTab} yours="Your animals" owned={farm.herds.length} summary={<Summary g={g} />} />
      {tab === 'buy' ? (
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
                  description={animalTagline(s)}
                  hover={<AnimalCard id={s} ctx={g} />}
                  lockedBy={locked ? TREE[node].name : null}
                  on={sp === s}
                  priceLabel={`${formatMoney(animalPrice(w, s, 'buy'))} each`}
                  action="Choose"
                  onClick={() => pickSpecies(s)}
                />
              );
            })}
          </div>
          <div ref={form}>
            {spLocked ? (
              <p className="muted small">
                No animals yet. Learn <b>{TREE.grazing.name}</b> in the farm book to keep sheep, then beef, dairy, pigs, goats and hens, or <b>{TREE.beekeeping.name}</b> for hives.
              </p>
            ) : locs.length === 0 ? (
              <p className="warn small">
                {SPECIES[sp].plural} need a fenced field with water (ideally grass){housing ? ` or a ${BUILDINGS[housing].name.toLowerCase()}` : ''}. Fence a field and put up a trough first.
              </p>
            ) : (
              <div className="buy-form">
                <h4 className="icon-line">
                  <AssetIcon id={animalAsset(sp)} size={22} /> Buy {SPECIES[sp].plural.toLowerCase()} · {formatMoney(price)} each
                </h4>
                <p className="small">
                  <AboutLink entry={{ kind: 'animal', id: sp }} />
                </p>
                <div className="buy-field">
                  <span className="muted small">Where</span>
                  <span>
                    <select value={chosen ? locKey(chosen.loc) : ''} onChange={(e) => setLocK(e.target.value)}>
                      {locs.map((l) => (
                        <option key={locKey(l.loc)} value={locKey(l.loc)}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    <ShowOnMap fieldId={chosen && locFieldId(g, chosen.loc)} />
                    <span className="muted small">Room for {space}</span>
                  </span>
                </div>
                <div className="buy-field">
                  <span className="muted small">How many</span>
                  <span>
                    <input type="number" min={1} max={maxBuy} step={1} value={count} onChange={(e) => setCount(wholeCount(e.target.value, maxBuy))} />
                    <button className="btn ghost small" disabled={space < 1} onClick={() => setCount(Math.max(1, Math.min(space, maxBuy)))}>
                      Max
                    </button>
                  </span>
                </div>
                <div className="btn-row">
                  <PriceButton className="btn primary small" price={price * count} disabled={!chosen || count > space} onClick={buy}>
                    Buy {count} · {formatMoney(price * count)}
                  </PriceButton>
                  {count > space && <span className="warn small">Only room for {space} there.</span>}
                </div>
              </div>
            )}
            {bought && (
              <p className="small">
                ✓ {bought}.{' '}
                {hivesFor && hiveHerd(g, hivesFor) && (
                  <>
                    <button className="link show-link" onClick={() => setDownHives(hiveHerd(g, hivesFor)!.id)}>
                      Choose where they stand
                    </button>
                    {' · '}
                  </>
                )}
                <button className="link show-link" onClick={() => setTab('yours')}>
                  See your animals
                </button>
              </p>
            )}
          </div>
        </>
      ) : farm.herds.length === 0 ? (
        <p className="muted small">No animals yet. Pick a kind under Buy, then a fenced field with water or a building for them.</p>
      ) : (
        <>
          <WinterNote g={g} />
          <FeedDeal g={g} />
          <ul className="list herds">
            {farm.herds.map((h) => (
              <HerdRow key={h.id} g={g} h={h} where={where(h)} region={region} fresh={fresh.has(h.id)} />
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

/** The beehives on a field, if any. */
const hiveHerd = (g: GameView, fieldId: string) => g.farm.herds.find((h) => h.species === 'bees' && h.location.kind === 'field' && h.location.id === fieldId);

/** "1 beehive", "12 sheep", "300 laying hens". */
function headCount(sp: Species, n: number): string {
  return `${n.toLocaleString('da-DK')} ${(n === 1 ? SPECIES[sp].name : SPECIES[sp].plural).toLowerCase()}`;
}

/** Head counts by kind, always shown above the tabs. */
function Summary({ g }: { g: GameView }) {
  const { farm } = g;
  if (!farm.herds.length) return <>No animals yet.</>;
  const totals = new Map<Species, number>();
  for (const h of farm.herds) totals.set(h.species, (totals.get(h.species) ?? 0) + h.count);
  return (
    <>
      {[...totals].map(([sp, n], i) => (
        <span key={sp}>
          {i > 0 && ' · '}
          {headCount(sp, n)}
        </span>
      ))}{' '}
      in {farm.herds.length} {farm.herds.length === 1 ? 'herd' : 'herds'}
    </>
  );
}

/** The field a location is on: the field itself, or the one its building stands on. */
function locFieldId(g: GameView, loc: Loc): string | null {
  if (loc.kind === 'field') return loc.id;
  return g.farm.buildings.find((b) => b.id === loc.id)?.fieldId ?? null;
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

/** The feed contract: sign it, or end it, once the farm book has it. */
function FeedDeal({ g }: { g: GameView }) {
  const { farm } = g;
  const send = useStore((s) => s.send);
  if (!hasPerk(farm, 'feedContract')) return null;
  const fee = `${formatMoney(FEED.dealMonthly)} a month, plus the feed and ${formatMoney(FEED.dealPerT)} a tonne for bringing it`;
  return farm.feedDeal ? (
    <p className="small">
      🚛 Your feed merchant keeps the animals out in the fields topped up ({fee}).{' '}
      <button className="link small" onClick={() => send({ type: 'endFeedDeal' })}>
        End the contract
      </button>
    </p>
  ) : (
    <p className="muted small">
      🚛 A feed merchant can keep the animals out in your fields fed all year: {fee}. Your own hay and grain go first.{' '}
      <button className="link small" onClick={() => send({ type: 'signFeedDeal' })}>
        Sign the feed contract
      </button>
    </p>
  );
}

/** "💧 12 days · 🌾 5 days": how long a field herd's water and feed last, or null when neither runs out. */
function Supplies({ g, h }: { g: GameView; h: Herd }) {
  const f = h.location.kind === 'field' && h.species !== 'bees' ? g.farm.fields[h.location.id] : undefined;
  if (!f) return null;
  const water = waterDaysLeft(g.farm, f);
  const feed = feedDaysLeft(g.farm, f);
  const part = (icon: string, days: number, warn: number, what: string) =>
    days < Infinity && (
      <span className={days <= warn ? 'warn' : 'muted'} title={`${what} left on the field`}>
        {icon} {days < 1 ? 'none left' : `${Math.floor(days)} days`}
      </span>
    );
  const w = part('💧', water, WATER.warnDays, 'Water');
  const fd = part('🌾', feed, FEED.warnDays, 'Feed');
  if (!w && !fd) return null;
  return (
    <span className="small">
      {' '}· {w}
      {w && fd && ' · '}
      {fd}
    </span>
  );
}

/** Animals come whole: typed counts are rounded down and kept between 1 and `max`. */
function wholeCount(v: string, max: number): number {
  return Math.max(1, Math.min(max, Math.floor(Number(v)) || 1));
}

function HerdRow({ g, h, where, region, fresh }: { g: GameView; h: Herd; where: string; region: Region | null; fresh: boolean }) {
  const send = useStore((s) => s.send);
  const [n, setN] = useState(Math.min(5, h.count));
  const targets = locations(g, region, h.species).filter((l) => locKey(l.loc) !== locKey(h.location));
  return (
    <li className={fresh ? 'fresh' : ''}>
      <span className="icon-line">
        <AssetIcon id={animalAsset(h.species)} size={22} />
        <span>
          {headCount(h.species, h.count)}
          {(h.calves ?? 0) > 0 && <span className="muted"> · {h.calves} calves</span>}
          <br />
          <span className="muted small">{where}</span>
          <Supplies g={g} h={h} /> <ShowOnMap fieldId={locFieldId(g, h.location)} />
          {h.species === 'bees' && h.location.kind === 'field' && (
            <>
              {' '}
              <button className="link small" onClick={() => setDownHives(h.id)} title="Choose where on the field the hives stand">
                Move on the field
              </button>
            </>
          )}
        </span>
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

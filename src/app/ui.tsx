// Small shared UI bits.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { animalAsset, assetSize, assetUrl, buildingAsset, cropAsset, machineAsset } from '../assets';
import type { BuildingType, CropId, MachineType, Species } from '../sim/data';
import { formatMoney } from '../sim/economy';
import type { NodeArt, Perk, UnlockKind } from '../sim/progress';
import { useGameSelector, useStore } from './store';

/** An asset from the registry, scaled to fit a `size` px square, the same picture the map shows. */
export function AssetIcon({ id, size = 24, title }: { id: string; size?: number; title?: string }) {
  const { w, h } = assetSize(id);
  const k = size / Math.max(w, h, 1);
  return <img className="asset" src={assetUrl(id)} width={Math.round(w * k)} height={Math.round(h * k)} alt="" title={title} draggable={false} />;
}

/** A crop or soil texture as a small rounded swatch. */
export function TextureSwatch({ id, size = 14, title }: { id: string; size?: number; title?: string }) {
  return <i className="tex-swatch" title={title} style={{ width: size, height: size, backgroundImage: `url(${assetUrl(id)})` }} />;
}

/** The picture at the top of a shop tile: the asset standing on a patch of ground. */
export function TileArt({ id, ground = 'p-grass-3', size = 56 }: { id: string; ground?: string; size?: number }) {
  return (
    <span className="tile-art" style={{ backgroundImage: `url(${assetUrl(ground)})` }}>
      <AssetIcon id={id} size={size} />
    </span>
  );
}

/** The symbol of each perk, as its farm book node shows it. */
const PERK_SYMBOL: Record<Perk, string> = { organic: '🌿', contracts: '✍️', hedges: '🌳', planner: '📅', feedContract: '🚛' };

/** A crop, machine, building or animal as a round picture, for the farm book and celebrations. Perks show a symbol. */
export function UnlockArt({ kind, id, size = 48 }: { kind: UnlockKind | 'perk' | 'symbol'; id: string; size?: number }) {
  const style = { width: size, height: size };
  if (kind === 'crop') return <span className="unlock-art crop" style={{ ...style, backgroundImage: `url(${assetUrl(cropAsset(id as CropId))})` }} />;
  if (kind === 'symbol' || kind === 'perk') {
    return (
      <span className="unlock-art symbol" style={{ ...style, fontSize: size * 0.5 }}>
        {kind === 'perk' ? PERK_SYMBOL[id as Perk] ?? '✍️' : id}
      </span>
    );
  }
  const asset = kind === 'machine' ? machineAsset(id as MachineType) : kind === 'building' ? buildingAsset(id as BuildingType) : animalAsset(id as Species);
  return (
    <span className="unlock-art" style={{ ...style, backgroundImage: `url(${assetUrl(kind === 'machine' ? 'p-stubble' : 'p-grass-3')})` }}>
      <AssetIcon id={asset} size={size * 0.78} />
    </span>
  );
}

/** On a shop tile for something not learned yet: which farm book node it needs. */
export function LockedNote({ node }: { node: string }) {
  return (
    <span className="locked-note">
      🔒 Learn <b>{node}</b>
    </span>
  );
}

/** Open the farm book, for clicks on locked things. */
export function openFarmBook() {
  useStore.setState({ panel: 'progress' });
}

/** A farm book node's badge picture. */
export function NodeArtView({ art, size }: { art: NodeArt; size?: number }) {
  return art.kind === 'symbol' ? <UnlockArt kind="symbol" id={art.symbol} size={size} /> : <UnlockArt kind={art.kind} id={art.id} size={size} />;
}

/** True while the farm can't pay `price` (nothing to pay counts as affordable). Re-renders only when that flips. */
export function useCantAfford(price: number | undefined): boolean {
  return useGameSelector(({ farm }) => price !== undefined && price > 0 && farm.money < price);
}

/** A button that costs money: greyed out while the farm can't pay `price`. Shows the price unless given other content. */
export function PriceButton({ price, onClick, disabled, className = 'btn small', title, children }: { price: number; onClick: () => void; disabled?: boolean; className?: string; title?: string; children?: ReactNode }) {
  const short = useCantAfford(price);
  return (
    <button className={className} disabled={disabled || short} title={title ?? (short ? 'Not enough money for this yet' : undefined)} onClick={onClick}>
      {children ?? formatMoney(price)}
    </button>
  );
}

/**
 * A button for something that can't be undone: the first click asks ("Sure? Sell for …"), the
 * second does it. It calms down again after a few seconds or when focus moves on. With
 * `ask={false}` it acts on the first click.
 */
export function ConfirmButton({ confirm, onConfirm, ask = true, disabled, className = 'btn ghost small danger', title, children }: { confirm: ReactNode; onConfirm: () => void; ask?: boolean; disabled?: boolean; className?: string; title?: string; children: ReactNode }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  const click = () => {
    if (ask && !armed) return setArmed(true);
    setArmed(false);
    onConfirm();
  };
  return (
    <button className={`${className} ${armed ? 'armed' : ''}`} disabled={disabled} title={title} onClick={click} onBlur={() => setArmed(false)}>
      {armed ? confirm : children}
    </button>
  );
}

/** One way of getting something done: what, how long or why not, and the price. Greyed out while the farm can't pay `cost`. */
export function Choice({ label, detail, price, cost, primary, disabled, onClick }: { label: string; detail?: string; price?: string; cost?: number; primary?: boolean; disabled?: boolean; onClick: () => void }) {
  const short = useCantAfford(cost);
  return (
    <button className={`btn choice ${primary ? 'recommended' : ''}`} disabled={disabled || short} onClick={onClick}>
      <span className="choice-main">
        <b>{label}</b>
        {detail && <small>{detail}</small>}
      </span>
      {price && <span className="choice-price">{price}</span>}
    </button>
  );
}

/**
 * A tile in a shop (buildings, machines, animals). Something not learned yet shows which farm
 * book node it needs and opens the book; otherwise it shows its price, greyed out while the farm
 * can't pay `price`.
 */
export function ShopTile(props: {
  art: ReactNode;
  name: string;
  description: string;
  /** Name of the farm book node it needs, while not learned. */
  lockedBy?: string | null;
  /** What it costs, for the affordability check and the price line (0 shows "Free"). */
  price?: number;
  /** Shown in place of the plain price. */
  priceLabel?: ReactNode;
  disabled?: boolean;
  /** Why it can't be had right now ("Shed full…"), shown in place of the price while `disabled`. */
  note?: string | null;
  on?: boolean;
  badge?: ReactNode;
  /** A card shown on hover with more about it (see `HoverCard`). */
  hover?: ReactNode;
  /** What the tile's button says: "Buy", "Place", "Choose". Only the button acts, so a stray click on the tile does nothing. */
  action: string;
  /** What the button says while the tile is `on` (default "Chosen"). */
  actionOn?: string;
  onClick: () => void;
}) {
  const { art, name, description, lockedBy, price, priceLabel, disabled, note, on, badge, hover, action, actionOn = 'Chosen', onClick } = props;
  const short = useCantAfford(price);
  const off = disabled || short;
  const tile = lockedBy ? (
    <button className="tile locked" onClick={openFarmBook} title={hover ? undefined : 'Open the farm book'}>
      {art}
      <strong>{name}</strong>
      <span className="muted small">{description}</span>
      <LockedNote node={lockedBy} />
    </button>
  ) : (
    <div className={`tile ${on ? 'on' : ''} ${off ? 'off' : ''}`} title={disabled && note ? note : undefined}>
      {art}
      <strong>{name}</strong>
      <span className="muted small">{description}</span>
      {disabled && note ? <span className="tile-note">{note}</span> : <span className="price">{priceLabel ?? (price ? formatMoney(price) : 'Free')}</span>}
      <button className={`btn small tile-action ${on ? '' : 'primary'}`} disabled={off} title={short && !disabled ? 'Not enough money for this yet' : undefined} onClick={onClick}>
        {on ? actionOn : action}
      </button>
      {badge}
    </div>
  );
  return hover ? <HoverCard card={hover}>{tile}</HoverCard> : tile;
}

/** How long the pointer rests on something before its hover card shows, in ms. */
const HOVER_DELAY = 250;

/**
 * Shows `card` beside its child while the mouse rests on it or it has keyboard focus, and hides it
 * on leave, blur or Esc. The card goes in a portal so the scrolling panel doesn't clip it, and is
 * kept on screen. Touch has no hover, so nothing shows there: put the same help a tap away too.
 */
export function HoverCard({ card, children }: { card: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [at, setAt] = useState<DOMRect | null>(null);
  // The wrapper has no box of its own (`display: contents`), so measure what it wraps.
  const anchor = () => ref.current?.firstElementChild?.getBoundingClientRect() ?? null;
  const show = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAt(anchor()), delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setAt(null);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!at) return;
    // Esc closes just the card, not the panel it is in as well.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      hide();
    };
    // Scrolling moves the anchor away from the card.
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', hide, true);
    };
  }, [at]);
  return (
    <span
      ref={ref}
      className="hover-anchor"
      onPointerEnter={(e) => e.pointerType === 'mouse' && show(HOVER_DELAY)}
      onPointerLeave={hide}
      onFocus={(e) => e.target.matches(':focus-visible') && show(0)}
      onBlur={hide}
    >
      {children}
      {at && createPortal(<PlacedCard at={at}>{card}</PlacedCard>, document.body)}
    </span>
  );
}

/** A hover card placed beside `at`: to the right if it fits, else to the left, else below; always on screen. */
function PlacedCard({ at, children }: { at: DOMRect; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const gap = 10;
    const margin = 8;
    const { width: w, height: h } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left: number;
    let top = at.top;
    if (at.right + gap + w <= vw - margin) left = at.right + gap;
    else if (at.left - gap - w >= margin) left = at.left - gap - w;
    else {
      left = at.left;
      top = at.bottom + gap;
      if (top + h > vh - margin) top = at.top - gap - h;
    }
    left = Math.max(margin, Math.min(left, vw - margin - w));
    top = Math.max(margin, Math.min(top, vh - margin - h));
    setPos({ left, top });
  }, [at]);
  return (
    <div ref={ref} className="hover-card" role="tooltip" style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      {children}
    </div>
  );
}

/** The two halves of a shop pane: what the farm has, and what it can buy. */
export type ShopTab = 'yours' | 'buy';

/** Which half of a shop pane shows: what the farm owns comes first, once it owns anything. */
export function useShopTab(owned: number) {
  return useState<ShopTab>(owned > 0 ? 'yours' : 'buy');
}

/**
 * The top of a shop pane: a summary line that always shows, then tabs for "Your machines · 3"
 * and "Buy". The count lights up for a moment when something new arrives.
 */
export function ShopTabs({ tab, onTab, yours, owned, summary }: { tab: ShopTab; onTab: (t: ShopTab) => void; yours: string; owned: number; summary?: ReactNode }) {
  const grew = useGrew(owned);
  return (
    <>
      {summary && <p className="shop-summary small">{summary}</p>}
      <div className="tabs">
        <button className={`tab ${tab === 'yours' ? 'on' : ''}`} onClick={() => onTab('yours')}>
          {yours} <span className={`tab-count ${grew ? 'fresh' : ''}`}>{owned}</span>
        </button>
        <button className={`tab ${tab === 'buy' ? 'on' : ''}`} onClick={() => onTab('buy')}>
          Buy
        </button>
      </div>
    </>
  );
}

/** True for a couple of seconds after `n` goes up. */
function useGrew(n: number): boolean {
  const last = useRef(n);
  const [grew, setGrew] = useState(false);
  useEffect(() => {
    const up = n > last.current;
    last.current = n;
    if (!up) return;
    setGrew(true);
    const t = setTimeout(() => setGrew(false), 2500);
    return () => clearTimeout(t);
  }, [n]);
  return grew;
}

/** Ids that weren't there when the list was last drawn, for a couple of seconds, so a new row stands out. */
export function useFreshIds(ids: string[]): Set<string> {
  const key = ids.join(',');
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const now = key ? key.split(',') : [];
    const before = seen.current;
    seen.current = new Set(now);
    const added = before ? now.filter((id) => !before.has(id)) : [];
    if (!added.length) return;
    setFresh(new Set(added));
    const t = setTimeout(() => setFresh(new Set()), 2500);
    return () => clearTimeout(t);
  }, [key]);
  return fresh;
}

/** A small link that selects a field and flies the map there, keeping the pane open. */
export function ShowOnMap({ fieldId }: { fieldId: string | null | undefined }) {
  if (!fieldId) return null;
  return (
    <button className="link show-link" title="Show on the map" onClick={() => useStore.getState().selectField(fieldId, true)}>
      Show
    </button>
  );
}

/** Animals below this health show the warning colour. */
export const HERD_HEALTH_OK = 0.7;

/**
 * A level from 0 to `max` as a bar: green while fine, the warning colour below `warnBelow`
 * (health, condition, fertility) or from `warnAbove` up (weeds, pests). `text` adds a word after it.
 */
export function LevelBar({ value, max = 1, warnBelow, warnAbove, label, text }: { value: number; max?: number; warnBelow?: number; warnAbove?: number; label?: string; text?: ReactNode }) {
  const warn = (warnBelow !== undefined && value < warnBelow) || (warnAbove !== undefined && value >= warnAbove);
  const bar = <Bar value={value / max} color={warn ? 'var(--warn)' : 'var(--green)'} label={label} />;
  if (text === undefined) return bar;
  return (
    <span className="soil">
      {bar} <span className="muted">{text}</span>
    </span>
  );
}

export function Bar({ value, color, label }: { value: number; color?: string; label?: string }) {
  return (
    <div className="bar" title={label}>
      <div className="bar-fill" style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, background: color }} />
    </div>
  );
}

export function SoilBar({ soil }: { soil: number }) {
  const label = soil > 0.85 ? 'Excellent' : soil > 0.7 ? 'Good' : soil > 0.55 ? 'Fair' : 'Poor';
  return (
    <span className="soil">
      <Bar value={soil} color="var(--soil)" /> <span className="muted">{label}</span>
    </span>
  );
}

/** A figure in a summary row: a label, the value, and a line beneath. */
export function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: ReactNode; tone?: 'good' | 'warn' }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className={`tile-value ${tone ?? ''}`}>{value}</span>
      {sub && <span className="tile-sub">{sub}</span>}
    </div>
  );
}

/** Signed money, with an explicit plus for gains. */
export function signed(v: number): string {
  return v > 0 ? `+${formatMoney(v)}` : formatMoney(v);
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="section">
      <header>
        <h3>{title}</h3>
        {right}
      </header>
      {children}
    </section>
  );
}

export function t1(v: number) {
  return v >= 100 ? Math.round(v).toLocaleString('da-DK') : v.toFixed(1);
}

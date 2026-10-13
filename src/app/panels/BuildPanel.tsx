import { useEffect, useState } from 'react';
import { BUILDINGS, ECONOMY, WING_SIDES, buildingsOfKind, type BuildingType, type WingSide } from '../../sim/data';
import { formatMoney } from '../../sim/economy';
import { farmhouseOf, freeSides, hasWing, wingsOf } from '../../sim/farmstead';
import { fieldLabel as fieldNumber } from '../../sim/query';
import { buildingAsset } from '../../assets';
import type { Farm } from '../../sim/state';
import { useGame, useStore, type GameView } from '../store';
import { AssetIcon, ConfirmButton, ShopTabs, ShopTile, ShowOnMap, TileArt, useFreshIds, useShopTab } from '../ui';
import { TREE, unlockedBy } from '../../sim/progress';

const SIDE_LABEL: Record<WingSide, string> = { left: 'Left side', right: 'Right side', back: 'Across the far end' };
const WING_LABEL: Record<WingSide, string> = { left: 'Left wing', right: 'Right wing', back: 'Far wing' };

export function BuildPanel() {
  const g = useGame();
  const { farm } = g;
  const send = useStore((s) => s.send);
  const house = farmhouseOf(farm);
  const [tab, setTab] = useShopTab(farm.buildings.length);
  const fresh = useFreshIds(farm.buildings.map((b) => b.id));

  const place = (type: BuildingType) => {
    const st = useStore.getState();
    const rotation = farm.homeFieldId ? st.map?.fieldRotation(farm.homeFieldId) ?? 0 : 0;
    useStore.setState({ panel: null });
    st.setPlacing({ type, rotation });
  };

  return (
    <>
      <ShopTabs
        tab={tab}
        onTab={setTab}
        yours="Your buildings"
        owned={farm.buildings.length}
        summary={
          house ? (
            <>
              Farmstead on <b>field {fieldNumber(house.fieldId)}</b> · {wingsOf(farm).length} of {(house.slots ?? WING_SIDES).length} {(house.slots ?? WING_SIDES).length === 1 ? 'wing' : 'wings'} built
            </>
          ) : (
            'Start by placing your farmhouse on a field you own.'
          )
        }
      />
      {tab === 'buy' ? (
        <>
          <p className="muted small">Pick a building, then click inside a field you own to place it; it takes up part of that field. R rotates, Esc cancels.</p>
          <div className="grid-list">
            {[...buildingsOfKind('building'), ...buildingsOfKind('water')]
              .filter((t) => (t !== 'farmhouse' || !house) && !BUILDINGS[t].retired)
              .map((t) => {
                const b = BUILDINGS[t];
                const count = farm.buildings.filter((x) => x.type === t).length;
                const node = unlockedBy('building', t);
                return (
                  <ShopTile
                    key={t}
                    art={<TileArt id={buildingAsset(t)} size={72} />}
                    name={b.name}
                    description={b.description}
                    lockedBy={node && !farm.progress.learned.includes(node) ? TREE[node].name : null}
                    price={b.price}
                    disabled={t !== 'farmhouse' && !house}
                    note="Place the farmhouse first"
                    badge={count > 0 && <span className="badge">×{count}</span>}
                    action="Place"
                    onClick={() => place(t)}
                  />
                );
              })}
          </div>
          {house && <Farmstead g={g} />}
        </>
      ) : farm.buildings.length === 0 ? (
        <p className="muted small">No buildings yet. Start with the farmhouse under Buy.</p>
      ) : (
        <ul className="list">
          {farm.buildings.map((b) => (
            <li key={b.id} className={fresh.has(b.id) ? 'fresh' : ''}>
              <span className="icon-line">
                <AssetIcon id={buildingAsset(b.type)} size={28} /> {BUILDINGS[b.type].name}
                <span className="muted small">
                  {b.wing ? `${WING_LABEL[b.wing]} of the farmhouse` : `Field ${fieldNumber(b.fieldId)}`}
                </span>
                <ShowOnMap fieldId={b.fieldId} />
              </span>
              {b.type !== 'farmhouse' && (
                <ConfirmButton confirm={`Sure? Demolish for +${formatMoney(BUILDINGS[b.type].price * ECONOMY.demolishRefund)}`} onConfirm={() => send({ type: 'demolishBuilding', buildingId: b.id })}>
                  Demolish
                </ConfirmButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}


/** Wings built onto the farmhouse around its courtyard: pick one, then the side it goes on. */
function Farmstead({ g }: { g: GameView }) {
  const { farm } = g;
  const [chosen, setChosen] = useState<BuildingType | null>(null);
  const sides = freeSides(farm);
  const house = farmhouseOf(farm);
  const choose = (t: BuildingType) => {
    if (chosen === t) return setChosen(null);
    setChosen(t);
    // Bring the farmhouse into view beside the panel, where the wing's outline will show.
    const panel = document.querySelector('.panel')?.getBoundingClientRect();
    const left = panel && panel.right < window.innerWidth * 0.7 ? panel.right : 0;
    if (house) useStore.getState().map?.showSpot(house.lon, house.lat, left);
  };
  return (
    <>
      <h3>Farmstead</h3>
      <p className="muted small">
        Build onto the farmhouse around its courtyard: a wing on either side and one across the far end, as on an old four-winged farm.
        {sides.length === 0 && ' All three sides are built.'}
      </p>
      <div className="grid-list">
        {buildingsOfKind('wing').map((t) => {
          const b = BUILDINGS[t];
          const node = unlockedBy('building', t);
          const built = hasWing(farm, t);
          return (
            <ShopTile
              key={t}
              art={<TileArt id={buildingAsset(t)} size={72} />}
              name={b.name}
              description={b.description}
              lockedBy={node && !farm.progress.learned.includes(node) ? TREE[node].name : null}
              price={b.price}
              on={chosen === t}
              disabled={built || !sides.length || !house}
              note={built ? null : 'All sides are built'}
              badge={built && <span className="badge">Built</span>}
              action="Choose"
              onClick={() => choose(t)}
            />
          );
        })}
      </div>
      {chosen && !hasWing(farm, chosen) && sides.length > 0 && <WingPicker farm={farm} wing={chosen} sides={sides} onDone={() => setChosen(null)} />}
    </>
  );
}

/**
 * Where the chosen wing goes: a card pinned to the panel's bottom edge, so it stays in view
 * however far the list is scrolled, with a plan of the farmstead to pick a free side on. The
 * picked (or hovered) side is outlined on the map; Build puts the wing up.
 */
function WingPicker({ farm, wing, sides, onDone }: { farm: Farm; wing: BuildingType; sides: WingSide[]; onDone: () => void }) {
  const send = useStore((s) => s.send);
  const map = useStore((s) => s.map);
  const [side, setSide] = useState<WingSide>(sides[0]);
  const [hover, setHover] = useState<WingSide | null>(null);
  const at = sides.includes(side) ? side : sides[0];
  const shown = hover ?? at;
  useEffect(() => {
    map?.previewWing(shown);
    return () => map?.previewWing(null);
  }, [map, shown]);
  const b = BUILDINGS[wing];
  const build = () => void send({ type: 'buildWing', wing, side: at }).then((ok) => ok && onDone());
  return (
    <div className="node-detail wing-pick">
      <FarmsteadPlan farm={farm} free={sides} picked={at} hover={hover} onPick={setSide} onHover={setHover} />
      <div className="node-detail-body">
        <div className="node-detail-head">
          <strong>{b.name}</strong>
          <span className="muted small">{formatMoney(b.price)}</span>
        </div>
        <p className="small muted">Pick a side of the farmhouse; the wing’s outline shows on the map.</p>
        <div className="btn-row">
          {WING_SIDES.filter((s) => sides.includes(s)).map((s) => (
            <button key={s} className={`btn small ${s === at ? 'on' : ''}`} onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(null)} onClick={() => setSide(s)}>
              {SIDE_LABEL[s]}
            </button>
          ))}
        </div>
        <div className="btn-row">
          <button className="btn primary" onClick={build}>
            Build {WING_LABEL[at].toLowerCase()}
          </button>
          <button className="btn" onClick={onDone}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/** Where each part stands on the plan: metres in the farmhouse's frame (`WING_SLOTS`), flipped so the house is at the bottom. */
const PLAN: Record<WingSide | 'house', { x: number; y: number; width: number; height: number }> = {
  house: { x: -11, y: 32, width: 22, height: 12 },
  left: { x: -21, y: 10, width: 10, height: 34 },
  right: { x: 11, y: 10, width: 10, height: 34 },
  back: { x: -17, y: 0, width: 34, height: 10 },
};

/** A small plan of the farmstead from above: the farmhouse, the wings built, and the free sides to click. */
function FarmsteadPlan(props: { farm: Farm; free: WingSide[]; picked: WingSide; hover: WingSide | null; onPick: (s: WingSide) => void; onHover: (s: WingSide | null) => void }) {
  const { farm, free, picked, hover, onPick, onHover } = props;
  return (
    <svg className="farmstead-plan" viewBox="-23 -2 46 48" width={92} height={96} aria-label="Plan of the farmstead">
      <rect x={-11} y={10} width={22} height={22} className="plan-yard" />
      <rect {...PLAN.house} rx={1.5} style={{ fill: BUILDINGS.farmhouse.roof }}>
        <title>Farmhouse</title>
      </rect>
      {WING_SIDES.map((s) => {
        const built = farm.buildings.find((x) => x.wing === s);
        if (built)
          return (
            <rect key={s} {...PLAN[s]} rx={1.5} style={{ fill: BUILDINGS[built.type].roof }}>
              <title>{BUILDINGS[built.type].name}</title>
            </rect>
          );
        if (!free.includes(s)) return null;
        return (
          <rect
            key={s}
            {...PLAN[s]}
            rx={1.5}
            className={`plan-free ${s === picked ? 'on' : ''} ${s === hover ? 'hover' : ''}`}
            onClick={() => onPick(s)}
            onMouseEnter={() => onHover(s)}
            onMouseLeave={() => onHover(null)}
          >
            <title>{SIDE_LABEL[s]}</title>
          </rect>
        );
      })}
    </svg>
  );
}

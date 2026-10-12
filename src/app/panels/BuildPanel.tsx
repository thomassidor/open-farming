import { useState } from 'react';
import { BUILDINGS, ECONOMY, WING_SIDES, buildingsOfKind, type BuildingType, type WingSide } from '../../sim/data';
import { formatMoney } from '../../sim/economy';
import { farmhouseOf, freeSides, hasWing, wingsOf } from '../../sim/farmstead';
import { fieldLabel as fieldNumber } from '../../sim/query';
import { buildingAsset } from '../../assets';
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
              .filter((t) => t !== 'farmhouse' || !house)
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
                    priceLabel={b.price ? `Place · ${formatMoney(b.price)}` : 'Place · free'}
                    disabled={t !== 'farmhouse' && !house}
                    note="Place the farmhouse first"
                    badge={count > 0 && <span className="badge">×{count}</span>}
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
  const send = useStore((s) => s.send);
  const map = useStore((s) => s.map);
  const [chosen, setChosen] = useState<BuildingType | null>(null);
  const sides = freeSides(farm);
  const house = farmhouseOf(farm);
  const preview = (side: WingSide | null) => map?.previewWing(side);
  const build = (wing: BuildingType, side: WingSide) => {
    preview(null);
    void send({ type: 'buildWing', wing, side }).then((ok) => ok && setChosen(null));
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
              onClick={() => setChosen(chosen === t ? null : t)}
            />
          );
        })}
      </div>
      {chosen && !hasWing(farm, chosen) && (
        <div className="btn-row">
          <span className="small">Where should the {BUILDINGS[chosen].name.toLowerCase()} go?</span>
          {WING_SIDES.filter((side) => sides.includes(side)).map((side) => (
            <button key={side} className="btn small" onMouseEnter={() => preview(side)} onMouseLeave={() => preview(null)} onClick={() => build(chosen, side)}>
              {SIDE_LABEL[side]}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

import { BUILDINGS, ECONOMY, type BuildingType } from '../../sim/data';
import { demolishBuilding } from '../../sim/commands';
import { formatMoney } from '../../sim/economy';
import { buildingAsset } from '../../assets';
import { useGame, useStore } from '../store';
import { AssetIcon, ConfirmButton, ShopTile, TileArt } from '../ui';
import { TREE, unlockedBy } from '../../sim/progress';

export function BuildPanel() {
  const g = useGame();
  const act = useStore((s) => s.act);
  const hasHouse = g.buildings.some((b) => b.type === 'farmhouse');

  const place = (type: BuildingType) => {
    const st = useStore.getState();
    const rotation = g.homeFieldId ? st.map?.fieldRotation(g.homeFieldId) ?? 0 : 0;
    useStore.setState({ placing: { type, rotation }, panel: null });
    st.map?.setPlacement(type, rotation);
  };

  return (
    <>
      <div className="grid-list">
        {(Object.keys(BUILDINGS) as BuildingType[])
          .filter((t) => t !== 'farmhouse' || !hasHouse)
          .map((t) => {
            const b = BUILDINGS[t];
            const count = g.buildings.filter((x) => x.type === t).length;
            const node = unlockedBy('building', t);
            return (
              <ShopTile
                key={t}
                art={<TileArt id={buildingAsset(t)} size={72} />}
                name={b.name}
                description={b.description}
                lockedBy={node && !g.progress.learned.includes(node) ? TREE[node].name : null}
                price={b.price}
                disabled={t !== 'farmhouse' && !hasHouse}
                badge={count > 0 && <span className="badge">×{count}</span>}
                onClick={() => place(t)}
              />
            );
          })}
      </div>
      {g.buildings.length > 0 && (
        <>
          <h3>Your buildings</h3>
          <ul className="list">
            {g.buildings.map((b) => (
              <li key={b.id}>
                <span className="icon-line">
                  <AssetIcon id={buildingAsset(b.type)} size={28} /> {BUILDINGS[b.type].name}
                </span>
                {b.type !== 'farmhouse' && (
                  <ConfirmButton confirm={`Sure? Demolish for +${formatMoney(BUILDINGS[b.type].price * ECONOMY.demolishRefund)}`} onConfirm={() => act((s) => demolishBuilding(s, b.id))}>
                    Demolish
                  </ConfirmButton>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="muted small">Tip: press R to rotate while placing. Buildings take up part of the field they stand on.</p>
    </>
  );
}

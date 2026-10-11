import { BUILDINGS, type BuildingType } from '../../sim/data';
import { demolishBuilding } from '../../sim/commands';
import { formatMoney } from '../../sim/economy';
import { buildingAsset } from '../../assets';
import { useGame, useStore } from '../store';
import { AssetIcon, LockedNote, TileArt, openFarmBook } from '../ui';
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
            if (node && !g.progress.learned.includes(node)) {
              return (
                <button key={t} className="tile locked" onClick={openFarmBook} title="Open the farm book">
                  <TileArt id={buildingAsset(t)} size={72} />
                  <strong>{b.name}</strong>
                  <span className="muted small">{b.description}</span>
                  <LockedNote node={TREE[node].name} />
                </button>
              );
            }
            return (
              <button key={t} className="tile" disabled={g.money < b.price || (t !== 'farmhouse' && !hasHouse)} onClick={() => place(t)}>
                <TileArt id={buildingAsset(t)} size={72} />
                <strong>{b.name}</strong>
                <span className="muted small">{b.description}</span>
                <span className="price">{b.price ? formatMoney(b.price) : 'Free'}</span>
                {count > 0 && <span className="badge">×{count}</span>}
              </button>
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
                  <button className="btn ghost small danger" onClick={() => act((s) => demolishBuilding(s, b.id))}>
                    Demolish
                  </button>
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

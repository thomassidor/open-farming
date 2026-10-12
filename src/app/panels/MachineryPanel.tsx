import { MACHINES, type MachineType } from '../../sim/data';
import { machinePrice, machineSlots } from '../../sim/rules';
import { formatMoney, resaleValue } from '../../sim/economy';
import { serviceCost } from '../../sim/farmstead';
import { JOB_LABEL } from '../../sim/labels';
import { useGame, useStore } from '../store';
import { AssetIcon, ConfirmButton, LevelBar, PriceButton, ShopTile, TileArt } from '../ui';
import { TREE, unlockedBy } from '../../sim/progress';
import { machineAsset } from '../../assets';

function describe(t: MachineType) {
  const m = MACHINES[t];
  if (t.startsWith('tractor')) return `Pulls implements${m.capacity > 1 ? `, ${m.capacity}× faster` : ''}.`;
  return `${m.capacity} ha/hour${m.needsTractor ? ' · needs a tractor' : ' · self-propelled'}`;
}

export function MachineryPanel() {
  const g = useGame();
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  const slots = machineSlots(farm);
  return (
    <>
      <p className="muted small">
        Your own machines are cheap to run (fuel only), while contractors charge per hectare and are booked up in busy seasons. Machines wear as they work: worn ones are slower and may break down, so service them now and then. You have room for {farm.machines.length}/{slots} machines; build a machine shed for more.
      </p>
      <div className="grid-list">
        {(Object.keys(MACHINES) as MachineType[]).map((t) => {
          const m = MACHINES[t];
          const price = machinePrice(w, farm, t);
          const node = unlockedBy('machine', t);
          return (
            <ShopTile
              key={t}
              art={<TileArt id={machineAsset(t)} ground="p-stubble" size={56} />}
              name={m.name}
              description={describe(t)}
              lockedBy={node && !farm.progress.learned.includes(node) ? TREE[node].name : null}
              price={price}
              priceLabel={
                <>
                  {price < m.price && <s className="muted">{formatMoney(m.price)}</s>} {formatMoney(price)}
                </>
              }
              disabled={farm.machines.length >= slots}
              onClick={() => send({ type: 'buyMachine', machine: t })}
            />
          );
        })}
      </div>
      {farm.machines.length > 0 && (
        <>
          <h3>Your machines</h3>
          <ul className="list">
            {farm.machines.map((m) => {
              const job = m.jobId ? farm.jobs[m.jobId] : null;
              return (
                <li key={m.id}>
                  <span className="icon-line">
                    <AssetIcon id={machineAsset(m.type)} size={26} /> {MACHINES[m.type].name}
                  </span>
                  <span className="muted small">
                    {job ? `${JOB_LABEL[job.kind]}ing…` : 'Idle'} · {Math.round(m.hours)} h
                  </span>
                  <LevelBar value={m.condition} warnBelow={0.5} label={`Condition ${Math.round(m.condition * 100)}%`} />
                  <span className="inline">
                    <PriceButton price={serviceCost(farm, m)} disabled={!!job || m.condition > 0.995} onClick={() => send({ type: 'repairMachine', machineId: m.id })}>
                      {m.condition > 0.995 ? 'Like new' : `Service ${formatMoney(serviceCost(farm, m))}`}
                    </PriceButton>
                    <ConfirmButton className="btn ghost small" disabled={!!job} confirm={`Sure? Sell for ${formatMoney(resaleValue(m))}`} onConfirm={() => send({ type: 'sellMachine', machineId: m.id })}>
                      Sell {formatMoney(resaleValue(m))}
                    </ConfirmButton>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

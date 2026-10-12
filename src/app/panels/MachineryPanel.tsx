import { MACHINES, type MachineType } from '../../sim/data';
import { buyMachine, machinePrice, machineSlots, repairMachine, sellMachine } from '../../sim/commands';
import { formatMoney, repairCost, resaleValue } from '../../sim/economy';
import { JOB_LABEL } from '../../sim/jobs';
import { useGame, useStore } from '../store';
import { Bar, AssetIcon, LockedNote, TileArt, openFarmBook } from '../ui';
import { TREE, unlockedBy } from '../../sim/progress';
import { machineAsset } from '../../assets';

function describe(t: MachineType) {
  const m = MACHINES[t];
  if (t.startsWith('tractor')) return `Pulls implements${m.capacity > 1 ? `, ${m.capacity}× faster` : ''}.`;
  return `${m.capacity} ha/hour${m.needsTractor ? ' · needs a tractor' : ' · self-propelled'}`;
}

export function MachineryPanel() {
  const g = useGame();
  const act = useStore((s) => s.act);
  const slots = machineSlots(g);
  return (
    <>
      <p className="muted small">
        Your own machines are cheap to run (fuel only), while contractors charge per hectare and are booked up in busy seasons. Machines wear as they work: worn ones are slower and may break down, so service them now and then. You have room for {g.machines.length}/{slots} machines; build a machine shed for more.
      </p>
      <div className="grid-list">
        {(Object.keys(MACHINES) as MachineType[]).map((t) => {
          const m = MACHINES[t];
          const price = machinePrice(g, t);
          const node = unlockedBy('machine', t);
          if (node && !g.progress.learned.includes(node)) {
            return (
              <button key={t} className="tile locked" onClick={openFarmBook} title="Open the farm book">
                <TileArt id={machineAsset(t)} ground="p-stubble" size={56} />
                <strong>{m.name}</strong>
                <span className="muted small">{describe(t)}</span>
                <LockedNote node={TREE[node].name} />
              </button>
            );
          }
          return (
            <button key={t} className="tile" disabled={g.money < price || g.machines.length >= slots} onClick={() => act((s) => buyMachine(s, t))}>
              <TileArt id={machineAsset(t)} ground="p-stubble" size={56} />
              <strong>{m.name}</strong>
              <span className="muted small">{describe(t)}</span>
              <span className="price">
                {price < m.price && <s className="muted">{formatMoney(m.price)}</s>} {formatMoney(price)}
              </span>
            </button>
          );
        })}
      </div>
      {g.machines.length > 0 && (
        <>
          <h3>Your machines</h3>
          <ul className="list">
            {g.machines.map((m) => {
              const job = m.jobId ? g.jobs[m.jobId] : null;
              return (
                <li key={m.id}>
                  <span className="icon-line">
                    <AssetIcon id={machineAsset(m.type)} size={26} /> {MACHINES[m.type].name}
                  </span>
                  <span className="muted small">
                    {job ? `${JOB_LABEL[job.kind]}ing…` : 'Idle'} · {Math.round(m.hours)} h
                  </span>
                  <Bar value={m.condition} color={m.condition > 0.5 ? 'var(--green)' : 'var(--warn)'} label={`Condition ${Math.round(m.condition * 100)}%`} />
                  <span className="inline">
                    <button className="btn small" disabled={!!job || m.condition > 0.995 || g.money < repairCost(m)} onClick={() => act((s) => repairMachine(s, m.id))}>
                      {m.condition > 0.995 ? 'Like new' : `Service ${formatMoney(repairCost(m))}`}
                    </button>
                    <button className="btn ghost small" disabled={!!job} onClick={() => act((s) => sellMachine(s, m.id))}>
                      Sell {formatMoney(resaleValue(m))}
                    </button>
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

import { useState } from 'react';
import { MACHINES, haPerHour, type MachineType } from '../../sim/data';
import { machinePrice, machineSlots } from '../../sim/rules';
import { formatMoney, resaleValue } from '../../sim/economy';
import { serviceCost } from '../../sim/farmstead';
import { JOB_LABEL } from '../../sim/labels';
import { useGame, useStore } from '../store';
import { AssetIcon, ConfirmButton, LevelBar, PriceButton, ShopTabs, ShopTile, TileArt, useFreshIds, useShopTab } from '../ui';
import { TREE, unlockedBy } from '../../sim/progress';
import { machineAsset } from '../../assets';
import { QueueList } from '../fieldUi';
import { Diesel } from '../diesel';
import type { Machine } from '../../sim/state';

function describe(t: MachineType) {
  const m = MACHINES[t];
  if (m.tractor) return (m.pull ?? 1) < 1 ? `Pulls implements at ${Math.round((m.pull ?? 1) * 100)}% of their top speed.` : 'Pulls implements at their top speed.';
  if (m.note) return `${m.note} · needs a tractor`;
  return `${m.width} m wide, up to ${m.workKmh} km/h (${+haPerHour(m).toFixed(1)} ha/hour)${m.needsTractor ? ' · needs a tractor' : ' · self-propelled'}`;
}

export function MachineryPanel() {
  const g = useGame();
  const { w, farm } = g;
  const send = useStore((s) => s.send);
  const slots = machineSlots(farm);
  const full = farm.machines.length >= slots;
  const house = farm.buildings.some((b) => b.type === 'farmhouse');
  const hasShed = farm.buildings.some((b) => b.type === 'machineShed');
  const [tab, setTab] = useShopTab(farm.machines.length);
  const [bought, setBought] = useState<MachineType | null>(null);
  const fresh = useFreshIds(farm.machines.map((m) => m.id));
  const buy = (t: MachineType) => void send({ type: 'buyMachine', machine: t }).then((ok) => ok && setBought(t));
  return (
    <>
      <Diesel g={g} />
      <ShopTabs
        tab={tab}
        onTab={setTab}
        yours="Your machines"
        owned={farm.machines.length}
        summary={
          !house ? (
            'Machines are kept at the farmstead: place your farmhouse first.'
          ) : (
            <>
              Room for <b>{farm.machines.length}/{slots}</b> machines in the farmyard{hasShed && ' and sheds'}.{full && ' Build a machine shed for more.'}
            </>
          )
        }
      />
      {tab === 'buy' ? (
        <>
          <p className="muted small">Contractors charge per hectare and are booked up in busy seasons; your own machines only cost their diesel and upkeep. New machines are kept at the farmstead.</p>
          {bought && (
            <p className="small">
              ✓ {MACHINES[bought].name} bought, waiting in the farmyard.{' '}
              <button className="link show-link" onClick={() => setTab('yours')}>
                See your machines
              </button>
            </p>
          )}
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
                  disabled={full}
                  note={!house ? 'Place the farmhouse first' : full ? 'No room: build a machine shed' : null}
                  badge={owned(farm.machines, t) > 0 && <span className="badge">×{owned(farm.machines, t)}</span>}
                  action="Buy"
                  onClick={() => buy(t)}
                />
              );
            })}
          </div>
        </>
      ) : farm.machines.length === 0 ? (
        <p className="muted small">No machines yet. Until you buy some, contractors do the field work for you.</p>
      ) : (
        <>
          <ul className="list">
            {farm.machines.map((m) => {
              const job = m.jobId ? farm.jobs[m.jobId] : null;
              return (
                <li key={m.id} className={fresh.has(m.id) ? 'fresh' : ''}>
                  <span className="icon-line">
                    <AssetIcon id={machineAsset(m.type)} size={26} /> {MACHINES[m.type].name}
                  </span>
                  <span className="muted small">
                    {job ? `${JOB_LABEL[job.kind]}ing…` : 'In the farmyard'} · {Math.round(m.hours)} h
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
          {!!farm.queue?.length && (
            <>
              <h4>Queued work</h4>
              <QueueList w={w} farm={farm} />
            </>
          )}
          <p className="muted small">Queue work from a field’s pane while your machines are out; it starts by itself when they are free. Machines wear as they work: worn ones are slower and may break down, so service them now and then.</p>
        </>
      )}
    </>
  );
}

const owned = (machines: Machine[], t: MachineType) => machines.filter((m) => m.type === t).length;

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as maplibregl from 'maplibre-gl';
import { BUILDINGS, ECONOMY, MACHINES, SPECIES } from '../sim/data';
import { demolishBuilding, machineSlots, relocateCost } from '../sim/commands';
import { formatMoney, storageCapacity, storageUsed } from '../sim/economy';
import { herdsAt } from '../sim/animals';
import { jobStint } from '../sim/jobs';
import type { GameState } from '../sim/state';
import type { MapPick } from '../map/MapView';
import { dispatchFor } from '../geo/dispatch';
import { useStore } from './store';
import { fieldName, jobWhat, waitingReason } from './jobText';
import { AssetIcon } from './ui';
import { animalAsset, buildingAsset, jobAsset } from '../assets';

/** A popup title with the picture the player clicked on the map. */
function Head({ icon, size = 30, children }: { icon: string | null; size?: number; children: ReactNode }) {
  return (
    <div className="popup-head">
      {icon && <AssetIcon id={icon} size={size} />}
      <h4>{children}</h4>
    </div>
  );
}

/** A small card on the map explaining the icon the player clicked. */
export function MapPopup() {
  const picked = useStore((s) => s.picked);
  const map = useStore((s) => s.map);
  useStore((s) => s.rev);
  const [el] = useState(() => document.createElement('div'));

  useEffect(() => {
    if (!map || !picked) return;
    const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: false, offset: 18, maxWidth: '260px', className: 'map-popup' })
      .setDOMContent(el)
      .setLngLat(picked.at)
      .addTo(map.map);
    const onClose = () => {
      if (useStore.getState().picked === picked) useStore.setState({ picked: null });
    };
    popup.on('close', onClose);
    return () => {
      popup.off('close', onClose);
      popup.remove();
    };
  }, [map, picked, el]);

  const g = useStore.getState().game;
  if (!picked || !g) return null;
  return createPortal(<PickInfo g={g} pick={picked.pick} />, el);
}

function openField(id: string) {
  const st = useStore.getState();
  st.map?.setSelected(id);
  useStore.setState({ selectedFieldId: id, picked: null });
}

function PickInfo({ g, pick }: { g: GameState; pick: MapPick }) {
  const region = useStore((s) => s.region);
  switch (pick.pick) {
    case 'yard': {
      const yard = region ? dispatchFor(region).yards[pick.index] : null;
      const out = Object.values(g.jobs).filter((j) => j.contractor && yard && j.from && j.from[0] === yard[0] && j.from[1] === yard[1]);
      return (
        <>
          <Head icon="mk-yard">Contractor yard</Head>
          <p>Hired machines set off from here and drive back when the work is done.</p>
          {out.map((j) => (
            <p key={j.id} className="muted">
              Out now: {jobWhat(j)} {fieldName(j.fieldId)}
            </p>
          ))}
        </>
      );
    }
    case 'waiting': {
      const job = g.jobs[pick.jobId];
      if (!job) return <p>The machines have set off.</p>;
      return (
        <>
          <Head icon="mk-waiting">Work waiting</Head>
          <p>
            {job.contractor ? 'A contractor is booked for' : 'Your machines are booked for'} {jobWhat(job)} {fieldName(job.fieldId)}.
          </p>
          <p className="muted">{waitingReason(g, job)}</p>
          <button className="btn small" onClick={() => openField(job.fieldId)}>
            Open field
          </button>
        </>
      );
    }
    case 'machine': {
      const job = g.jobs[pick.jobId];
      if (!job || pick.home) {
        return (
          <>
            <Head icon={job ? jobAsset(g, job) : null}>{pick.contractor ? "Contractor's machine" : 'Your machine'}</Head>
            <p>Work done. Driving back to {pick.contractor ? 'the contractor yard' : 'the farm'}.</p>
          </>
        );
      }
      const own = job.machineIds.map((id) => g.machines.find((m) => m.id === id)).filter((m) => !!m);
      const title = job.contractor
        ? `Contractor's ${job.sprite === 'combine' ? 'combine harvester' : 'tractor'}`
        : `Your ${own.map((m) => MACHINES[m.type].name.toLowerCase()).join(' with ')}`;
      const stint = jobStint(g, job, 1);
      const status =
        job.travelH > 0
          ? `On the way to ${fieldName(job.fieldId)}.`
          : stint.work === 0
            ? `Parked at ${fieldName(job.fieldId)}. ${waitingReason(g, job)}`
            : `${capital(jobWhat(job))} ${fieldName(job.fieldId)} · ${Math.round(job.progress * 100)}% done.`;
      return (
        <>
          <Head icon={jobAsset(g, job)}>{title}</Head>
          <p>{status}</p>
          <button className="btn small" onClick={() => openField(job.fieldId)}>
            Open field
          </button>
        </>
      );
    }
    case 'building':
      return <BuildingInfo key={pick.buildingId} g={g} id={pick.buildingId} />;
    case 'herd': {
      const h = g.herds.find((x) => x.id === pick.herdId);
      if (!h) return <p>These animals have moved.</p>;
      const sp = SPECIES[h.species];
      return (
        <>
          <Head icon={animalAsset(h.species)} size={24}>
            {h.count} {(h.count === 1 ? sp.name : sp.plural).toLowerCase()}
          </Head>
          <p>
            Grazing {fieldName(h.location.id)} · health {Math.round(h.health * 100)}%
          </p>
          <button className="btn small" onClick={() => {
              useStore.setState({ picked: null });
              useStore.getState().setPanel('animals');
            }}>
            Manage animals…
          </button>
        </>
      );
    }
  }
}

/** What a building is and holds, with moving and demolishing. */
function BuildingInfo({ g, id }: { g: GameState; id: string }) {
  const act = useStore((s) => s.act);
  const [confirm, setConfirm] = useState(false);
  const b = g.buildings.find((x) => x.id === id);
  if (!b) return <p>This building is gone.</p>;
  const def = BUILDINGS[b.type];
  const herds = herdsAt(g, 'building', b.id);
  const move = () => {
    const st = useStore.getState();
    useStore.setState({ placing: { type: b.type, rotation: b.rotation, moving: b.id }, picked: null });
    st.map?.setPlacement(b.type, b.rotation, b.id);
  };
  const refund = def.price * ECONOMY.demolishRefund;
  return (
    <>
      <Head icon={buildingAsset(b.type)} size={40}>{def.name}</Head>
      <p>{def.description}</p>
      {def.storage > 0 && (
        <p className="muted">
          Farm storage: {Math.round(storageUsed(g))} of {Math.round(storageCapacity(g))} t used
        </p>
      )}
      {def.machineSlots > 0 && (
        <p className="muted">
          Machine room: {g.machines.length} of {machineSlots(g)} places used
        </p>
      )}
      {herds.map((h) => (
        <p key={h.id} className="muted">
          Inside: {h.count} {(h.count === 1 ? SPECIES[h.species].name : SPECIES[h.species].plural).toLowerCase()}
        </p>
      ))}
      {confirm ? (
        <div className="btn-row">
          <button className="btn small danger" onClick={() => {
              if (act((s) => demolishBuilding(s, b.id))) useStore.setState({ picked: null });
            }}>
            Demolish · +{formatMoney(refund)}
          </button>
          <button className="btn small ghost" onClick={() => setConfirm(false)}>
            Keep it
          </button>
        </div>
      ) : (
        <div className="btn-row">
          <button className="btn small" disabled={g.money < relocateCost(b.type)} onClick={move}>
            Move… · {formatMoney(relocateCost(b.type))}
          </button>
          {b.type !== 'farmhouse' && (
            <button className="btn small ghost danger" onClick={() => setConfirm(true)}>
              Demolish…
            </button>
          )}
        </div>
      )}
    </>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

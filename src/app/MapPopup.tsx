import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as maplibregl from 'maplibre-gl';
import { BUILDINGS, ECONOMY, MACHINES } from '../sim/data';
import { machineSlots, relocateCost } from '../sim/rules';
import { formatMoney, storageCapacity, storageUsed } from '../sim/economy';
import { animalUnits, grazersOn, herdsAt, waterCapacity } from '../sim/animals';
import { fillOf, hasWell, isTrough } from '../sim/provisions';
import { jobStint } from '../sim/work';
import type { MapPick } from '../map/MapView';
import { dispatchFor } from '../geo/dispatch';
import { gameView, useStore, type GameView } from './store';
import { setDownHives } from './PlacementBar';
import { fieldSigns, waitingReason } from '../sim/advice';
import { fieldName, herdLabel, jobWhat } from '../sim/labels';
import { AssetIcon, PriceButton } from './ui';
import { animalAsset, buildingAsset, jobAsset, signAsset } from '../assets';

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

  const g = gameView();
  if (!picked || !g) return null;
  return createPortal(<PickInfo g={g} pick={picked.pick} />, el);
}

function openField(id: string) {
  useStore.setState({ picked: null });
  useStore.getState().selectField(id);
}

function PickInfo({ g, pick }: { g: GameView; pick: MapPick }) {
  const { w, farm } = g;
  const region = useStore((s) => s.region);
  switch (pick.pick) {
    case 'yard': {
      const yard = region ? dispatchFor(region).yards[pick.index] : null;
      const out = Object.values(farm.jobs).filter((j) => j.contractor && yard && j.from && j.from[0] === yard[0] && j.from[1] === yard[1]);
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
      const job = farm.jobs[pick.jobId];
      if (!job) return <p>The machines have set off.</p>;
      return (
        <>
          <Head icon="mk-waiting">Work waiting</Head>
          <p>
            {job.contractor ? 'A contractor is booked for' : 'Your machines are booked for'} {jobWhat(job)} {fieldName(job.fieldId)}.
          </p>
          <p className="muted">{waitingReason(w, job)}</p>
          <button className="btn small" onClick={() => openField(job.fieldId)}>
            Open field
          </button>
        </>
      );
    }
    case 'sign': {
      const f = farm.fields[pick.fieldId];
      const signs = f ? fieldSigns(w, farm, f) : [];
      return (
        <>
          <Head icon={signs.length ? signAsset(signs[0].kind) : null}>{fieldName(pick.fieldId).replace(/^f/, 'F')}</Head>
          {signs.length ? (
            <ul className="sign-list">
              {signs.map((x) => (
                <li key={x.kind}>
                  <AssetIcon id={signAsset(x.kind)} size={20} /> {x.text}
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing needs doing here just now.</p>
          )}
          <button className="btn small" onClick={() => openField(pick.fieldId)}>
            Open field
          </button>
        </>
      );
    }
    case 'machine': {
      const job = farm.jobs[pick.jobId];
      if (!job || pick.home) {
        return (
          <>
            <Head icon={job ? jobAsset(farm, job) : null}>{pick.contractor ? "Contractor's machine" : 'Your machine'}</Head>
            <p>Work done. Driving back to {pick.contractor ? 'the contractor yard' : 'the farm'}.</p>
          </>
        );
      }
      const own = job.machineIds.map((id) => farm.machines.find((m) => m.id === id)).filter((m) => !!m);
      const title = job.contractor
        ? `Contractor's ${job.sprite === 'combine' ? 'combine harvester' : 'tractor'}`
        : `Your ${own.map((m) => MACHINES[m.type].name.toLowerCase()).join(' with ')}`;
      const stint = jobStint(w, job, 1);
      const status =
        job.travelH > 0
          ? `On the way to ${fieldName(job.fieldId)}.`
          : stint.work === 0
            ? `Parked at ${fieldName(job.fieldId)}. ${waitingReason(w, job)}`
            : `${capital(jobWhat(job))} ${fieldName(job.fieldId)} · ${Math.round(job.progress * 100)}% done.`;
      return (
        <>
          <Head icon={jobAsset(farm, job)}>{title}</Head>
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
      const h = farm.herds.find((x) => x.id === pick.herdId);
      if (!h) return <p>These animals have moved.</p>;
      return (
        <>
          <Head icon={animalAsset(h.species)} size={24}>
            {herdLabel(h.species, h.count)}
          </Head>
          <p>
            {h.species === 'bees' ? 'On' : 'Grazing'} {fieldName(h.location.id)} · health {Math.round(h.health * 100)}%
          </p>
          <div className="btn-row">
            {h.species === 'bees' && (
              <button className="btn small" onClick={() => setDownHives(h.id)}>
                Move hives
              </button>
            )}
            <button className="btn small" onClick={() => {
                useStore.setState({ picked: null });
                useStore.getState().setPanel('animals');
              }}>
              Manage animals…
            </button>
          </div>
        </>
      );
    }
  }
}

/** What a building is and holds, with moving and demolishing. */
function BuildingInfo({ g, id }: { g: GameView; id: string }) {
  const { farm } = g;
  const send = useStore((s) => s.send);
  const [confirm, setConfirm] = useState(false);
  const b = farm.buildings.find((x) => x.id === id);
  if (!b) return <p>This building is gone.</p>;
  const def = BUILDINGS[b.type];
  const herds = herdsAt(farm, 'building', b.id);
  const move = () => {
    useStore.setState({ picked: null });
    useStore.getState().setPlacing({ type: b.type, rotation: b.rotation, moving: b.id });
  };
  const refund = def.price * ECONOMY.demolishRefund;
  const verb = b.type === 'pond' ? 'Fill in' : b.type === 'well' ? 'Cap' : def.kind === 'water' ? 'Remove' : 'Demolish';
  const cap = def.water ? waterCapacity(farm, b.fieldId) : 0;
  const need = def.water ? animalUnits(grazersOn(farm, b.fieldId)) : 0;
  return (
    <>
      <Head icon={buildingAsset(b.type)} size={40}>{def.name}</Head>
      <p>{def.description}</p>
      {b.wing && <p className="muted">A wing of the farmhouse; it moves with the house.</p>}
      {def.storage > 0 && (
        <p className="muted">
          Farm storage: {Math.round(storageUsed(farm))} of {Math.round(storageCapacity(farm))} t used
        </p>
      )}
      {def.machineSlots > 0 && (
        <p className="muted">
          Machine room: {farm.machines.length} of {machineSlots(farm)} places used
        </p>
      )}
      {def.water && (
        <p className="muted">
          {cap === Infinity ? 'The field has natural water too.' : `Water on this field for ${Math.round(cap)} cows; the animals here need ${Math.round(need)}.`}
        </p>
      )}
      {isTrough(b) && <p className={fillOf(b) < 0.15 ? 'warn' : 'muted'}>{hasWell(farm, b.fieldId) ? 'Kept full by the well.' : `${Math.round(fillOf(b) * 100)}% full.`}</p>}
      {herds.map((h) => (
        <p key={h.id} className="muted">
          Inside: {herdLabel(h.species, h.count)}
        </p>
      ))}
      {confirm ? (
        <div className="btn-row">
          <button className="btn small danger" onClick={() => {
              void send({ type: 'demolishBuilding', buildingId: b.id }).then((ok) => ok && useStore.setState({ picked: null }));
            }}>
            {verb} · +{formatMoney(refund)}
          </button>
          <button className="btn small ghost" onClick={() => setConfirm(false)}>
            Keep it
          </button>
        </div>
      ) : (
        <div className="btn-row">
          {def.movable !== false && !b.wing && (
            <PriceButton price={relocateCost(b.type)} onClick={move}>
              Move… · {formatMoney(relocateCost(b.type))}
            </PriceButton>
          )}
          {b.type !== 'farmhouse' && (
            <button className="btn small ghost danger" onClick={() => setConfirm(true)}>
              {verb}…
            </button>
          )}
        </div>
      )}
    </>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

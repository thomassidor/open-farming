import type { ReactNode } from 'react';
import { CROPS } from '../../sim/data';
import { expectedYield } from '../../sim/crops';
import { needsCare } from '../../sim/protection';
import { fieldLabel, hiveCount } from '../../sim/query';
import type { FieldState } from '../../sim/state';
import { absDay, farmPlan, shortDay } from '../../sim/planning';
import { fieldReadiness, pastureNotes, progressOf, type PastureNote, type Readiness } from '../../sim/advice';
import { grazersOn, herdsAt } from '../../sim/animals';
import { HerdLine, PastureMeters, PastureNoteLines, SeasonStrip } from '../fieldUi';
import { useGame, useStore, type GameView } from '../store';
import { TextureSwatch, t1 } from '../ui';
import { patternId } from '../../assets';

const ha = (list: FieldState[]) => list.reduce((t, f) => t + f.ha, 0);
const byNumber = (a: FieldState, b: FieldState) => Number(a.id.slice(1)) - Number(b.id.slice(1));

/**
 * Every field the farm works, in two groups: crop fields and pastures. A field never holds a
 * crop and grazing animals at once (the sim refuses it), so animals on a field make it a pasture.
 * Fields that need you come first in each group.
 */
export function FieldsPanel() {
  const g = useGame();
  const { w, farm } = g;
  const selected = useStore((s) => s.selectedFieldId);
  const all = Object.values(farm.fields);
  const isPasture = (f: FieldState) => grazersOn(farm, f.id).length > 0;
  // Worked out once per field, not on every comparison.
  const ready = new Map(all.map((f) => [f.id, fieldReadiness(farm, f)]));
  const rank = (f: FieldState) => ready.get(f.id)?.rank ?? 9;
  const crops = all.filter((f) => !isPasture(f)).sort((a, b) => rank(a) - rank(b) || byNumber(a, b));
  const notes = new Map(all.filter(isPasture).map((f) => [f.id, pastureNotes(w, farm, f)]));
  const trouble = (f: FieldState) => (notes.get(f.id)?.some((n) => n.warn) || rank(f) < 3 ? 0 : 1);
  const pastures = all.filter(isPasture).sort((a, b) => trouble(a) - trouble(b) || byNumber(a, b));
  const owned = all.filter((f) => f.tenure === 'owned');
  const leased = all.filter((f) => f.tenure !== 'owned');
  const waiting = crops.filter((f) => rank(f) < 3).length;
  const animals = pastures.reduce((t, f) => t + grazersOn(farm, f.id).reduce((n, h) => n + h.count, 0), 0);
  const unwell = pastures.filter((f) => trouble(f) === 0).length;

  return (
    <>
      <p className="muted small">
        {all.length} {all.length === 1 ? 'field' : 'fields'} · {ha(all).toFixed(1)} ha ({ha(owned).toFixed(1)} ha owned
        {leased.length > 0 && `, ${ha(leased).toFixed(1)} ha leased`})
      </p>
      {crops.length > 0 && (
        <FieldGroup kind="crop" title="Crops" fields={crops} note={waiting > 0 ? `${waiting} ready for work` : null}>
          {crops.map((f) => (
            <CropRow key={f.id} g={g} f={f} ready={ready.get(f.id) ?? null} on={f.id === selected} />
          ))}
        </FieldGroup>
      )}
      {pastures.length > 0 && (
        <FieldGroup kind="pasture" title="Pasture" fields={pastures} extra={`${animals} ${animals === 1 ? 'animal' : 'animals'}`} note={unwell > 0 ? `${unwell} need${unwell === 1 ? 's' : ''} you` : null}>
          {pastures.map((f) => (
            <PastureRow key={f.id} g={g} f={f} ready={ready.get(f.id) ?? null} notes={notes.get(f.id) ?? []} on={f.id === selected} />
          ))}
        </FieldGroup>
      )}
    </>
  );
}

/** A heading with the group's size, then its rows. */
function FieldGroup({ kind, title, fields, extra, note, children }: { kind: 'crop' | 'pasture'; title: string; fields: FieldState[]; extra?: string; note: string | null; children: ReactNode }) {
  return (
    <section className={`field-group ${kind}`}>
      <h4 className="field-group-head">
        <span>{title}</span>
        <span className="muted small">
          {fields.length} {fields.length === 1 ? 'field' : 'fields'} · {ha(fields).toFixed(1)} ha{extra && ` · ${extra}`}
        </span>
        {note && <span className="tag ready">{note}</span>}
      </h4>
      <ul className="field-list">{children}</ul>
    </section>
  );
}

/** Name, size and tenure: the same on both kinds of row. */
function RowName({ g, f }: { g: GameView; f: FieldState }) {
  return (
    <>
      <strong>{fieldLabel(f.id)}</strong>
      <span className="muted small">
        {f.ha.toFixed(1)} ha · {f.id === g.farm.homeFieldId ? 'home' : f.tenure === 'owned' ? 'owned' : 'leased'}
      </span>
    </>
  );
}

function CropRow({ g, f, ready, on }: { g: GameView; f: FieldState; ready: Readiness | null; on: boolean }) {
  const { w, farm } = g;
  const { steps, text, wait } = progressOf(w, farm, f);
  const reminder = farm.reminders.find((r) => r.fieldId === f.id);
  const planned = farmPlan(farm).find((p) => p.fieldId === f.id);
  const growing = f.status === 'growing' || f.status === 'ripe';
  // Beehives stand among the crops; they are the only animals a crop field can have.
  const hives = hiveCount(herdsAt(farm, 'field', f.id));
  return (
    <li>
      <button className={`field-row crop ${on ? 'on' : ''}`} onClick={() => useStore.getState().selectField(f.id, true)}>
        <div className="field-row-head">
          <RowName g={g} f={f} />
          <span className="field-row-what icon-line">
            <TextureSwatch id={patternId(f)} size={14} title="How the field looks now" />
            {f.crop ? CROPS[f.crop].name : 'Bare'}
          </span>
        </div>
        {(ready || reminder || planned || needsCare(f)) && (
          <div className="field-row-tags">
            {ready && <span className={`tag ${ready.rank < 3 ? 'ready' : ''}`}>{ready.label}</span>}
            {reminder && <span className="tag" title="You'll get a reminder when sowing opens">🔔 {CROPS[reminder.crop].name}</span>}
            {planned && (
              <span className="tag" title="Next in the crop plan">
                📅 {CROPS[planned.crop].name}, {shortDay(absDay(planned.year, planned.day))}
              </span>
            )}
            {needsCare(f) && (
              <span className="tag" title="Weeds, pests or disease are getting a hold: see Crop care in the field">
                🐞 Needs care
              </span>
            )}
          </div>
        )}
        <SeasonStrip steps={steps} compact />
        <div className="field-row-foot small">
          <span>{text}</span>
          <span className="muted">
            {growing && `Health ${Math.round(f.health * 100)}% · ≈ ${t1(expectedYield(farm, f))} t`}
            {hives > 0 && `${growing ? ' · ' : ''}🐝 ${hives} ${hives === 1 ? 'hive' : 'hives'}`}
          </span>
        </div>
        {wait && <div className="muted small">{wait}</div>}
      </button>
    </li>
  );
}

function PastureRow({ g, f, ready, notes, on }: { g: GameView; f: FieldState; ready: Readiness | null; notes: PastureNote[]; on: boolean }) {
  const { w, farm } = g;
  // Work on a pasture (sowing grass under the animals, say) still shows how it is going.
  const work = f.jobId ? progressOf(w, farm, f) : null;
  return (
    <li>
      <button className={`field-row pasture ${on ? 'on' : ''}`} onClick={() => useStore.getState().selectField(f.id, true)}>
        <div className="field-row-head">
          <RowName g={g} f={f} />
          <span className="field-row-what">
            <HerdLine farm={farm} f={f} />
          </span>
        </div>
        {ready && (
          <div className="field-row-tags">
            <span className="tag ready">{ready.label}</span>
          </div>
        )}
        <PastureMeters farm={farm} f={f} />
        <PastureNoteLines notes={notes} />
        {work && <div className="small">{work.text}</div>}
        {work?.wait && <div className="muted small">{work.wait}</div>}
      </button>
    </li>
  );
}

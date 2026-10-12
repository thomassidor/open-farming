import { CROPS, SPECIES } from '../../sim/data';
import { expectedYield } from '../../sim/crops';
import { exposed } from '../../sim/protection';
import { fieldLabel } from '../../sim/query';
import type { FieldState, GameState } from '../../sim/state';
import { MOW_FROM, SeasonStrip, grazersText, progressOf } from '../FieldPanel';
import { useGame, useStore } from '../store';
import { TextureSwatch, t1 } from '../ui';
import { patternId } from '../../assets';

type Readiness = { rank: number; label: string };

/** What a field without work under way is ready for; lower comes first in the list. */
function readiness(g: GameState, f: FieldState): Readiness | null {
  if (f.jobId) return null;
  // With animals on it, a field is a pasture: only bare ground needs you (to sow grass for them).
  if (grazersText(g, f)) return f.status === 'stubble' || f.status === 'plowed' ? { rank: 1, label: 'Sow grass for the animals' } : null;
  if (f.status === 'ripe') return { rank: 0, label: 'Ready to harvest' };
  if (f.status === 'plowed') return { rank: 1, label: 'Ready to sow' };
  if (f.status === 'grass' && f.growth >= MOW_FROM) return { rank: 2, label: 'Ready to mow' };
  if (f.status === 'stubble') return { rank: 3, label: 'Ready to plough or sow' };
  return null;
}

function openField(id: string) {
  const st = useStore.getState();
  st.map?.setSelected(id);
  st.map?.flyToField(id);
  useStore.setState({ selectedFieldId: id });
}

/** Every field the farm works, with where it is in its year. Fields that need you come first. */
export function FieldsPanel() {
  const g = useGame();
  const selected = useStore((s) => s.selectedFieldId);
  // Worked out once per field, not on every comparison.
  const ready = new Map(Object.values(g.fields).map((f) => [f.id, readiness(g, f)]));
  const rank = (f: FieldState) => ready.get(f.id)?.rank ?? 9;
  const fields = Object.values(g.fields).sort((a, b) => rank(a) - rank(b) || Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const ha = (list: FieldState[]) => list.reduce((t, f) => t + f.ha, 0);
  const owned = fields.filter((f) => f.tenure === 'owned');
  const leased = fields.filter((f) => f.tenure !== 'owned');
  const waiting = fields.filter((f) => rank(f) < 3).length;

  return (
    <>
      <p className="muted small">
        {fields.length} {fields.length === 1 ? 'field' : 'fields'} · {ha(fields).toFixed(1)} ha ({ha(owned).toFixed(1)} ha owned
        {leased.length > 0 && `, ${ha(leased).toFixed(1)} ha leased`})
        {waiting > 0 && ` · ${waiting} ready for work`}
      </p>
      <ul className="field-list">
        {fields.map((f) => (
          <FieldRow key={f.id} g={g} f={f} ready={ready.get(f.id) ?? null} on={f.id === selected} />
        ))}
      </ul>
    </>
  );
}

function FieldRow({ g, f, ready, on }: { g: GameState; f: FieldState; ready: Readiness | null; on: boolean }) {
  const { steps, text, wait } = progressOf(g, f);
  const reminder = g.reminders.find((r) => r.fieldId === f.id);
  const growing = f.status === 'growing' || f.status === 'ripe';
  const herds = g.herds.filter((h) => h.location.kind === 'field' && h.location.id === f.id);
  return (
    <li>
      <button className={`field-row ${on ? 'on' : ''}`} onClick={() => openField(f.id)}>
        <div className="field-row-head">
          <strong>{fieldLabel(f.id)}</strong>
          <span className="muted small">
            {f.ha.toFixed(1)} ha · {f.id === g.homeFieldId ? 'home' : f.tenure === 'owned' ? 'owned' : 'leased'}
          </span>
          <span className="field-row-crop icon-line">
            <TextureSwatch id={patternId(f)} size={14} title="How the field looks now" />
            {f.crop ? CROPS[f.crop].name : 'Bare'}
          </span>
          {ready && <span className={`tag ${ready.rank < 3 ? 'ready' : ''}`}>{ready.label}</span>}
          {reminder && <span className="tag" title="You'll get a reminder when sowing opens">🔔 {CROPS[reminder.crop].name}</span>}
          {exposed(f) && Math.max(f.weeds, f.pests, f.disease) >= 0.3 && (
            <span className="tag" title="Weeds, pests or disease are getting a hold: see Crop care in the field">
              🐞 Needs care
            </span>
          )}
        </div>
        <SeasonStrip steps={steps} compact />
        <div className="field-row-foot small">
          <span>{text}</span>
          <span className="muted">
            {growing && `Health ${Math.round(f.health * 100)}% · ≈ ${t1(expectedYield(g, f))} t`}
            {/* on pasture the status line already names the animals */}
            {f.status !== 'grass' && herds.map((h) => ` · ${h.count} ${(h.count === 1 ? SPECIES[h.species].name : SPECIES[h.species].plural).toLowerCase()}`)}
          </span>
        </div>
        {wait && <div className="muted small">{wait}</div>}
      </button>
    </li>
  );
}

import { animalAsset, cropAsset } from '../../assets';
import { CROPS, SPECIES, type CropId, type Species, type Window } from '../../sim/data';
import { inMonths, inWindow, monthName, toDate, type MonthRange } from '../../sim/calendar';
import { isUnlocked, unlockedBy } from '../../sim/progress';
import { animalFacts, animalTagline, animalText, cropFacts, cropHarvestMonths, cropSummary, cropText, type EncyclopediaCtx, type EntryRef } from '../encyclopedia';
import { FactList } from '../encyclopediaUi';
import { gameView, useStore } from '../store';
import { AssetIcon, TextureSwatch } from '../ui';

/** Day of the year each month starts on (the game's years have no leap day). */
const MONTH_START = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335, 366];

/** Whether any day of month `m` (1–12) falls in the window. */
function monthInWindow(m: number, w: Window): boolean {
  for (let doy = MONTH_START[m - 1]; doy < MONTH_START[m]; doy++) if (inWindow(doy, w)) return true;
  return false;
}

/** A year at a glance: the months to sow in and the months it is usually harvested. */
function CropYear({ id, month }: { id: CropId; month?: number }) {
  const sow = CROPS[id].sowWindow;
  const harvest: MonthRange | undefined = cropHarvestMonths(id);
  return (
    <div className="crop-year" aria-label="Sowing and harvest through the year">
      {Array.from({ length: 12 }, (_, i) => {
        const m = i + 1;
        const s = monthInWindow(m, sow);
        const h = !!harvest && inMonths(m, harvest);
        return (
          <div key={m} className={`month ${m === month ? 'now' : ''}`} title={monthName(m)}>
            <span className="label">{monthName(m)[0]}</span>
            <i className={s ? 'sow' : ''} />
            <i className={h ? 'harvest' : ''} />
          </div>
        );
      })}
      <div className="legend small muted">
        <span>
          <i className="sow" /> Sow
        </span>
        <span>
          <i className="harvest" /> {CROPS[id].perennial ? 'Cut' : 'Harvest'}
        </span>
      </div>
    </div>
  );
}

/** Whether this farm still has to learn it in the farm book. */
function locked(ref: EntryRef, ctx?: EncyclopediaCtx): boolean {
  const kind = ref.kind === 'crop' ? 'crop' : 'species';
  return ctx ? !isUnlocked(ctx.farm, kind, ref.id) : false;
}

/** Every crop and animal in the game: what it is, and how it is grown or kept. */
export function EncyclopediaPanel() {
  useStore((s) => s.rev);
  const entry = useStore((s) => s.encyclopediaEntry);
  const g = gameView();
  const ctx: EncyclopediaCtx | undefined = g ? { w: g.w, farm: g.farm } : undefined;
  const open = (e: EntryRef) => useStore.setState({ encyclopediaEntry: e });
  const crops = Object.keys(CROPS) as CropId[];
  const species = Object.keys(SPECIES) as Species[];
  const month = g ? toDate(g.w.hour).month : undefined;

  return (
    <>
      <div className="tabs">
        <button className={`tab ${entry.kind === 'crop' ? 'on' : ''}`} onClick={() => open({ kind: 'crop', id: entry.kind === 'crop' ? entry.id : crops[0] })}>
          Crops
        </button>
        <button className={`tab ${entry.kind === 'animal' ? 'on' : ''}`} onClick={() => open({ kind: 'animal', id: entry.kind === 'animal' ? entry.id : species[0] })}>
          Animals
        </button>
      </div>
      <div className="encyclopedia">
        <nav className="enc-list">
          {entry.kind === 'crop'
            ? crops.map((id) => (
                <button key={id} className={`enc-item ${entry.id === id ? 'on' : ''}`} onClick={() => open({ kind: 'crop', id })}>
                  <TextureSwatch id={cropAsset(id)} size={16} />
                  {CROPS[id].name}
                  {locked({ kind: 'crop', id }, ctx) && <span className="lock">🔒</span>}
                </button>
              ))
            : species.map((id) => (
                <button key={id} className={`enc-item ${entry.id === id ? 'on' : ''}`} onClick={() => open({ kind: 'animal', id })}>
                  <AssetIcon id={animalAsset(id)} size={18} />
                  {SPECIES[id].plural}
                  {locked({ kind: 'animal', id }, ctx) && <span className="lock">🔒</span>}
                </button>
              ))}
        </nav>
        <article className="enc-page">
          {entry.kind === 'crop' ? <CropPage id={entry.id} ctx={ctx} month={month} /> : <AnimalPage id={entry.id} ctx={ctx} />}
        </article>
      </div>
    </>
  );
}

function CropPage({ id, ctx, month }: { id: CropId; ctx?: EncyclopediaCtx; month?: number }) {
  const node = unlockedBy('crop', id);
  return (
    <>
      <header className="enc-head">
        <TextureSwatch id={cropAsset(id)} size={48} />
        <div>
          <h3>{CROPS[id].name}</h3>
          <p className="muted small">{cropSummary(id).tagline}</p>
        </div>
      </header>
      <p>{cropText(id)}</p>
      <CropYear id={id} month={month} />
      <FactList facts={cropFacts(id, ctx)} className="wide" />
      {!node && <p className="muted small">One of the crops every farm starts with.</p>}
    </>
  );
}

function AnimalPage({ id, ctx }: { id: Species; ctx?: EncyclopediaCtx }) {
  return (
    <>
      <header className="enc-head">
        <AssetIcon id={animalAsset(id)} size={48} />
        <div>
          <h3>{SPECIES[id].plural}</h3>
          <p className="muted small">{animalTagline(id)}</p>
        </div>
      </header>
      <p>{animalText(id)}</p>
      <FactList facts={animalFacts(id, ctx)} className="wide" />
    </>
  );
}

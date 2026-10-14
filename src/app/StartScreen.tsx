import { useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_RACE_TARGET, MAX_RIVALS, RACE_TARGETS } from '../sim/rivals';
import { landPrice, formatMoney, startBudget } from '../sim/economy';
import { DIFFICULTY, ECONOMY, type Difficulty } from '../sim/data';
import { AUTOSAVE, CANT_OPEN, canOpen, cantOpen, importSave, listSaves, loadGame, type SaveMeta } from '../save/persistence';
import { formatShortDate } from '../sim/calendar';
import { REGIONS } from '../geo/regions';
import { useStore } from './store';
import { LOAD_FAILED } from './saving';
import { SoilBar } from './ui';
import { About } from './About';
import { LOGO_URL } from '../assets';

/** Where a saved farm is. */
function placeName(meta: SaveMeta): string {
  return (meta.regionId && REGIONS[meta.regionId]?.name) ?? meta.regionId ?? '';
}

/** The choices for a new farm, kept while the map reloads for another place. */
interface Setup {
  difficulty: Difficulty;
  rivals: number;
  target: number;
}

/**
 * Everything before the farm has a home field: the title menu, setting up a new farm and choosing the home
 * field. It stays mounted while the map reloads for another place, so the choices made here survive that.
 */
export function StartScreen() {
  const game = useStore((s) => s.game);
  const me = useStore((s) => s.me);
  const pending = useStore((s) => s.pendingGame);
  const [view, setView] = useState<'menu' | 'setup' | 'about'>('menu');
  const [setup, setSetup] = useState<Setup>({ difficulty: 'cozy', rivals: 2, target: DEFAULT_RACE_TARGET });

  if (pending) return <Opening name={REGIONS[pending.world.regionId]?.name ?? pending.world.regionId} />;
  if (game && !game.farms[me]?.homeFieldId) return <PickHome rivals={setup.rivals} target={setup.target} />;
  return (
    <div className="start-shade">
      <div className="start-sheet">
        {view === 'menu' && <Menu onNew={() => setView('setup')} onAbout={() => setView('about')} />}
        {view === 'setup' && <NewFarm setup={setup} onChange={setSetup} onBack={() => setView('menu')} />}
        {view === 'about' && <AboutView onBack={() => setView('menu')} />}
      </div>
    </div>
  );
}

/** Opening a save made in another place, while its map loads. */
function Opening({ name }: { name: string }) {
  return (
    <div className="start-shade">
      <div className="start-sheet">
        <Brand />
        <p className="start-wait">Opening your farm in {name}…</p>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <header className="start-brand">
      <img className="start-art" src={LOGO_URL} alt="" aria-hidden />
      <div>
        <h1>Barley Bay</h1>
        <p>A calm farming game on real Danish fields</p>
      </div>
    </header>
  );
}

/** The title menu: carry on, start afresh or open a saved farm. */
function Menu({ onNew, onAbout }: { onNew: () => void; onAbout: () => void }) {
  const [saves, setSaves] = useState<SaveMeta[] | null>(null);

  useEffect(() => {
    void listSaves().then(setSaves);
  }, []);

  const load = async (slot: string) => {
    const g = await loadGame(slot);
    if (!g) return useStore.getState().toast(LOAD_FAILED, 'error');
    await useStore.getState().openGame(g);
  };
  const onImport = async (file: File) => {
    try {
      await useStore.getState().openGame(await importSave(file));
    } catch (e: any) {
      useStore.getState().toast(e.message, 'error');
    }
  };

  // A save this version can't open (older or newer) is listed but not offered to continue.
  const auto = saves?.find((s) => s.slot === AUTOSAVE && canOpen(s));
  const named = saves?.filter((s) => s.slot !== AUTOSAVE) ?? [];
  return (
    <>
      <Brand />
      <p className="start-lead">Choose a field, fence it in, sow crops, raise animals and grow your farm one hectare at a time.</p>
      <div className="start-actions">
        {auto && (
          <button className="btn primary big" onClick={() => load(AUTOSAVE)}>
            Continue farming{auto.farmName ? ` at ${auto.farmName}` : ''}
            <small>
              {placeName(auto)} · {formatShortDate(auto.hour)} · {formatMoney(auto.money)} · {auto.fields} field{auto.fields === 1 ? '' : 's'}
            </small>
          </button>
        )}
        <button className={`btn big ${auto ? '' : 'primary'}`} onClick={onNew}>
          Start a new farm
          <small>Choose where to farm, then your first field</small>
        </button>
      </div>
      {named.length > 0 && (
        <section className="start-saves">
          <h3>Saved farms</h3>
          {named.map((s) => (
            <button key={s.slot} className="start-save" disabled={!canOpen(s)} onClick={() => load(s.slot)}>
              <strong>{s.slot}</strong>
              <span className="muted small">
                {s.farmName ? `${s.farmName}, ` : ''}
                {placeName(s)} · {canOpen(s) ? `${formatShortDate(s.hour)} · ${formatMoney(s.money)}` : CANT_OPEN[cantOpen(s.version)!].short}
              </span>
            </button>
          ))}
        </section>
      )}
      <footer className="start-foot">
        <span />
        <span className="start-links">
          <button className="link-btn" onClick={onAbout}>
            About &amp; what’s new
          </button>
          <label className="link">
            Import a save file…
            <input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
          </label>
        </span>
      </footer>
    </>
  );
}

/** The About page, from the title menu. */
function AboutView({ onBack }: { onBack: () => void }) {
  return (
    <>
      <header className="start-head">
        <button className="btn ghost small" onClick={onBack}>
          ← Back
        </button>
        <h2>About Barley Bay</h2>
      </header>
      <About />
    </>
  );
}

/** Setting up a new farm: where, how hard and with how many neighbours. The map behind shows the chosen place. */
function NewFarm({ setup, onChange, onBack }: { setup: Setup; onChange: (s: Setup) => void; onBack: () => void }) {
  const regionId = useStore((s) => s.regionId);
  const ready = useStore((s) => s.region?.id === s.regionId && !!s.host);
  // One new game per click: a second click while the host opens the first would replace it with another seed.
  const [starting, setStarting] = useState(false);
  const { difficulty, rivals, target } = setup;
  const set = (patch: Partial<Setup>) => onChange({ ...setup, ...patch });

  return (
    <>
      <header className="start-head">
        <button className="btn ghost small" onClick={onBack}>
          ← Back
        </button>
        <h2>A new farm</h2>
      </header>

      <Step n={1} title="Where to farm">
        <div className="start-places" role="radiogroup" aria-label="Where to farm">
          {Object.values(REGIONS).map((r) => (
            <button key={r.id} role="radio" aria-checked={regionId === r.id} className={`start-option ${regionId === r.id ? 'on' : ''}`} onClick={() => useStore.getState().chooseRegion(r.id)}>
              <strong>{r.name}</strong>
              <span>{r.area}</span>
            </button>
          ))}
        </div>
      </Step>

      <Step n={2} title="How it plays">
        <div className="start-pair" role="radiogroup" aria-label="Difficulty">
          {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
            <button key={d} role="radio" aria-checked={difficulty === d} className={`start-option ${difficulty === d ? 'on' : ''}`} onClick={() => set({ difficulty: d })}>
              <strong>{DIFFICULTY[d].name}</strong>
              <span>{DIFFICULTY[d].description}</span>
            </button>
          ))}
        </div>
      </Step>

      <Step n={3} title="Neighbours">
        <Segmented label="Neighbours" value={rivals} options={Array.from({ length: MAX_RIVALS + 1 }, (_, n) => [n, n === 0 ? 'None' : String(n)])} onChange={(n) => set({ rivals: n })} />
        <p className="start-note">{rivals === 0 ? 'Farm on your own, at your own pace.' : `${rivals} neighbouring farm${rivals > 1 ? 's' : ''} grow${rivals > 1 ? '' : 's'} and buy up land around you.`}</p>
        {rivals > 0 && (
          <>
            <div className="start-sub">Race to</div>
            <Segmented label="Race to" value={target} options={RACE_TARGETS.map((t) => [t, `${t / 1_000_000} M kr`])} onChange={(t) => set({ target: t })} />
            <p className="start-note">The first farm worth this much wins. You can keep farming afterwards.</p>
          </>
        )}
      </Step>

      <footer className="start-go">
        <p className="muted small">
          You begin in spring with {formatMoney(startBudget())} for your first field: savings and a start loan.
        </p>
        <button
          className="btn primary big"
          disabled={starting}
          onClick={() => {
            setStarting(true);
            void useStore.getState().newGame(difficulty).finally(() => setStarting(false));
          }}
        >
          {starting && !ready ? `Loading ${REGIONS[regionId]?.name ?? regionId}…` : 'Choose your home field →'}
        </button>
      </footer>
    </>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="start-step">
      <h3>
        <span className="start-num">{n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A row of joined buttons for picking one value. */
function Segmented<T extends number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : undefined} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Choosing the home field. The neighbours move in once it's chosen, so none of them takes it. */
function PickHome({ rivals, target }: { rivals: number; target: number }) {
  const region = useStore((s) => s.region)!;
  const map = useStore((s) => s.map);
  const selected = useStore((s) => s.selectedFieldId);
  const info = selected ? region.info.get(selected) : null;
  const budget = startBudget();
  const price = info ? landPrice(info.ha, info.soil) : 0;
  const affordable = price <= budget;

  // Shade the fields over budget, and the land beyond the map, while choosing.
  useEffect(() => {
    map?.setBudget(budget);
    map?.setPicking(true);
    return () => {
      map?.setBudget(null);
      map?.setPicking(false);
    };
  }, [map, budget]);

  const confirm = async () => {
    if (!info) return;
    const st = useStore.getState();
    const started = await st.send({ type: 'startFarm', fieldId: info.id, rivals, raceTarget: target });
    if (!started) return;
    // Go straight to placing the farmhouse, aligned with the field.
    st.setPlacing({ type: 'farmhouse', rotation: st.map?.fieldRotation(info.id) ?? 0 });
    st.map?.flyToField(info.id);
  };

  return (
    <>
      <div className="pick-banner" role="note">
        <div className="pick-top">
          <div className="pick-step">Step 1 of 2 · then place your farmhouse</div>
          {/* The game isn't started until a field is chosen, so going back just drops it. */}
          <button className="btn ghost small" onClick={() => useStore.getState().closeGame()}>
            ← Back
          </button>
        </div>
        <h2>Choose your home field</h2>
        <p className="pick-lead">Tap a field in {region.name} to see its soil and price.</p>
        <div className="pick-budget">
          <span className="pick-sum">
            <small>Savings</small>
            {formatMoney(ECONOMY.startMoney)}
          </span>
          <span className="pick-op">+</span>
          <span className="pick-sum">
            <small>Start loan</small>
            {formatMoney(ECONOMY.startLoan)}
          </span>
          <span className="pick-op">=</span>
          <span className="pick-sum total">
            <small>Your budget</small>
            {formatMoney(budget)}
          </span>
        </div>
        <p className="pick-tip">
          <span className="pick-swatch" aria-hidden /> Fields shaded red are over budget. Bigger fields grow more, but a cheaper one leaves more to farm with.
        </p>
      </div>
      {info && (
        <div className="card pick-card">
          <h2>{info.ha.toFixed(1)} ha field</h2>
          <dl className="facts">
            <dt>Soil quality</dt>
            <dd>
              <SoilBar soil={info.soil} />
            </dd>
            <dt>Grown here (2026)</dt>
            <dd>{info.realCrop || 'Unknown'}</dd>
            <dt>Price</dt>
            <dd className={affordable ? undefined : 'warn'}>{formatMoney(price)}</dd>
            <dt>Left to farm with</dt>
            <dd>{affordable ? formatMoney(budget - price) : '–'}</dd>
          </dl>
          {affordable ? (
            <p className="muted small">
              The start loan of {formatMoney(ECONOMY.startLoan)} is paid back over {ECONOMY.startLoanYears} years, about {formatMoney(ECONOMY.startLoan / ECONOMY.startLoanYears / 12)} a month plus{' '}
              {(ECONOMY.loanInterest * 100).toFixed(1)}% interest. You can pay it off sooner from Finance.
            </p>
          ) : (
            <p className="warn small">This field is over your budget of {formatMoney(budget)}. Choose a smaller one.</p>
          )}
          <button className="btn primary" disabled={!affordable} onClick={confirm}>
            Make this my farm
          </button>
        </div>
      )}
    </>
  );
}

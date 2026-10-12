import { useEffect, useState } from 'react';
import { newGame } from '../sim/state';
import { startFarm } from '../sim/commands';
import { addRivals, DEFAULT_RACE_TARGET, MAX_RIVALS, RACE_TARGETS } from '../sim/rivals';
import { rivalSeeds } from '../geo/rivals';
import { landPrice, formatMoney, startBudget } from '../sim/economy';
import { DIFFICULTY, ECONOMY, type Difficulty } from '../sim/data';
import { AUTOSAVE, importSave, listSaves, loadGame, type SaveMeta } from '../save/persistence';
import { formatShortDate } from '../sim/calendar';
import { REGIONS } from '../geo/regions';
import { useStore } from './store';
import { SoilBar } from './ui';

/** Where a saved farm is; older saves were all made in Kirke Hyllinge. */
function placeName(meta: SaveMeta): string {
  return REGIONS[meta.regionId ?? 'kirke-hyllinge']?.name ?? meta.regionId ?? '';
}

export function StartScreen() {
  const game = useStore((s) => s.game);
  const region = useStore((s) => s.region)!;
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [difficulty, setDifficulty] = useState<Difficulty>('cozy');
  const [rivals, setRivals] = useState(2);
  const [target, setTarget] = useState(DEFAULT_RACE_TARGET);

  useEffect(() => {
    void listSaves().then(setSaves);
  }, []);

  const begin = () => {
    useStore.setState({ game: newGame(region.id, Date.now() % 2 ** 31, difficulty), rev: 1 });
  };
  const load = async (slot: string) => {
    const g = await loadGame(slot);
    if (!g) return useStore.getState().toast('That save could not be loaded.', 'error');
    useStore.getState().openGame(g);
  };
  const onImport = async (file: File) => {
    try {
      useStore.getState().openGame(await importSave(file));
    } catch (e: any) {
      useStore.getState().toast(e.message, 'error');
    }
  };

  if (game && !game.homeFieldId) return <PickHome rivals={rivals} target={target} />;

  const auto = saves.find((s) => s.slot === AUTOSAVE);
  return (
    <div className="modal-backdrop">
      <div className="modal start">
        <div className="start-art">🌾</div>
        <h1>Open Farming</h1>
        <p className="lead">
          A calm farming game on real fields around <strong>{region.name}</strong>, Denmark. Pick a field, fence it in, sow crops,
          raise animals and build your farm one hectare at a time.
        </p>
        <div className="difficulty" role="radiogroup" aria-label="Where to farm">
          <span className="small">Where to farm</span>
          {Object.values(REGIONS).map((r) => (
            <button key={r.id} role="radio" aria-checked={region.id === r.id} className={`chip ${region.id === r.id ? 'on' : ''}`} onClick={() => useStore.getState().chooseRegion(r.id)}>
              {r.name}
            </button>
          ))}
        </div>
        <div className="start-actions">
          {auto && (
            <button className="btn primary big" onClick={() => load(AUTOSAVE)}>
              Continue farming
              <small>
                {placeName(auto)} · {formatShortDate(auto.hour)} · {formatMoney(auto.money)} · {auto.fields} field{auto.fields === 1 ? '' : 's'}
              </small>
            </button>
          )}
          <button className={`btn big ${auto ? '' : 'primary'}`} onClick={begin}>
            Start a new farm
            <small>Begin in spring with a budget of {formatMoney(startBudget())} for your first field</small>
          </button>
        </div>
        <div className="difficulty" role="radiogroup" aria-label="Difficulty">
          {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
            <button key={d} role="radio" aria-checked={difficulty === d} className={`chip ${difficulty === d ? 'on' : ''}`} onClick={() => setDifficulty(d)} title={DIFFICULTY[d].description}>
              {DIFFICULTY[d].name}
            </button>
          ))}
          <span className="muted small">{DIFFICULTY[difficulty].description}</span>
        </div>
        <div className="difficulty" role="radiogroup" aria-label="Neighbours">
          <span className="small">Neighbours</span>
          {Array.from({ length: MAX_RIVALS + 1 }, (_, n) => (
            <button key={n} role="radio" aria-checked={rivals === n} className={`chip ${rivals === n ? 'on' : ''}`} onClick={() => setRivals(n)}>
              {n === 0 ? 'None' : n}
            </button>
          ))}
          <span className="muted small">{rivals === 0 ? 'Farm on your own, at your own pace.' : `${rivals} neighbouring farm${rivals > 1 ? 's' : ''} grow${rivals > 1 ? '' : 's'} and buy up land around you.`}</span>
        </div>
        {rivals > 0 && (
          <div className="difficulty" role="radiogroup" aria-label="Race to">
            <span className="small">Race to</span>
            {RACE_TARGETS.map((t) => (
              <button key={t} role="radio" aria-checked={target === t} className={`chip ${target === t ? 'on' : ''}`} onClick={() => setTarget(t)}>
                {t / 1_000_000} M kr
              </button>
            ))}
            <span className="muted small">The first farm worth this much wins. You can keep farming afterwards.</span>
          </div>
        )}
        {saves.filter((s) => s.slot !== AUTOSAVE).length > 0 && (
          <div className="start-saves">
            <h3>Saved farms</h3>
            {saves
              .filter((s) => s.slot !== AUTOSAVE)
              .map((s) => (
                <button key={s.slot} className="btn ghost row" onClick={() => load(s.slot)}>
                  <span>{s.slot}</span>
                  <span className="muted">
                    {placeName(s)} · {formatShortDate(s.hour)} · {formatMoney(s.money)}
                  </span>
                </button>
              ))}
          </div>
        )}
        <label className="link">
          Import a save file…
          <input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
        </label>
      </div>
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

  // Shade the fields over budget while choosing.
  useEffect(() => {
    map?.setBudget(budget);
    return () => map?.setBudget(null);
  }, [map, budget]);

  const confirm = () => {
    if (!info) return;
    const st = useStore.getState();
    const started = st.act((g) => {
      const err = startFarm(g, info);
      if (!err) addRivals(g, rivalSeeds(region, info.id, rivals, g.seed), target);
      return err;
    });
    if (!started) return;
    // Go straight to placing the farmhouse, aligned with the field.
    const rotation = st.map?.fieldRotation(info.id) ?? 0;
    useStore.setState({ placing: { type: 'farmhouse', rotation } });
    st.map?.setPlacement('farmhouse', rotation);
    st.map?.flyToField(info.id);
  };

  return (
    <>
      <div className="pick-banner">
        <strong>Choose your home field.</strong> Your savings of {formatMoney(ECONOMY.startMoney)} and a start loan of {formatMoney(ECONOMY.startLoan)} give you a budget of{' '}
        {formatMoney(budget)}. Shaded fields cost more. Bigger fields grow more, but a cheaper one leaves more money to farm with.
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

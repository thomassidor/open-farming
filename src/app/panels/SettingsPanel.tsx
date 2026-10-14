import { useState } from 'react';
import { PROVIDERS, activeProvider, getToken, isUsable, saveProviderChoice, setToken } from '../../map/imagery/providers';
import { useStore } from '../store';
import { analyticsEnabled, setAnalyticsEnabled } from '../analytics';
import { AssetIcon } from '../ui';
import { signAsset } from '../../assets';

export function SettingsPanel() {
  const map = useStore((s) => s.map);
  const toast = useStore((s) => s.toast);
  const [current, setCurrent] = useState(activeProvider().id);
  const [tokens, setTokens] = useState<Record<string, string>>(() =>
    Object.fromEntries(PROVIDERS.filter((p) => p.tokenEnv).map((p) => [p.id, getToken(p) ?? ''])),
  );

  const choose = (id: string) => {
    const p = PROVIDERS.find((x) => x.id === id)!;
    if (p.tokenEnv) setToken(p, tokens[id] || null);
    if (!isUsable(p)) return toast(`${p.name} needs a token.`, 'error');
    saveProviderChoice(id);
    map?.setImagery(p);
    setCurrent(id);
  };

  return (
    <>
      <h3>Aerial imagery</h3>
      {PROVIDERS.map((p) => (
        <div key={p.id} className={`provider ${current === p.id ? 'on' : ''}`}>
          <label>
            <input type="radio" name="imagery" checked={current === p.id} onChange={() => choose(p.id)} />
            <strong>{p.name}</strong>
          </label>
          <div className="muted small">{p.attribution}</div>
          {p.tokenEnv && (
            <div className="buy-row">
              <input
                type="password"
                placeholder="Token"
                value={tokens[p.id] ?? ''}
                onChange={(e) => setTokens({ ...tokens, [p.id]: e.target.value })}
              />
              <button className="btn small" onClick={() => choose(p.id)}>
                Use
              </button>
              <span className="muted small">{p.tokenHelp}</span>
            </div>
          )}
        </div>
      ))}
      <p className="muted small">Tokens are stored only in this browser.</p>
      <MapSettings />
      <Privacy />
      {import.meta.env.DEV && <FieldSignSettings />}
      {import.meta.env.DEV && <DevMode />}
      <h3>Controls</h3>
      <ul className="muted small keys">
        <li>Click a field to select it; drag to pan; scroll to zoom</li>
        <li>Space: pause/resume · 1–4: game speed</li>
        <li>R / Shift+R: rotate a building while placing · Esc: cancel</li>
      </ul>
      <p className="muted small">
        Fields © Landbrugsstyrelsen (Marker 2026) · Roads © OpenStreetMap contributors
      </p>
    </>
  );
}

/** How the map draws the fields. */
function MapSettings() {
  const outlines = useStore((s) => s.fieldOutlines);
  const set = useStore((s) => s.setFieldOutlines);
  return (
    <>
      <h3>Map</h3>
      <label>
        <input type="checkbox" checked={outlines} onChange={(e) => set(e.target.checked)} /> Show every field’s outline
      </label>
      <p className="muted small">Your own fields, your neighbours’ and the one under the pointer are always outlined.</p>
    </>
  );
}

/** Development builds only: which signs the map shows on fields that need something. */
function FieldSignSettings() {
  const prefs = useStore((s) => s.fieldSigns);
  const set = useStore((s) => s.setFieldSigns);
  return (
    <>
      <h3>Signs on the map (development)</h3>
      <label className="sign-setting">
        <input type="checkbox" checked={prefs.work} onChange={(e) => set('work', e.target.checked)} />
        <AssetIcon id={signAsset('harvest')} size={22} />
        <AssetIcon id={signAsset('sow')} size={22} />
        Field work: ready to harvest, sow, mow or plough
      </label>
      <label className="sign-setting">
        <input type="checkbox" checked={prefs.care} onChange={(e) => set('care', e.target.checked)} />
        <AssetIcon id={signAsset('care')} size={22} />
        <AssetIcon id={signAsset('fertilise')} size={22} />
        <AssetIcon id={signAsset('animals')} size={22} />
        Care: weeds, pests or disease, low fertility, animals in need
      </label>
      <p className="muted small">One sign per field, the most urgent first. Click a sign to see what the field needs.</p>
    </>
  );
}

/** Development builds only: learn the whole farm book, to try things that unlock late. */
function DevMode() {
  const on = useStore((s) => s.devMode);
  const setDevMode = useStore((s) => s.setDevMode);
  return (
    <>
      <h3>Development</h3>
      <div className={`provider ${on ? 'on' : ''}`}>
        <label>
          <input type="checkbox" checked={on} onChange={(e) => setDevMode(e.target.checked)} />
          <strong>Dev mode: everything unlocked</strong>
        </label>
        <div className="muted small">Learns the whole farm book for your farm in every game you open. Turning it off doesn’t forget what was learned.</div>
      </div>
    </>
  );
}

/** The usage-counts toggle: on unless turned off, remembered per browser. */
function Privacy() {
  const [shared, setShared] = useState(analyticsEnabled);
  return (
    <>
      <h3>Privacy</h3>
      <label>
        <input
          type="checkbox"
          checked={shared}
          onChange={(e) => {
            setAnalyticsEnabled(e.target.checked);
            setShared(e.target.checked);
          }}
        />{' '}
        Share anonymous usage
      </label>
      <p className="muted small">
        Counts which parts of the game are used, to help shape it. No cookies and nothing about you; sent to Aptabase in the EU.
      </p>
    </>
  );
}

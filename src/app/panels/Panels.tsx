import { lazy, Suspense, useEffect, type ComponentType, type LazyExoticComponent } from 'react';
import { useStore, type PanelId } from '../store';
import { About } from '../About';

/**
 * The panels are loaded on demand, so their code isn't part of the first download; they are
 * fetched in the background once a game is open (`preloadPanels`), so opening one doesn't wait.
 */
const loaders = {
  fields: () => import('./FieldsPanel').then((m) => ({ default: m.FieldsPanel })),
  build: () => import('./BuildPanel').then((m) => ({ default: m.BuildPanel })),
  machinery: () => import('./MachineryPanel').then((m) => ({ default: m.MachineryPanel })),
  animals: () => import('./AnimalsPanel').then((m) => ({ default: m.AnimalsPanel })),
  market: () => import('./MarketPanel').then((m) => ({ default: m.MarketPanel })),
  finance: () => import('./FinancePanel').then((m) => ({ default: m.FinancePanel })),
  stats: () => import('./StatsPanel').then((m) => ({ default: m.StatsPanel })),
  progress: () => import('./ProgressPanel').then((m) => ({ default: m.ProgressPanel })),
  plan: () => import('./PlanPanel').then((m) => ({ default: m.PlanPanel })),
  rivals: () => import('./RivalsPanel').then((m) => ({ default: m.RivalsPanel })),
  log: () => import('./LogPanel').then((m) => ({ default: m.LogPanel })),
  saves: () => import('./SavesPanel').then((m) => ({ default: m.SavesPanel })),
  settings: () => import('./SettingsPanel').then((m) => ({ default: m.SettingsPanel })),
  // The start screen shows About too, so it is in the first download already.
  about: () => Promise.resolve({ default: About }),
  encyclopedia: () => import('./EncyclopediaPanel').then((m) => ({ default: m.EncyclopediaPanel })),
} satisfies Record<PanelId, () => Promise<{ default: ComponentType }>>;

const PANELS = Object.fromEntries(
  (Object.entries(loaders) as [PanelId, () => Promise<{ default: ComponentType }>][]).map(([id, load]) => [id, lazy(load)]),
) as unknown as Record<PanelId, LazyExoticComponent<ComponentType>>;

let preloaded = false;
/** Fetch every panel's code in the background (idempotent). */
export function preloadPanels() {
  if (preloaded) return;
  preloaded = true;
  for (const load of Object.values(loaders)) void load().catch(() => {});
}

const TITLES = {
  fields: 'Your fields',
  build: 'Build',
  machinery: 'Machinery',
  animals: 'Animals',
  market: 'Market & storage',
  finance: 'Finance',
  stats: 'Farm stats',
  progress: 'Farm book',
  plan: 'Crop plan',
  rivals: 'Neighbours',
  log: 'Farm diary',
  saves: 'Saves',
  settings: 'Settings',
  about: 'About Homefield Farms',
  encyclopedia: 'Encyclopedia',
};

export function Panels() {
  const panel = useStore((s) => s.panel);
  const playing = useStore((s) => !!s.game);
  useEffect(() => {
    if (!playing) return;
    // Once a game is open and the map has settled, fetch the panels while nothing else is happening.
    const t = setTimeout(preloadPanels, 3000);
    return () => clearTimeout(t);
  }, [playing]);
  if (!panel) return null;
  const Body = PANELS[panel];
  return (
    <div className={`panel card panel-${panel} ${panel === 'plan' || panel === 'progress' ? 'full' : panel === 'stats' || panel === 'encyclopedia' ? 'wide' : ''}`}>
      <header className="panel-head">
        <h2>{TITLES[panel]}</h2>
        <button className="close" onClick={() => useStore.setState({ panel: null })} aria-label="Close">
          ×
        </button>
      </header>
      <div className="panel-body">
        <Suspense fallback={<p className="muted small">Opening…</p>}>
          <Body />
        </Suspense>
      </div>
    </div>
  );
}

import type { ReactNode } from 'react';
import { useStore } from '../store';
import { BuildPanel } from './BuildPanel';
import { FieldsPanel } from './FieldsPanel';
import { MachineryPanel } from './MachineryPanel';
import { AnimalsPanel } from './AnimalsPanel';
import { MarketPanel } from './MarketPanel';
import { FinancePanel } from './FinancePanel';
import { RivalsPanel } from './RivalsPanel';
import { LogPanel } from './LogPanel';
import { SettingsPanel } from './SettingsPanel';
import { SavesPanel } from './SavesPanel';
import { ProgressPanel } from './ProgressPanel';
import { PlanPanel } from './PlanPanel';
import { StatsPanel } from './StatsPanel';
import { About } from '../About';
import { EncyclopediaPanel } from './EncyclopediaPanel';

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
  about: 'About Marklands',
  encyclopedia: 'Encyclopedia',
};

export function Panels() {
  const panel = useStore((s) => s.panel);
  if (!panel) return null;
  const body: Record<typeof panel, ReactNode> = {
    fields: <FieldsPanel />,
    build: <BuildPanel />,
    machinery: <MachineryPanel />,
    animals: <AnimalsPanel />,
    market: <MarketPanel />,
    finance: <FinancePanel />,
    stats: <StatsPanel />,
    progress: <ProgressPanel />,
    plan: <PlanPanel />,
    rivals: <RivalsPanel />,
    log: <LogPanel />,
    saves: <SavesPanel />,
    settings: <SettingsPanel />,
    about: <About />,
    encyclopedia: <EncyclopediaPanel />,
  };
  return (
    <div className={`panel card ${panel === 'progress' || panel === 'stats' || panel === 'plan' || panel === 'encyclopedia' ? 'wide' : ''}`}>
      <header className="panel-head">
        <h2>{TITLES[panel]}</h2>
        <button className="close" onClick={() => useStore.setState({ panel: null })} aria-label="Close">
          ×
        </button>
      </header>
      <div className="panel-body">{body[panel]}</div>
    </div>
  );
}

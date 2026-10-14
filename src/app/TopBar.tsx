import { WET_SOIL } from '../sim/data';
import { formatDate, season, toDate } from '../sim/calendar';
import { formatMoney } from '../sim/economy';
import { WEATHER_ICON } from '../sim/weather';
import { standings } from '../sim/rivals';
import { LEVELS, levelProgress } from '../sim/progress';
import { useEffect, useRef, useState } from 'react';
import { shallow } from 'zustand/shallow';
import { LOGO_URL } from '../assets';
import { SPEED_COUNT, SPEED_LABELS, useStore, useGameSelector, type PanelId } from './store';
import { quitToTitle } from './saving';

const SEASON_ICON = { winter: '❄️', spring: '🌱', summer: '🌻', autumn: '🍂' };

/**
 * Pause bars, then one arrow per speed step. Drawn rather than typed: media characters
 * such as ⏩ turn into coloured emoji on some systems and no longer match the rest.
 */
function SpeedIcon({ speed }: { speed: number }) {
  if (speed === 0) {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <rect x="1.5" y="1" width="2.5" height="8" rx="0.6" fill="currentColor" />
        <rect x="6" y="1" width="2.5" height="8" rx="0.6" fill="currentColor" />
      </svg>
    );
  }
  const w = 5 + (speed - 1) * 4.5;
  return (
    <svg width={w} height="10" viewBox={`0 0 ${w} 10`} aria-hidden="true">
      {Array.from({ length: speed }, (_, i) => (
        <path key={i} d={`M${i * 4.5} 1 L${i * 4.5 + 5} 5 L${i * 4.5} 9 Z`} fill="currentColor" />
      ))}
    </svg>
  );
}

export function TopBar() {
  // The bar itself only cares whether there are neighbours; the clock, weather and money
  // re-render on their own, so the buttons around them stay put while the game runs.
  const hasRivals = useGameSelector(({ w }) => !!w.race);
  const farmName = useGameSelector(({ farm }) => (farm.named ? farm.name : null));
  const speed = useStore((s) => s.speed);
  const dayNight = useStore((s) => s.dayNight);
  return (
    <div className="topbar">
      {/* Once the farm has a name, it stands where the game's does. */}
      <div className="brand" title={farmName ? 'Barley Bay' : undefined}>
        <img src={LOGO_URL} alt="" aria-hidden />
        {farmName ?? 'Barley Bay'}
      </div>
      <DateChip />
      <WeatherChip />
      <MoneyChip />
      <div className="speeds" role="group" aria-label="Game speed">
        {SPEED_LABELS.slice(0, SPEED_COUNT).map((_, i) => (
          <button
            key={i}
            className={`speed ${speed === i ? 'on' : ''}`}
            title={`${SPEED_LABELS[i]}${i === 0 ? ' (space)' : ` (${i})`}`}
            aria-label={SPEED_LABELS[i]}
            onClick={() => useStore.setState({ speed: i })}
          >
            <SpeedIcon speed={i} />
          </button>
        ))}
      </div>
      <button
        className={`night-toggle ${dayNight ? 'on' : ''}`}
        title={dayNight ? 'Day & night cycle is on: dusk follows the real sunset (N)' : 'Always daylight. Turn on the day & night cycle (N)'}
        aria-pressed={dayNight}
        onClick={() => useStore.getState().toggleDayNight()}
      >
        {dayNight ? '🌗' : '☀️'}
      </button>
      <LevelChip />
      {hasRivals && <RankChip />}
      {/* Housekeeping lives up here, behind one button; the dock is for running the farm. */}
      <GameMenu />
    </div>
  );
}

const MENU: { panel: PanelId; icon: string; label: string }[] = [
  { panel: 'encyclopedia', icon: '📚', label: 'Encyclopedia' },
  { panel: 'saves', icon: '💾', label: 'Saves' },
  { panel: 'settings', icon: '⚙️', label: 'Settings' },
  { panel: 'about', icon: 'ℹ️', label: 'About & what’s new' },
];

/** The game menu: the encyclopedia, saves, settings and about, and quitting to the title, behind a single button at the end of the bar. */
function GameMenu() {
  const panel = useStore((s) => s.panel);
  const seasons = useStore((s) => s.seasons);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inMenu = MENU.some((m) => m.panel === panel);

  // A click anywhere else closes it, and so does Esc, which then does nothing more (it would otherwise close a panel too).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div className="game-menu" ref={ref}>
      <button className={`tool-btn menu-btn ${open || inMenu ? 'on' : ''}`} title="Menu" aria-label="Menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
          <rect y="0" width="14" height="2" rx="1" fill="currentColor" />
          <rect y="5" width="14" height="2" rx="1" fill="currentColor" />
          <rect y="10" width="14" height="2" rx="1" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="menu-pop card" role="menu">
          {MENU.map((m) => (
            <button
              key={m.panel}
              role="menuitem"
              className={panel === m.panel ? 'on' : undefined}
              onClick={() => {
                useStore.getState().setPanel(panel === m.panel ? null : m.panel);
                setOpen(false);
              }}
            >
              <span aria-hidden="true">{m.icon}</span>
              {m.label}
            </button>
          ))}
          <hr className="menu-sep" />
          <button role="menuitemcheckbox" aria-checked={seasons} title="Snow in winter, fresh green in spring, golden late summer, brown autumn" onClick={() => useStore.getState().toggleSeasons()}>
            <span aria-hidden="true">{seasons ? '🍂' : '🌳'}</span>
            Seasons on the map
            <span className="menu-check" aria-hidden="true">{seasons ? '✓' : ''}</span>
          </button>
          <hr className="menu-sep" />
          <button
            role="menuitem"
            title="Saves the farm and goes back to the title screen, where you can carry on later"
            onClick={() => {
              setOpen(false);
              void quitToTitle();
            }}
          >
            <span aria-hidden="true">🚪</span>
            Quit to title
          </button>
        </div>
      )}
    </div>
  );
}

/** Today's date and hour, with a moon at night. */
function DateChip() {
  const hour = useGameSelector(({ w }) => w.hour);
  const d = toDate(hour);
  const night = d.hour < 6 || d.hour >= 21;
  return (
    <div className="date" title={season(d.month)}>
      <span>{SEASON_ICON[season(d.month)]}</span>
      <span className="date-text">{formatDate(hour)}</span>
      {/* Always takes its space, so the bar doesn't change width at dusk. */}
      <span className={night ? '' : 'invisible'} title="Night: field work rests until morning">
        🌙
      </span>
    </div>
  );
}

/** The day's weather, and a drop when the ground is too wet to work. */
function WeatherChip() {
  const wx = useGameSelector(
    ({ w }) => ({ kind: w.weather.kind, temp: Math.round(w.weather.temp), soil: soilLabel(w.weather.soilMoisture), wet: w.weather.soilMoisture > WET_SOIL.work }),
    shallow,
  );
  return (
    <div className="weather" title={`${wx.kind} · soil ${wx.soil}`}>
      {WEATHER_ICON[wx.kind]} {wx.temp}°C
      {wx.wet && <span title="The ground is waterlogged: no ploughing or sowing until it dries"> 💧</span>}
    </div>
  );
}

function MoneyChip() {
  const money = useGameSelector(({ farm }) => Math.round(farm.money));
  return <div className={`money ${money < 0 ? 'neg' : ''}`}>{formatMoney(money)}</div>;
}

/** "dry", "moist", "wet" or "waterlogged" */
function soilLabel(m: number): string {
  return m > WET_SOIL.work ? 'waterlogged' : m > 0.6 ? 'wet' : m > 0.25 ? 'moist' : 'dry';
}

/**
 * The farm level, spelled out, with the farm book's icon in a ring that fills towards the next level,
 * and how many skills there is know-how to learn. Opens the farm book.
 */
function LevelChip() {
  const panel = useStore((s) => s.panel);
  const p = useGameSelector(({ farm }) => ({ level: farm.progress.level, points: farm.progress.points, deg: Math.round(levelProgress(farm) * 360) }), shallow);
  const deg = p.deg;
  return (
    <button
      className={`tool-btn level-chip ${panel === 'progress' ? 'on' : ''}`}
      title={`Level ${p.level}: ${LEVELS[p.level - 1].title}. ${p.points} know-how to spend. Open the farm book`}
      onClick={() => useStore.getState().setPanel('progress')}
    >
      <span className="level-ring" style={{ background: `conic-gradient(var(--gold) ${deg}deg, rgba(0, 0, 0, 0.12) 0)` }}>
        <span>
          <BookIcon />
        </span>
      </span>
      <span className="level-text">Level {p.level}</span>
      {p.points > 0 && <span className="level-points">{p.points} to learn</span>}
    </button>
  );
}

/** An open book, drawn rather than typed: an emoji sits off-centre in a small ring. */
function BookIcon() {
  return (
    <svg width="12" height="10" viewBox="0 0 12 10" aria-hidden="true">
      <path d="M6 2.2C4.8 1.2 3 0.9 1 1.1V8.6C3 8.4 4.8 8.7 6 9.6C7.2 8.7 9 8.4 11 8.6V1.1C9 0.9 7.2 1.2 6 2.2Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M6 2.2V9.6" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th'];

/** Where your farm stands among the neighbours. Opens the leaderboard. */
function RankChip() {
  const panel = useStore((s) => s.panel);
  const r = useGameSelector(({ s, w, me }) => {
    const rows = standings(s);
    const won = w.race?.winner;
    const title = won ? (won === me ? 'You won the race' : `${rows.find((x) => x.id === won)?.name} won the race`) : `Race to ${formatMoney(w.race?.target ?? 0)}`;
    return { rank: rows.findIndex((x) => x.id === me), of: rows.length, won: won === me, title };
  }, shallow);
  return (
    <button className={`tool-btn rank ${panel === 'rivals' ? 'on' : ''}`} title={`${r.title}. Open the neighbours`} onClick={() => useStore.getState().setPanel('rivals')}>
      {r.won ? '🏆' : '🏁'} {ORDINAL[r.rank]} of {r.of}
    </button>
  );
}

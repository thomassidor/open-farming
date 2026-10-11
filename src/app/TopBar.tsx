import { WET_SOIL } from '../sim/data';
import { formatDate, season, toDate } from '../sim/calendar';
import { formatMoney } from '../sim/economy';
import { WEATHER_ICON } from '../sim/weather';
import { standings } from '../sim/rivals';
import { LEVELS, levelProgress } from '../sim/progress';
import { SPEED_LABELS, SPEEDS, useStore, useGame } from './store';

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
  const g = useGame();
  const speed = useStore((s) => s.speed);
  const dayNight = useStore((s) => s.dayNight);
  const panel = useStore((s) => s.panel);
  const setPanel = useStore((s) => s.setPanel);
  const d = toDate(g.hour);
  const night = d.hour < 6 || d.hour >= 21;
  return (
    <div className="topbar">
      <div className="brand">🌾 Open Farming</div>
      <div className="date" title={season(d.month)}>
        <span>{SEASON_ICON[season(d.month)]}</span>
        <span className="date-text">{formatDate(g.hour)}</span>
        {/* Always takes its space, so the bar doesn't change width at dusk. */}
        <span className={night ? '' : 'invisible'} title="Night: field work rests until morning">
          🌙
        </span>
      </div>
      <div className="weather" title={`${g.weather.kind} · soil ${soilLabel(g.weather.soilMoisture)}`}>
        {WEATHER_ICON[g.weather.kind]} {Math.round(g.weather.temp)}°C
        {g.weather.soilMoisture > WET_SOIL.work && <span title="The ground is waterlogged: no ploughing or sowing until it dries"> 💧</span>}
      </div>
      <div className={`money ${g.money < 0 ? 'neg' : ''}`}>{formatMoney(g.money)}</div>
      <div className="speeds" role="group" aria-label="Game speed">
        {SPEEDS.map((_, i) => (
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
      {g.rivals.length > 0 && <RankChip />}
      {/* Housekeeping lives up here; the dock is for running the farm. */}
      <div className="bar-tools">
        <button className={`tool-btn ${panel === 'saves' ? 'on' : ''}`} title="Saves" aria-label="Saves" onClick={() => setPanel('saves')}>
          💾
        </button>
        <button className={`tool-btn ${panel === 'settings' ? 'on' : ''}`} title="Settings" aria-label="Settings" onClick={() => setPanel('settings')}>
          ⚙️
        </button>
      </div>
    </div>
  );
}

/** "dry", "moist", "wet" or "waterlogged" */
function soilLabel(m: number): string {
  return m > WET_SOIL.work ? 'waterlogged' : m > 0.6 ? 'wet' : m > 0.25 ? 'moist' : 'dry';
}

/** The farm level, with a ring filling towards the next one. Opens the farm book. */
function LevelChip() {
  const g = useGame();
  const panel = useStore((s) => s.panel);
  const p = g.progress;
  const deg = Math.round(levelProgress(g) * 360);
  return (
    <button
      className={`tool-btn level-chip ${panel === 'progress' ? 'on' : ''}`}
      title={`Level ${p.level}: ${LEVELS[p.level - 1].title}. ${p.points} know-how to spend. Open the farm book`}
      onClick={() => useStore.getState().setPanel('progress')}
    >
      <span className="level-ring" style={{ background: `conic-gradient(var(--gold) ${deg}deg, rgba(0, 0, 0, 0.12) 0)` }}>
        <span>{p.level}</span>
      </span>
      {p.points > 0 && <span className="level-points">{p.points}</span>}
    </button>
  );
}

const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th'];

/** Where your farm stands among the neighbours. Opens the leaderboard. */
function RankChip() {
  const g = useGame();
  const panel = useStore((s) => s.panel);
  const rows = standings(g);
  const rank = rows.findIndex((r) => r.id === 'player');
  const won = g.race?.winner;
  const title = won ? (won === 'player' ? 'You won the race' : `${rows.find((r) => r.id === won)?.name} won the race`) : `Race to ${formatMoney(g.race?.target ?? 0)}`;
  return (
    <button className={`tool-btn rank ${panel === 'rivals' ? 'on' : ''}`} title={`${title}. Open the neighbours`} onClick={() => useStore.getState().setPanel('rivals')}>
      {won === 'player' ? '🏆' : '🏁'} {ORDINAL[rank]} of {rows.length}
    </button>
  );
}

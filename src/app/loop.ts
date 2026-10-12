import { tickHour } from '../sim/tick';
import { darkness } from '../sim/calendar';
import { saveGame, AUTOSAVE } from '../save/persistence';
import { patternId } from '../assets/crops';
import { SPEEDS, useStore } from './store';
import { SAVE_FAILED } from './saving';
import type { FarmId, GameState, LogEntry } from '../sim/state';

/** Cheap fingerprint of everything that changes how the farms are drawn: `me`'s in full, the others' fields and buildings. */
function visualKey(s: GameState, me: FarmId): string {
  let k = `${me}|`;
  for (const id of Object.keys(s.farms).sort()) {
    const farm = s.farms[id];
    k += `#${id}${farm.colour}|${farm.buildings.length}|`;
    for (const f of Object.values(farm.fields)) k += id === me ? `${f.id}:${patternId(f)}:${f.fenced ? 1 : 0}:${f.tenure};` : `${f.id}:${patternId(f)};`;
    for (const b of farm.buildings) k += b.id;
  }
  return k;
}

const AUTOSAVE_MS = 20_000;
/**
 * Least real time between the re-renders the running clock asks for. At Very fast a game hour
 * passes every frame; re-rendering the HUD each time would be ~48 renders a second for numbers
 * nobody can read that fast. Player actions still re-render at once (`send`), and so does pausing.
 */
const UI_BUMP_MS = 110;
const MAX_TICKS_PER_FRAME = 200;
/** Animals wander at their natural pace on "Normal" and scale with game speed from there. */
const ANIM_BASE_HOURS_PER_SEC = SPEEDS[2];
/** Above this speed whole days flash by, so the map stays in daylight rather than strobing. */
const MAX_DAYNIGHT_HOURS_PER_SEC = 24;
/** Real seconds over which the light catches up after a jump (speed change, toggle, loading a save). */
const LIGHT_EASE_SEC = 0.4;

export function startLoop(): () => void {
  // Say so once when autosaving starts failing, not every 20 seconds; again only after a save has worked.
  let saveFailing = false;
  const autosave = (g: GameState) =>
    saveGame(AUTOSAVE, g, useStore.getState().me).then(
      () => {
        saveFailing = false;
      },
      () => {
        if (!saveFailing) useStore.getState().toast(SAVE_FAILED, 'error');
        saveFailing = true;
      },
    );
  let acc = 0;
  let dark = 0;
  let lightMode = '';
  let easing = true;
  let lastLightGame: GameState | null = null;
  let last = performance.now();
  let lastKey = '';
  let lastSave = performance.now();
  let lastEntry: LogEntry | undefined;
  let lastGame: GameState | null = null;
  let lastMe = '';
  let raf = 0;
  /** Ticks have run since the UI last re-rendered. */
  let dirty = false;
  let lastBump = 0;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const st = useStore.getState();
    const g = st.game;
    const map = st.map;
    const me = st.me;
    const farm = g?.farms[me];
    if (!g || !map || !farm) return;
    if (g !== lastGame || me !== lastMe) {
      // new or loaded game, or this browser now plays another farm
      lastGame = g;
      lastMe = me;
      lastKey = '';
      lastEntry = farm.log.at(-1);
      acc = 0;
    }

    const hoursPerSec = farm.homeFieldId ? SPEEDS[st.speed] : 0;
    acc += dt * hoursPerSec;
    let ticks = 0;
    while (acc >= 1 && ticks < MAX_TICKS_PER_FRAME) {
      tickHour(g);
      acc -= 1;
      ticks++;
    }
    if (ticks === MAX_TICKS_PER_FRAME) acc = 0;

    if (ticks > 0) dirty = true;
    const key = visualKey(g, me);
    if (key !== lastKey || st.rev === 0) {
      map.syncFarm(g, me);
      lastKey = key;
    }
    const [lon, lat] = st.region?.center ?? [9.94, 55.255];
    const cycle = st.dayNight && hoursPerSec < MAX_DAYNIGHT_HOURS_PER_SEC;
    const target = cycle ? darkness(g.world.hour + acc, lat, lon) : 0;
    // Follow the clock exactly, but ease across jumps (toggle, very fast speed, new or loaded game).
    if (`${cycle}` !== lightMode || g !== lastLightGame) {
      lightMode = `${cycle}`;
      lastLightGame = g;
      easing = true;
    }
    if (easing) {
      dark += (target - dark) * (1 - Math.exp(-dt / LIGHT_EASE_SEC));
      if (Math.abs(target - dark) < 0.02) easing = false;
    } else dark = target;
    map.setDarkness(dark);
    map.frame(g, me, acc, (dt * hoursPerSec) / ANIM_BASE_HOURS_PER_SEC, dt);

    // surface new entries in this farm's diary as toasts
    let news = false;
    if (farm.log.at(-1) !== lastEntry) {
      const fresh = farm.log.slice(farm.log.indexOf(lastEntry!) + 1);
      // Reminders stay until dismissed, so none may be lost in a busy frame at high speed.
      for (const e of fresh) if (e.kind === 'reminder') st.notify(e.msg, e.fieldId);
      // Big moments gather into one card, however many arrive in a frame; milestones get a golden toast.
      const big = fresh.filter((e) => e.celebrate && e.celebrate.kind !== 'milestone').map((e) => e.celebrate!);
      if (big.length) st.celebrate({ levels: big.filter((c) => c.kind === 'level').map((c) => Number(c.id)), nodes: big.filter((c) => c.kind === 'node').map((c) => c.id) });
      for (const e of fresh) if (e.celebrate?.kind === 'milestone') st.toast(e.msg, 'celebrate');
      for (const e of fresh.filter((e) => e.kind !== 'reminder' && e.kind !== 'celebrate').slice(-3)) if (e.kind !== 'money') st.toast(e.msg, e.kind);
      lastEntry = farm.log.at(-1);
      news = true;
    }

    // Throttled while the clock runs. Flushed at once when it stops, so a paused game shows its
    // final state, and when the diary has news, so panels agree with the toasts.
    if (dirty && (news || hoursPerSec === 0 || now - lastBump >= UI_BUMP_MS)) {
      dirty = false;
      lastBump = now;
      st.bump();
    }

    if (now - lastSave > AUTOSAVE_MS && farm.homeFieldId) {
      lastSave = now;
      void autosave(g);
    }
  };
  raf = requestAnimationFrame(frame);

  const onHide = () => {
    const { game: g, me } = useStore.getState();
    if (document.visibilityState === 'hidden' && g?.farms[me]?.homeFieldId) void autosave(g);
  };
  document.addEventListener('visibilitychange', onHide);
  return () => {
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onHide);
  };
}

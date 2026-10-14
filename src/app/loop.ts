import { darkness, toDate } from '../sim/calendar';
import { SUMMER_DAY, rimeAt, seasonLook } from '../map/season';
import { saveGame, AUTOSAVE } from '../save/persistence';
import { patternId } from '../assets/crops';
import { entryKey, pullGame, setHidden, useStore } from './store';
import { SAVE_FAILED, hostSnapshot } from './saving';
import type { Farm, FarmId, GameState } from '../sim/state';
import { fieldSigns } from '../sim/advice';
import type { FieldSignPrefs } from './store';

/** Cheap fingerprint of everything that changes how the farms are drawn: `me`'s in full, the others' fields and buildings. */
const hedgeStep = (f: { hedge: number | null }) => (f.hedge === null || f.hedge === undefined ? '' : Math.round(f.hedge * 10));

/**
 * Each farm's part of the key, kept while its fields and buildings are the same objects: updates
 * share what didn't change, so only a farm whose fields or buildings changed is fingerprinted again.
 */
const farmKeys = new WeakMap<object, { buildings: object; mine: boolean; key: string }>();

function farmKey(farm: Readonly<Farm>, mine: boolean): string {
  const c = farmKeys.get(farm.fields);
  if (c && c.buildings === farm.buildings && c.mine === mine) return c.key;
  let k = `${farm.colour}|${farm.buildings.length}|`;
  // Hedges in tenths of grown, so a growing hedge redraws a few times a year, not daily.
  for (const f of Object.values(farm.fields)) k += mine ? `${f.id}:${patternId(f)}:${f.fenced ? 1 : 0}:${f.tenure}:${hedgeStep(f)};` : `${f.id}:${patternId(f)}:${hedgeStep(f)};`;
  for (const b of farm.buildings) k += `${b.id}@${b.lon},${b.lat},${b.rotation},${b.slots?.join('+') ?? ''};`; // a moved building is redrawn
  farmKeys.set(farm.fields, { buildings: farm.buildings, mine, key: k });
  return k;
}

function visualKey(s: Readonly<GameState>, me: FarmId): string {
  let k = `${me}|`;
  for (const id of Object.keys(s.farms).sort()) k += `#${id}${farmKey(s.farms[id], id === me)}`;
  return k;
}

const AUTOSAVE_MS = 20_000;
/**
 * Least real time between the re-renders the running clock asks for. At Very fast a game hour
 * passes every frame; re-rendering the HUD each time would be ~48 renders a second for numbers
 * nobody can read that fast. Player actions still re-render at once (`send`), and so does pausing.
 */
const UI_BUMP_MS = 110;
/**
 * Up to this many game hours a second, animals and cars move at their natural pace; above it they
 * speed up with the game. Calm runs far slower than this, and wandering cows shouldn't freeze there.
 */
const ANIM_NATURAL_HOURS_PER_SEC = 2;
/** Above this speed whole days flash by, so the map stays in daylight rather than strobing. */
const MAX_DAYNIGHT_HOURS_PER_SEC = 24;
/** Real seconds over which the light catches up after a jump (speed change, toggle, loading a save). */
const LIGHT_EASE_SEC = 0.4;
/** Snow, rime and ice fade in and out over this long, so a day's change at Very fast blends rather than pops. */
const SNOW_EASE_SEC = 1.2;

/**
 * The page's animation loop. The host runs the clock (`host/core.ts`); this only draws: it hands
 * the map the latest game and where the clock is within the hour, eases the light, turns the
 * diary's important news into notification cards, re-renders the UI when updates arrive, and autosaves the host's snapshot.
 */
export function startLoop(): () => void {
  // Say so once when autosaving starts failing, not every 20 seconds; again only after a save has worked.
  let saveFailing = false;
  /** The UI revision last saved: nothing changes while paused and idle, so there is nothing to save again. */
  let savedRev = -1;
  const autosave = async () => {
    const { me, rev } = useStore.getState();
    if (rev === savedRev) return;
    try {
      const g = await hostSnapshot();
      if (!g?.farms[me]?.homeFieldId) return;
      await saveGame(AUTOSAVE, g, me);
      savedRev = rev;
      saveFailing = false;
    } catch {
      if (!saveFailing) useStore.getState().toast(SAVE_FAILED, 'error');
      saveFailing = true;
    }
  };
  let dark = 0;
  /** Snow, rime and ice as shown, easing towards the game's. */
  let snow = 0;
  let rime = 0;
  let ice = 0;
  let lightMode = '';
  let easing = true;
  let lastLightEpoch = -1;
  let last = performance.now();
  let lastKey = '';
  let lastSave = performance.now();
  let lastEntry = '';
  let lastEpoch = -1;
  let lastMe = '';
  /** The game object last looked at; a new one means an update arrived. */
  let lastSeen: Readonly<GameState> | null = null;
  /** The game and the sign choices the field signs were last worked out for. */
  let signsFor: [Readonly<GameState> | null, FieldSignPrefs | null, string] = [null, null, ''];
  /** Whether every field's edge was last drawn, or null before the first frame. */
  let outlinesShown: boolean | null = null;
  let raf = 0;
  /** Updates have arrived since the UI last re-rendered. */
  let dirty = false;
  let lastBump = 0;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    pullGame();
    const st = useStore.getState();
    const g = st.game;
    const map = st.map;
    const host = st.host;
    const me = st.me;
    const farm = g?.farms[me];
    if (!g || !map || !farm || !host) return;
    if (host.epoch !== lastEpoch || me !== lastMe) {
      // new or loaded game, or this browser now plays another farm
      lastEpoch = host.epoch;
      lastMe = me;
      lastKey = '';
      lastEntry = entryKey(farm.log.at(-1));
      // A loaded game's diary counts as read, and the last game's reminders no longer apply.
      useStore.setState((s) => ({ diarySeen: lastEntry, notes: s.notes.filter((n) => n.kind !== 'reminder') }));
    }
    const { frac, hoursPerSec } = host.clockAt(now);

    if (g !== lastSeen) {
      lastSeen = g;
      dirty = true;
      const key = visualKey(g, me);
      if (key !== lastKey) {
        map.syncFarm(g, me);
        lastKey = key;
      }
    }
    if (signsFor[0] !== g || signsFor[1] !== st.fieldSigns || signsFor[2] !== me) {
      signsFor = [g, st.fieldSigns, me];
      map.setFieldSigns(farm, farm.homeFieldId ? signsOf(g.world, farm, st.fieldSigns) : []);
    }
    // Every field's edge while choosing a home, so they can be told apart; after that, as the player chose.
    const outlines = st.fieldOutlines || !farm.homeFieldId;
    if (outlines !== outlinesShown) {
      outlinesShown = outlines;
      map.setFieldOutlines(outlines);
    }
    const [lon, lat] = st.region?.center ?? [9.94, 55.255];
    // Daylight while choosing a home field (the game begins at dawn), easing into the hour once it's chosen.
    const cycle = st.dayNight && hoursPerSec < MAX_DAYNIGHT_HOURS_PER_SEC && !!g.farms[me]?.homeFieldId;
    const target = cycle ? darkness(g.world.hour + frac, lat, lon) : 0;
    // Follow the clock exactly, but ease across jumps (toggle, very fast speed, new or loaded game).
    if (`${cycle}` !== lightMode || host.epoch !== lastLightEpoch) {
      lightMode = `${cycle}`;
      lastLightEpoch = host.epoch;
      easing = true;
    }
    if (easing) {
      dark += (target - dark) * (1 - Math.exp(-dt / LIGHT_EASE_SEC));
      if (Math.abs(target - dark) < 0.02) easing = false;
    } else dark = target;
    map.setDarkness(dark);
    // The seasons: the calendar grades the photo; lying snow, a frosty morning's rime and ice on the water come from the weather.
    const seasons = st.seasons && !!g.farms[me]?.homeFieldId;
    const wx = g.world.weather;
    const at = toDate(g.world.hour);
    const hourOfDay = at.hour + frac;
    const ease = (shown: number, target: number) => shown + (target - shown) * (1 - Math.exp(-dt / SNOW_EASE_SEC));
    snow = ease(snow, seasons ? (wx.snow ?? 0) : 0);
    // Rime burns off through the morning, which only reads while the day/night cycle runs.
    rime = ease(rime, seasons && cycle ? rimeAt(wx.kind === 'frost', hourOfDay) : 0);
    ice = ease(ice, seasons && (wx.temp < -1 || ((wx.snow ?? 0) > 0.3 && wx.temp <= 1)) ? 1 : 0);
    map.setSeason(seasonLook(seasons ? at.dayOfYear + hourOfDay / 24 : SUMMER_DAY, snow, rime, ice));
    // Paused is 0, which the map relies on to skip unchanged frames.
    const animDt = hoursPerSec > 0 ? dt * Math.max(1, hoursPerSec / ANIM_NATURAL_HOURS_PER_SEC) : 0;
    map.frame(g, me, frac, animDt, dt);

    // Surface the important new entries in this farm's diary as cards; the rest wait in the diary (its badge counts them).
    let urgent = false;
    const newest = entryKey(farm.log.at(-1));
    if (newest !== lastEntry) {
      const from = farm.log.findLastIndex((e) => entryKey(e) === lastEntry);
      const fresh = farm.log.slice(from + 1);
      // Reminders stay until dismissed, so none may be lost in a busy frame at high speed.
      for (const e of fresh) if (e.kind === 'reminder') st.notify(e.msg, e.fieldId);
      // Big moments gather into one card, however many arrive in a frame; milestones get a golden one in the tray.
      const big = fresh.filter((e) => e.celebrate && e.celebrate.kind !== 'milestone').map((e) => e.celebrate!);
      if (big.length) st.celebrate({ levels: big.filter((c) => c.kind === 'level').map((c) => Number(c.id)), nodes: big.filter((c) => c.kind === 'node').map((c) => c.id) });
      for (const e of fresh) if (e.celebrate?.kind === 'milestone') st.toast(e.msg, 'celebrate');
      for (const e of fresh.filter((e) => e.kind === 'warn').slice(-3)) st.toast(e.msg, 'warn', e.fieldId);
      lastEntry = newest;
      // A reminder or a celebration shows at once; other news waits for the next throttled re-render (a tenth of a second at most).
      urgent = fresh.some((e) => e.kind === 'reminder' || !!e.celebrate);
    }

    // Throttled while the clock runs, diary news too (a busy farm logs several entries a game day).
    // Flushed at once when it stops, so a paused game shows its final state, and for reminders and
    // celebrations, so the panels agree with their cards.
    if (dirty && (urgent || hoursPerSec === 0 || now - lastBump >= UI_BUMP_MS)) {
      dirty = false;
      lastBump = now;
      st.bump();
    }

    if (now - lastSave > AUTOSAVE_MS && farm.homeFieldId) {
      lastSave = now;
      void autosave();
    }
  };
  raf = requestAnimationFrame(frame);

  const onHide = () => {
    const hide = document.visibilityState === 'hidden';
    // The clock waits while the tab is hidden, as it always has; save on the way out.
    setHidden(hide);
    if (hide) void autosave();
  };
  document.addEventListener('visibilitychange', onHide);
  return () => {
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onHide);
  };
}

/** One sign per field: its most urgent need among the kinds the player has turned on. */
function signsOf(w: GameState['world'], farm: Farm, prefs: FieldSignPrefs) {
  const out: { fieldId: string; kind: ReturnType<typeof fieldSigns>[number]['kind'] }[] = [];
  for (const f of Object.values(farm.fields)) {
    const sign = fieldSigns(w, farm, f).find((x) => prefs[x.group]);
    if (sign) out.push({ fieldId: f.id, kind: sign.kind });
  }
  return out;
}

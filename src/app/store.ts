import { useRef, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { BuildingType, Difficulty } from '../sim/data';
import { PLAYER, type Farm, type FarmId, type GameState, type LogEntry, type World } from '../sim/state';
import type { Command } from '../sim/apply';
import type { ReplayRecord } from '../sim/replay';
import type { Region } from '../geo/region';
import { DEFAULT_REGION, REGIONS } from '../geo/regions';
import type { GameHost } from '../host/host';
import { SPEEDS } from '../host/protocol';
import { NODE_IDS } from '../sim/progress';
import type { MapPick, MapView } from '../map/MapView';
import type { EntryRef } from './encyclopedia';
import { setPlaying, track, trackCommand } from './analytics';

/** Game hours per real second for each speed setting (the host's clock runs at these). */
export { SPEEDS };
export const SPEED_LABELS = ['Pause', 'Calm', 'Normal', 'Fast', 'Very fast'];
/** How many speed settings this build offers: Very fast is a development tool, left out of release builds. */
export const SPEED_COUNT = import.meta.env.DEV ? SPEEDS.length : SPEEDS.length - 1;

export type PanelId = 'fields' | 'build' | 'machinery' | 'animals' | 'market' | 'finance' | 'stats' | 'progress' | 'plan' | 'rivals' | 'log' | 'settings' | 'saves' | 'about' | 'encyclopedia';

/** A big moment on screen: new farm levels and nodes learned, gathered into one card. The game waits meanwhile. */
export interface Celebration {
  levels: number[];
  nodes: string[];
  /** The speed to carry on at. */
  resume: number;
}

/** Placement mode: a new building, or moving the building with id `moving`. */
export interface Placing {
  type: BuildingType;
  rotation: number;
  moving?: string;
}

/**
 * A card in the notification tray above the Diary button: a reminder that stays until dealt with,
 * or a warning or a word of feedback that fades. The same message again folds into one card (`count`).
 */
export interface Note {
  id: number;
  msg: string;
  kind: LogEntry['kind'] | 'error';
  fieldId?: string;
  /** Stays until dismissed (reminders). */
  sticky: boolean;
  count: number;
}

/** Identifies a diary entry across the host's copies (each update brings new objects). */
export const entryKey = (e: LogEntry | undefined) => (e ? `${e.t}|${e.kind}|${e.msg}` : '');

/** How many entries in `log` came after the one with key `seen` (all of them if it has scrolled out of the diary). */
export function unreadCount(log: readonly LogEntry[], seen: string): number {
  if (!log.length || entryKey(log.at(-1)) === seen) return 0;
  return log.length - 1 - log.findLastIndex((e) => entryKey(e) === seen);
}

interface Store {
  /** The region to farm in; the map follows it. Remembered per browser. */
  regionId: string;
  region: Region | null;
  /**
   * Whether the region's fields and the game host are wanted yet. The start screen shows only the
   * aerial map; they load once a game is opened or a new farm goes to choose its home field.
   */
  regionNeeded: boolean;
  /** A loaded game waiting for its region's map (and host) to load. */
  pendingGame: GameState | null;
  /**
   * Where the game runs (`host/`): in a Web Worker, or in the page. It owns the live game and the
   * clock; the UI sends it commands and the speed. One per region, made with the map.
   */
  host: GameHost | null;
  /**
   * The game as the host last sent it: read-only (frozen in development), replaced by every update.
   * Never change it; send a command.
   */
  game: Readonly<GameState> | null;
  /** The farm this browser plays: UI state, never game state. Single-player is farm `PLAYER`. */
  me: FarmId;
  map: MapView | null;
  /**
   * Bumped whenever the game state changes, so components re-render: at once after a player
   * action, and at most about ten times a second while the clock runs (see `loop.ts`).
   */
  rev: number;
  /** The speed this browser asks the host for (an index into `SPEEDS`). */
  speed: number;
  selectedFieldId: string | null;
  hover: { id: string; x: number; y: number } | null;
  /** The map icon whose popup is open, and where it was. */
  picked: { pick: MapPick; at: [number, number] } | null;
  /** Placement mode: a new building, or moving the building with id `moving`. */
  placing: Placing | null;
  /** Setting down beehives: the id of the herd of hives being placed on its field. */
  placingHives: string | null;
  panel: PanelId | null;
  /** The notification tray, oldest first. */
  notes: Note[];
  /** The newest diary entry the player has seen (`entryKey`), for the Diary's unread badge. */
  diarySeen: string;
  /** Day/night cycle: the map darkens after sunset and the lights come on. Remembered per browser. */
  dayNight: boolean;
  /** Seasons on the map: the land is graded through the year, with snow in winter. Remembered per browser. */
  seasons: boolean;
  /** Signs on the map for what fields need: `work` (harvest, sow, mow, plough) and `care` (crop care, fertility, animals). All on, except in development builds, where they can be chosen and are remembered per browser. */
  fieldSigns: FieldSignPrefs;
  /** Draw every field's edge on the map, not only your own, your neighbours' and the one under the pointer. Remembered per browser. */
  fieldOutlines: boolean;
  celebration: Celebration | null;
  /** The encyclopedia page last opened; it opens there again. */
  encyclopediaEntry: EntryRef;
  /** Development builds only: every farm book node is learned for this browser's farm. Remembered per browser. */
  devMode: boolean;

  bump(): void;
  /** Use this host for the region's games (or none), following its updates. */
  attachHost(host: GameHost | null): void;
  /**
   * Send a player command to the host, as this browser's farm. A refusal is shown in the tray and
   * changes nothing; success re-renders at once (the change has arrived by then). Resolves to whether it was done.
   */
  send(cmd: Command): Promise<boolean>;
  /**
   * Development: run `fn(state, arg, kit)` on the host's live game (see `GameHost.debug`) and show
   * the change at once. Resolves to `fn`'s result.
   */
  debug(fn: (s: GameState, arg: any, kit: any) => unknown, arg?: unknown): Promise<unknown>;
  /** This session's commands as a replay record (for bug reports), or null without a game. */
  replay(): Promise<ReplayRecord | null>;
  /** A card in the tray that fades after a while. */
  toast(msg: string, kind?: Note['kind'], fieldId?: string): void;
  /** A reminder card that stays until dismissed. */
  notify(msg: string, fieldId?: string): void;
  dismiss(id: number): void;
  dismissAll(): void;
  /** The diary has been read up to this entry (`entryKey`). */
  markDiarySeen(key: string): void;
  setPanel(p: PanelId | null): void;
  /** Open the encyclopedia, at this entry if given. */
  openEncyclopedia(entry?: EntryRef): void;
  toggleDayNight(): void;
  toggleSeasons(): void;
  setFieldSigns(group: keyof FieldSignPrefs, on: boolean): void;
  setFieldOutlines(on: boolean): void;
  /** Development builds only: turn dev mode on or off. Off doesn't forget what was learned. */
  setDevMode(on: boolean): void;
  /** Show (or add to) the celebration card, pausing the game. */
  celebrate(c: { levels?: number[]; nodes?: string[] }): void;
  /** Close the celebration card and carry on at the earlier speed. */
  endCelebration(): void;
  /** Start-screen choice of where to farm. The aerial map moves there; its fields load when needed. */
  chooseRegion(id: string): void;
  /** Load the chosen region's fields and game host, resolving once they are ready. */
  needRegion(): Promise<void>;
  /** Begin a new game in this region, with a fresh seed. The player then picks a home field. */
  newGame(difficulty: Difficulty): Promise<void>;
  /** Play a loaded or imported game, switching the map to its region if need be. */
  openGame(g: GameState): Promise<void>;
  /** Leave the game for the title screen. Saving first is up to the caller. */
  closeGame(): void;
  /** Select a field (or none), on the map too; `fly` also moves the map to it. */
  selectField(id: string | null, fly?: boolean): void;
  /** Start, rotate or end placement mode, on the map too. */
  setPlacing(p: Placing | null): void;
  /** Start or end setting down this farm's herd of beehives `herdId` on its field, on the map too. */
  setPlacingHives(herdId: string | null): void;
}

/** UI state that belongs to one game, cleared when a game is opened or closed. */
const FRESH_UI = { selectedFieldId: null, panel: null, placing: null, placingHives: null, picked: null, hover: null, celebration: null } as const;

let noteId = 1;
/** The fade-out timers of the cards that fade, by note id. */
const noteTimers = new Map<number, ReturnType<typeof setTimeout>>();
/** At most this many cards in the tray; the oldest that would fade anyway go first. */
const MAX_NOTES = 5;
/** Stops following the current host's updates. */
let unfollow: (() => void) | null = null;
/** The tab is hidden: the clock waits, as it did when the page ran it from animation frames. */
let hidden = false;

/** Tell the host the speed this browser asks for (paused while the tab is hidden). */
function pushSpeed() {
  const { host, speed } = useStore.getState();
  host?.setSpeed(hidden ? 0 : Math.min(speed, SPEED_COUNT - 1));
}

/** Take the host's latest copy of the game into the store, if it changed. Returns the game. */
export function pullGame(): Readonly<GameState> | null {
  const { host, game } = useStore.getState();
  if (host && host.game !== game) useStore.setState({ game: host.game });
  return useStore.getState().game;
}

/** The tab was hidden or shown again. */
export function setHidden(h: boolean) {
  hidden = h;
  pushSpeed();
}

const REGION_KEY = 'open-farming:region';
function storedRegion(): string {
  try {
    const id = localStorage.getItem(REGION_KEY);
    return id && REGIONS[id] ? id : DEFAULT_REGION;
  } catch {
    return DEFAULT_REGION;
  }
}

const DEV_KEY = 'open-farming:dev';
function storedDevMode(): boolean {
  if (!import.meta.env.DEV) return false;
  try {
    return localStorage.getItem(DEV_KEY) === '1';
  } catch {
    return false;
  }
}

const SEASONS_KEY = 'open-farming:seasons';
function storedSeasons(): boolean {
  try {
    return localStorage.getItem(SEASONS_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Which field signs the map shows. */
export interface FieldSignPrefs {
  work: boolean;
  care: boolean;
}

const SIGNS_KEY = 'open-farming:field-signs';
function storedFieldSigns(): FieldSignPrefs {
  // Only development builds offer the choice; players get every sign.
  if (!import.meta.env.DEV) return { work: true, care: true };
  try {
    const v = JSON.parse(localStorage.getItem(SIGNS_KEY) ?? '{}');
    return { work: v.work !== false, care: v.care !== false };
  } catch {
    return { work: true, care: true };
  }
}

const OUTLINES_KEY = 'open-farming:field-outlines';
function storedFieldOutlines(): boolean {
  try {
    return localStorage.getItem(OUTLINES_KEY) === '1';
  } catch {
    return false;
  }
}

const DAYNIGHT_KEY = 'open-farming:daynight';
function storedDayNight(): boolean {
  try {
    return localStorage.getItem(DAYNIGHT_KEY) !== '0';
  } catch {
    return true;
  }
}

/** How long a card that fades stays, in milliseconds: warnings longest, as they ask for something. */
function noteLife(kind: Note['kind']): number {
  return kind === 'warn' ? 10_000 : kind === 'error' ? 5000 : 6000;
}

/** Put a card in the tray, or fold it into the same message already there and start its time again. */
function pushNote(msg: string, kind: Note['kind'], fieldId: string | undefined, sticky: boolean) {
  const notes = useStore.getState().notes;
  const same = notes.find((n) => n.msg === msg && n.kind === kind);
  let id: number;
  if (same) {
    id = same.id;
    // Folded cards move to the newest place, nearest the Diary button.
    useStore.setState({ notes: [...notes.filter((n) => n !== same), { ...same, count: same.count + 1 }] });
  } else {
    id = noteId++;
    let next = [...notes, { id, msg, kind, fieldId, sticky, count: 1 }];
    while (next.length > MAX_NOTES) {
      const drop = next.find((n) => !n.sticky) ?? next[0];
      clearTimeout(noteTimers.get(drop.id));
      noteTimers.delete(drop.id);
      next = next.filter((n) => n !== drop);
    }
    useStore.setState({ notes: next });
  }
  if (sticky) return;
  clearTimeout(noteTimers.get(id));
  noteTimers.set(
    id,
    setTimeout(() => {
      noteTimers.delete(id);
      useStore.setState((s) => ({ notes: s.notes.filter((n) => n.id !== id) }));
    }, noteLife(kind)),
  );
}

export const useStore = create<Store>((set, get) => ({
  regionId: storedRegion(),
  region: null,
  regionNeeded: false,
  pendingGame: null,
  host: null,
  game: null,
  me: PLAYER,
  map: null,
  rev: 0,
  speed: 2,
  selectedFieldId: null,
  hover: null,
  picked: null,
  placing: null,
  placingHives: null,
  panel: null,
  notes: [],
  diarySeen: '',
  dayNight: storedDayNight(),
  seasons: storedSeasons(),
  fieldSigns: storedFieldSigns(),
  fieldOutlines: storedFieldOutlines(),
  celebration: null,
  encyclopediaEntry: { kind: 'crop', id: 'winterWheat' },
  devMode: storedDevMode(),

  bump: () => set((s) => ({ rev: s.rev + 1 })),
  attachHost(host) {
    unfollow?.();
    // A whole new game shows at once; patches are picked up once a frame by the loop (`pullGame`),
    // since at Very fast they arrive every game hour, faster than anyone could watch.
    unfollow = host?.subscribe((u) => u.full && set((s) => ({ game: u.game, rev: s.rev + 1 }))) ?? null;
    set({ host, game: host?.game ?? null });
    pushSpeed();
  },
  async send(cmd) {
    const { host, game, me } = get();
    if (!host || !game) return false;
    // The player's own doings ("Bought a tractor") shouldn't light the Diary badge.
    const caughtUp = unreadCount(game.farms[me]?.log ?? [], get().diarySeen) === 0;
    let err: string | null;
    try {
      err = await host.send(me, cmd);
    } catch (e) {
      err = String((e as Error)?.message ?? e);
    }
    if (err) {
      get().toast(err, 'error');
      return false;
    }
    // The change arrived before the answer: show it at once.
    set((s) => ({ game: host.game, rev: s.rev + 1 }));
    if (caughtUp) get().markDiarySeen(entryKey(host.game?.farms[me]?.log.at(-1)));
    trackCommand(cmd);
    return true;
  },
  async debug(fn, arg) {
    const host = get().host;
    if (!host) return undefined;
    const value = await host.debug(fn, arg);
    set((s) => ({ game: host.game, rev: s.rev + 1 }));
    return value;
  },
  async replay() {
    const r = await get().host?.replay();
    return r?.record ?? null;
  },
  notify(msg, fieldId) {
    pushNote(msg, 'reminder', fieldId, true);
  },
  toast(msg, kind = 'info', fieldId) {
    pushNote(msg, kind, fieldId, false);
  },
  dismiss(id) {
    clearTimeout(noteTimers.get(id));
    noteTimers.delete(id);
    set((s) => ({ notes: s.notes.filter((n) => n.id !== id) }));
  },
  dismissAll() {
    for (const t of noteTimers.values()) clearTimeout(t);
    noteTimers.clear();
    set({ notes: [] });
  },
  markDiarySeen(key) {
    if (get().diarySeen !== key) set({ diarySeen: key });
  },
  celebrate({ levels = [], nodes = [] }) {
    for (const level of levels) track('level_reached', { level });
    const cur = get().celebration;
    set({
      celebration: cur ? { ...cur, levels: [...cur.levels, ...levels], nodes: [...cur.nodes, ...nodes] } : { levels, nodes, resume: get().speed },
      speed: 0,
    });
  },
  endCelebration() {
    const c = get().celebration;
    if (!c) return;
    set({ celebration: null, speed: get().speed === 0 ? c.resume : get().speed });
  },
  setPanel(p) {
    const open = get().panel === p ? null : p;
    if (open) track('panel_opened', { panel: open });
    set({ panel: open });
  },
  openEncyclopedia: (entry) => set((s) => ({ panel: 'encyclopedia', encyclopediaEntry: entry ?? s.encyclopediaEntry })),
  toggleDayNight() {
    const dayNight = !get().dayNight;
    set({ dayNight });
    try {
      localStorage.setItem(DAYNIGHT_KEY, dayNight ? '1' : '0');
    } catch {
      // private mode or blocked storage: the toggle still works for this visit
    }
  },
  toggleSeasons() {
    const seasons = !get().seasons;
    set({ seasons });
    try {
      localStorage.setItem(SEASONS_KEY, seasons ? '1' : '0');
    } catch {
      // private mode or blocked storage: the toggle still works for this visit
    }
  },
  setFieldSigns(group, on) {
    const fieldSigns = { ...get().fieldSigns, [group]: on };
    set({ fieldSigns });
    try {
      localStorage.setItem(SIGNS_KEY, JSON.stringify(fieldSigns));
    } catch {
      // private mode or blocked storage: the choice still holds for this visit
    }
  },
  setFieldOutlines(on) {
    set({ fieldOutlines: on });
    try {
      localStorage.setItem(OUTLINES_KEY, on ? '1' : '0');
    } catch {
      // private mode or blocked storage: the choice still holds for this visit
    }
  },
  setDevMode(on) {
    if (!import.meta.env.DEV) return;
    set({ devMode: on });
    try {
      localStorage.setItem(DEV_KEY, on ? '1' : '0');
    } catch {
      // dev mode still holds for this visit
    }
  },
  chooseRegion(id) {
    if (!REGIONS[id] || id === get().regionId) return;
    // Browsing places on the start screen loads no fields, only the aerial map.
    set({ regionId: id, regionNeeded: false, game: null, selectedFieldId: null, hover: null });
    try {
      localStorage.setItem(REGION_KEY, id);
    } catch {
      // the choice still holds for this visit
    }
  },
  needRegion() {
    const ready = (s: Store) => s.region?.id === s.regionId && !!s.host;
    if (ready(get())) return Promise.resolve();
    set({ regionNeeded: true });
    return new Promise<void>((resolve) => {
      const off = useStore.subscribe((s) => {
        if (!ready(s)) return;
        off();
        resolve();
      });
    });
  },
  async newGame(difficulty) {
    await get().needRegion();
    const { host, region } = get();
    if (!host || !region) return;
    set({ ...FRESH_UI, me: PLAYER });
    await host.open({ newGame: { regionId: region.id, seed: Date.now() % 2 ** 31, difficulty } });
    track('game_started', { region: region.id, difficulty });
    setPlaying(true);
    set((s) => ({ rev: s.rev + 1 }));
  },
  async openGame(g) {
    const st = get();
    const regionId = g.world.regionId;
    // Keep playing the same farm if the game has it; otherwise the first player's.
    const me = g.farms[st.me] ? st.me : PLAYER;
    track('game_loaded', { region: regionId });
    setPlaying(true);
    // Only while the loaded map is the chosen place: just after switching place the old region and host linger until App swaps them.
    if (regionId === st.region?.id && st.region.id === st.regionId && st.host) {
      set({ ...FRESH_UI, me });
      st.map?.setSelected(null);
      st.map?.setPlacement(null);
      st.map?.setHivePlacement(null);
      await st.host.open({ state: g });
      set((s) => ({ rev: s.rev + 1 }));
      const home = g.farms[me].homeFieldId;
      if (home) st.map?.flyToField(home);
      return;
    }
    if (!REGIONS[regionId]) return st.toast('This save is from a place the game no longer knows.', 'error');
    // The map and host are rebuilt for the save's region; App opens the game once they're ready.
    set({ ...FRESH_UI, game: null, pendingGame: g, me, regionId, regionNeeded: true });
  },
  closeGame() {
    const st = get();
    set({ ...FRESH_UI, rev: st.rev + 1 });
    setPlaying(false);
    // The host's copy goes at once (`game` becomes null through the update).
    void st.host?.close().catch(() => {});
    st.map?.setSelected(null);
    st.map?.setPlacement(null);
    st.map?.setHivePlacement(null);
  },
  selectField(id, fly = false) {
    set({ selectedFieldId: id });
    const map = get().map;
    map?.setSelected(id);
    if (id && fly) map?.flyToField(id);
  },
  setPlacing(p) {
    if (p && get().placingHives) get().setPlacingHives(null);
    set({ placing: p });
    if (p) get().map?.setPlacement(p.type, p.rotation, p.moving);
    else get().map?.setPlacement(null);
  },
  setPlacingHives(herdId) {
    const st = get();
    const h = herdId ? st.game?.farms[st.me]?.herds.find((x) => x.id === herdId) : undefined;
    const placing = h && h.species === 'bees' && h.location.kind === 'field' ? h : null;
    if (placing && st.placing) st.setPlacing(null);
    set({ placingHives: placing?.id ?? null });
    st.map?.setHivePlacement(placing && { herdId: placing.id, fieldId: placing.location.id, count: placing.count });
  },
}));

/** The game as this browser sees it: the whole state, the shared world, and this browser's farm. */
export interface GameView {
  s: GameState;
  w: World;
  /** This browser's farm, `s.farms[me]`. */
  farm: Farm;
  me: FarmId;
}

/** The game as this browser sees it, or null when no game is open. */
export function gameView(st: { game: Readonly<GameState> | null; me: FarmId } = useStore.getState()): GameView | null {
  const s = st.game;
  const farm = s?.farms[st.me];
  return s && farm ? { s, w: s.world, farm, me: st.me } : null;
}

/** Re-render on game changes and return the game as this browser sees it. Meant for components shown while a game is open. */
export function useGame(): GameView {
  useStore((s) => s.rev);
  useStore((s) => s.me);
  return gameView()!;
}

/**
 * Read one value from the game, re-rendering only when it changes (by `isEqual`, default
 * `Object.is`). Cheaper than `useGame()` for small, hot bits of the HUD such as the money or
 * the date, which otherwise re-render with every revision. Meant for components shown while a game is loaded.
 */
export function useGameSelector<T>(fn: (v: GameView) => T, isEqual: (a: T, b: T) => boolean = Object.is): T {
  // The revision says when to look again: the game itself is replaced by every update (once a
  // frame while the clock runs), but the revision is bumped at most about ten times a second.
  const cache = useRef<{ rev: number; me: FarmId; fn: (v: GameView) => T; value: T } | null>(null);
  const snapshot = () => {
    const st = useStore.getState();
    const { rev, me } = st;
    const c = cache.current;
    if (c && c.rev === rev && c.me === me && c.fn === fn) return c.value;
    const v = gameView(st);
    // Closing the game reaches subscribers just before they unmount: keep showing the last value.
    if (!v) return c ? c.value : (undefined as T);
    const value = fn(v);
    // Keep the old value when it is equal, so React sees no change and skips the render.
    const keep = c !== null && isEqual(c.value, value);
    cache.current = { rev, me, fn, value: keep ? c.value : value };
    return cache.current.value;
  };
  return useSyncExternalStore(useStore.subscribe, snapshot);
}

// Speed changes and a new host reach the host's clock.
useStore.subscribe((s, prev) => {
  if (s.speed !== prev.speed || s.host !== prev.host) pushSpeed();
});

// Dev mode: learn the whole farm book for this browser's farm, on the host, whenever a game is open without it.
let unlocking = false;
if (import.meta.env.DEV) {
  useStore.subscribe((s) => {
    const farm = s.devMode && s.game ? s.game.farms[s.me] : null;
    if (!farm || unlocking || farm.progress.learned.length >= NODE_IDS.length) return;
    unlocking = true;
    void s
      .debug((g: GameState, me: FarmId, kit: { unlockAll(farm: Farm): void }) => kit.unlockAll(g.farms[me]), s.me)
      .finally(() => (unlocking = false));
  });
}

// Handy for debugging and automated browser checks (see docs/development.md).
if (import.meta.env.DEV) {
  (window as any).__of = useStore;
  void Promise.all([import('../sim/apply'), import('../sim/state'), import('../sim/progress'), import('../sim/replay'), import('../geo/context')]).then(([apply, state, progress, replay, context]) => {
    (window as any).__ofsim = { ...apply, ...state, ...progress, ...replay, ...context };
    (window as any).__ofreplay = {
      /** This session's replay record: the start state and every command applied since. */
      record: () => useStore.getState().replay(),
      /** Save the record as a JSON file, to attach to a bug report. */
      async download() {
        const r = await useStore.getState().replay();
        if (!r) return false;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(r)], { type: 'application/json' }));
        a.download = `barley-and-bay-replay-${r.regionId}-${r.seed}-h${r.endHour}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        return true;
      },
      /** Play the record again from its start and check it ends where the host's game is now. */
      async check() {
        const { host, region } = useStore.getState();
        const r = await host?.replay();
        if (!r || !region) return null;
        return JSON.stringify(replay.replayAll(r.record, context.regionContext(region))) === JSON.stringify(r.state);
      },
      /** Check that this page's copy of the game equals the host's (pause first, or it may be an update behind). */
      async mirror() {
        const host = useStore.getState().host;
        const s = await host?.snapshot();
        return !!s && JSON.stringify(s) === JSON.stringify(host?.game);
      },
    };
  });
}

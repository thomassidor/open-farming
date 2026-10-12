import { useRef, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { BuildingType } from '../sim/data';
import { PLAYER, type Farm, type FarmId, type GameState, type LogEntry, type World } from '../sim/state';
import type { Command } from '../sim/apply';
import { applyLogged, replayRecord, type CommandEntry, type ReplayRecord } from '../sim/replay';
import type { Region } from '../geo/region';
import { regionContext } from '../geo/context';
import { DEFAULT_REGION, REGIONS } from '../geo/regions';
import type { MapPick, MapView } from '../map/MapView';

/** Game hours per real second for each speed setting. */
export const SPEEDS = [0, 0.5, 2, 8, 48];
export const SPEED_LABELS = ['Pause', 'Calm', 'Normal', 'Fast', 'Very fast'];

export type PanelId = 'fields' | 'build' | 'machinery' | 'animals' | 'market' | 'finance' | 'progress' | 'rivals' | 'log' | 'settings' | 'saves';

/** A big moment on screen: new farm levels and nodes learned, gathered into one card. The game waits meanwhile. */
export interface Celebration {
  levels: number[];
  nodes: string[];
  /** The speed to carry on at. */
  resume: number;
}

export interface Notice {
  id: number;
  msg: string;
  fieldId?: string;
}

/** Placement mode: a new building, or moving the building with id `moving`. */
export interface Placing {
  type: BuildingType;
  rotation: number;
  moving?: string;
}

export interface Toast {
  id: number;
  msg: string;
  kind: LogEntry['kind'] | 'error';
}

interface Store {
  /** The region to farm in; the map follows it. Remembered per browser. */
  regionId: string;
  region: Region | null;
  /** A loaded game waiting for its region's map to load. */
  pendingGame: GameState | null;
  game: GameState | null;
  /** The farm this browser plays: UI state, never game state. Single-player is farm `PLAYER`. */
  me: FarmId;
  map: MapView | null;
  /**
   * Bumped whenever the game state changes, so components re-render: at once after a player
   * action, and at most about ten times a second while the clock runs (see `loop.ts`).
   */
  rev: number;
  speed: number;
  selectedFieldId: string | null;
  hover: { id: string; x: number; y: number } | null;
  /** The map icon whose popup is open, and where it was. */
  picked: { pick: MapPick; at: [number, number] } | null;
  /** Placement mode: a new building, or moving the building with id `moving`. */
  placing: Placing | null;
  panel: PanelId | null;
  toasts: Toast[];
  /** Reminders that stay on screen until the player deals with them. */
  notices: Notice[];
  /** Day/night cycle: the map darkens after sunset and the lights come on. Remembered per browser. */
  dayNight: boolean;
  celebration: Celebration | null;

  bump(): void;
  /**
   * Send a player command to the game (`sim/apply`), as this browser's farm. A refusal is shown
   * as a toast and changes nothing; success re-renders at once. Returns whether it was done.
   */
  send(cmd: Command): boolean;
  /** This session's commands as a replay record (for bug reports), or null before the first command. */
  replay(): ReplayRecord | null;
  toast(msg: string, kind?: Toast['kind']): void;
  notify(msg: string, fieldId?: string): void;
  dismiss(id: number): void;
  setPanel(p: PanelId | null): void;
  toggleDayNight(): void;
  /** Show (or add to) the celebration card, pausing the game. */
  celebrate(c: { levels?: number[]; nodes?: string[] }): void;
  /** Close the celebration card and carry on at the earlier speed. */
  endCelebration(): void;
  /** Start-screen choice of where to farm. Loads that region's map. */
  chooseRegion(id: string): void;
  /** Play a loaded or imported game, switching the map to its region if need be. */
  openGame(g: GameState): void;
  /** Leave the game for the title screen. Saving first is up to the caller. */
  closeGame(): void;
  /** Select a field (or none), on the map too; `fly` also moves the map to it. */
  selectField(id: string | null, fly?: boolean): void;
  /** Start, rotate or end placement mode, on the map too. */
  setPlacing(p: Placing | null): void;
}

/** UI state that belongs to one game, cleared when a game is opened or closed. */
const FRESH_UI = { selectedFieldId: null, panel: null, placing: null, picked: null, hover: null, celebration: null } as const;

let toastId = 1;

/**
 * The commands applied to the current game in this session, and the state they started from.
 * Kept outside `GameState` (saves don't grow) and outside React state (nothing renders from it).
 * It starts with the first command after a game is opened, so a loaded save starts it afresh.
 */
let session: { game: GameState; start: GameState; entries: CommandEntry[] } | null = null;

const REGION_KEY = 'open-farming:region';
function storedRegion(): string {
  try {
    const id = localStorage.getItem(REGION_KEY);
    return id && REGIONS[id] ? id : DEFAULT_REGION;
  } catch {
    return DEFAULT_REGION;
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

export const useStore = create<Store>((set, get) => ({
  regionId: storedRegion(),
  region: null,
  pendingGame: null,
  game: null,
  me: PLAYER,
  map: null,
  rev: 0,
  speed: 2,
  selectedFieldId: null,
  hover: null,
  picked: null,
  placing: null,
  panel: null,
  toasts: [],
  notices: [],
  dayNight: storedDayNight(),
  celebration: null,

  bump: () => set((s) => ({ rev: s.rev + 1 })),
  send(cmd) {
    const { game: g, region } = get();
    if (!g || !region) return false;
    if (session?.game !== g) session = { game: g, start: structuredClone(g), entries: [] };
    const err = applyLogged(g, session.entries, get().me, cmd, regionContext(region));
    if (err) {
      get().toast(err, 'error');
      return false;
    }
    get().bump();
    return true;
  },
  replay() {
    const g = get().game;
    return session && session.game === g ? replayRecord(session.start, session.entries, g.world.hour) : null;
  },
  notify(msg, fieldId) {
    set((s) => ({ notices: [...s.notices, { id: toastId++, msg, fieldId }] }));
  },
  dismiss(id) {
    set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
  },
  toast(msg, kind = 'info') {
    const id = toastId++;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, msg, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 4000 : 5500);
  },
  celebrate({ levels = [], nodes = [] }) {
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
  setPanel: (p) => set((s) => ({ panel: s.panel === p ? null : p })),
  toggleDayNight() {
    const dayNight = !get().dayNight;
    set({ dayNight });
    try {
      localStorage.setItem(DAYNIGHT_KEY, dayNight ? '1' : '0');
    } catch {
      // private mode or blocked storage: the toggle still works for this visit
    }
  },
  chooseRegion(id) {
    if (!REGIONS[id] || id === get().regionId) return;
    set({ regionId: id, game: null, selectedFieldId: null, hover: null });
    try {
      localStorage.setItem(REGION_KEY, id);
    } catch {
      // the choice still holds for this visit
    }
  },
  openGame(g) {
    const st = get();
    const regionId = g.world.regionId;
    // Keep playing the same farm if the game has it; otherwise the first player's.
    const me = g.farms[st.me] ? st.me : PLAYER;
    if (regionId === st.region?.id) {
      set({ ...FRESH_UI, game: g, me, rev: st.rev + 1 });
      st.map?.setSelected(null);
      st.map?.setPlacement(null);
      const home = g.farms[me].homeFieldId;
      if (home) st.map?.flyToField(home);
      return;
    }
    if (!REGIONS[regionId]) return st.toast('This save is from a place the game no longer knows.', 'error');
    // The map is rebuilt for the save's region; App hands over the game once it's ready.
    set({ ...FRESH_UI, game: null, pendingGame: g, me, regionId });
  },
  closeGame() {
    const st = get();
    set({ ...FRESH_UI, game: null, rev: st.rev + 1 });
    st.map?.setSelected(null);
    st.map?.setPlacement(null);
  },
  selectField(id, fly = false) {
    set({ selectedFieldId: id });
    const map = get().map;
    map?.setSelected(id);
    if (id && fly) map?.flyToField(id);
  },
  setPlacing(p) {
    set({ placing: p });
    if (p) get().map?.setPlacement(p.type, p.rotation, p.moving);
    else get().map?.setPlacement(null);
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
export function gameView(st: { game: GameState | null; me: FarmId } = useStore.getState()): GameView | null {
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
  // The game is mutated in place, so the revision (and the game object) says when to look again.
  const cache = useRef<{ rev: number; game: GameState | null; me: FarmId; fn: (v: GameView) => T; value: T } | null>(null);
  const snapshot = () => {
    const st = useStore.getState();
    const { rev, game, me } = st;
    const c = cache.current;
    if (c && c.rev === rev && c.game === game && c.me === me && c.fn === fn) return c.value;
    const v = gameView(st);
    // Closing the game reaches subscribers just before they unmount: keep showing the last value.
    if (!v) return c ? c.value : (undefined as T);
    const value = fn(v);
    // Keep the old value when it is equal, so React sees no change and skips the render.
    const keep = c !== null && isEqual(c.value, value);
    cache.current = { rev, game, me, fn, value: keep ? c.value : value };
    return cache.current.value;
  };
  return useSyncExternalStore(useStore.subscribe, snapshot);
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
      download() {
        const r = useStore.getState().replay();
        if (!r) return false;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(r)], { type: 'application/json' }));
        a.download = `open-farming-replay-${r.regionId}-${r.seed}-h${r.endHour}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        return true;
      },
      /** Play the record again from its start and check it ends where the live game is now. */
      check() {
        const { game, region } = useStore.getState();
        const r = useStore.getState().replay();
        if (!r || !game || !region) return null;
        return JSON.stringify(replay.replayAll(r, context.regionContext(region))) === JSON.stringify(game);
      },
    };
  });
}

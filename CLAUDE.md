# CLAUDE.md

Homefield Farms: a calm, Sim Farm–style farming game on real Danish fields (Kirke Hyllinge, Jyllinge, Torø Huse, Morup Mølle or Østerlars; see `geo/regions.ts`), shown over aerial imagery. It's a static browser app: Vite, TypeScript, React, Zustand and MapLibre GL, with no backend.

Detailed docs are in `docs/`: [architecture](docs/architecture.md), [simulation](docs/simulation.md), [map and rendering](docs/map-rendering.md), [data](docs/data.md), [development](docs/development.md), [multiplayer](docs/multiplayer.md) (the plan the code is heading towards) and [decisions](docs/decisions.md) (choices not to re-argue; add one when you make a choice someone could reasonably undo). Read the relevant one before larger changes.

## Commands
```bash
npm run dev            # dev server at http://localhost:5173
npx tsc --noEmit       # type check (run after every change)
npm test               # vitest run
npm run lint           # ESLint: layer boundaries and the sim's determinism rules
npm run check          # tsc + lint + tests + import-cycle check; run before you finish
npm run build          # tsc + vite build → dist/
npm run fetch-region -- kirke-hyllinge   # re-bake region data (network)
npm run deploy         # build and put live on the Hetzner VPS (docs/development.md#deploying)
```

## Layout
Details and a file-by-file guide are in [docs/architecture.md](docs/architecture.md).
- `src/sim/`: pure, deterministic game logic; content and balance numbers in `sim/data/`. The state is `GameState = { version, world, farms }` (`sim/state.ts`).
- `src/geo/`: regions, local metric projection, field-work routes, placement.
- `src/assets/`: the asset registry shared by map and UI (browse at `/?assets`).
- `src/host/`: the game host. `HostCore` (`core.ts`) owns the live game, the clock and the replay log and sends JSON updates (`protocol.ts`); `GameHost`/`HostClient` (`host.ts`) is the page's side, with `LocalHost` (in the page) and `WorkerHost` (a Web Worker, the default) as transports.
- `src/map/`: the MapLibre view; reads the game state, never writes it.
- `src/app/`: React UI, Zustand store, the animation loop and `hosting.ts` (which host to use).
- `src/save/`: IndexedDB saves and migrations.
- `public/data/regions/*.json`: baked real-world data, from `scripts/fetch-region.ts`.

## Rules that keep the project healthy
- `src/sim` has **no DOM, React, MapLibre or `Math.random`**. Weather and market draw from the world's stream (`rand(w)`/`randn(w)`, state in `world.rng`); anything that happens to one farm, a player's or a computer neighbour's, draws from that farm's own stream (`farmRand(farm)`, `farm.rng`). Same seed and same commands must give the same state.
- The state is split: `world` holds what every farm shares (clock, region, weather, market, field owners in `world.owners`, the race), and `farms[id]` what one farm owns (players `p1`, `p2`…, neighbours `r1`… with an `npc` controller). Farm code takes `(w: World, farm: Farm)`, or `(farm)` when it needs nothing from the world; world code takes `(w)`; only what spans farms (`tickHour`, `apply`, the land commands, the race) takes the whole `GameState`. A farm's code never touches another farm. See [docs/architecture.md](docs/architecture.md#the-game-state-world-and-farms).
- `GameState` must stay plain JSON, because saves are `JSON.stringify(state)`. Saves aren't migrated: what an older save lacks is filled in from a new game, so give a new field its default in `newGame`/`newFarm` (or make it optional; anything inside fields, herds, buildings and other id-keyed entities must be optional). Only a change that breaks older saves bumps `SAVE_VERSION` (at most once per release) and raises `OLDEST_SAVE_VERSION`; see [docs/development.md](docs/development.md#change-the-save-format).
- Change money only with `addMoney(w, farm, amount, category)`; it also keeps that farm's Finance ledger. Fields change hands only through the land commands in `sim/commands.ts`, which keep `world.owners` in step (`ownershipErrors` checks it). Ids a farm creates come from `nextId(farm, kind)` (`p1-j7`).
- The host owns the live game and the clock (`HostCore`, in a Web Worker by default, in the page with `?host=local`). The UI and the map only read the read-only copy the host sends (`store.game`, frozen in development) and send commands; they never tick, never hold the live state and never write to the copy. Saves take `host.snapshot()`.
- The UI changes the game only by sending a `Command` (plain JSON: ids and choices, never prices or routes): `await useStore.getState().send({ type: 'buyField', fieldId })`, sent to the host as the farm this browser plays (`me` in the store, `p1` by default); it resolves once the change has arrived. `apply(s, farmId, cmd, ctx)` in `sim/apply.ts` is the only way in besides the clock; it accepts any player's farm, validates everything and returns `null` or a player-facing refusal. A new player action is a new `Command` variant handled in `apply`. Components read the game through `useGame()`/`useGameSelector()`, which give `{ s, w, farm, me }`.
- `src/host/core.ts` and `protocol.ts` stay transport-free (no DOM, no region loading) so the host can move to Node; messages stay plain JSON.
- `src/map` reads the game state and never writes to it. Visual-only state (animal positions, cars, route cache) lives in `MapView` and its modules and isn't saved.
- Register every map image up front in `MapView.setup()`, never lazily. New pictures go in the asset registry, not inline in `map/` or `app/`.
- Sizes on the map use `mpp(z) = 78271.52·cos(lat)/2^z` (512 px tiles) with base-2 zoom interpolation.
- Field feature ids are numbers (`numericId('f12') === 12`) for feature-state.
- Anything that follows game time must still look sane at 48 game hours per second (Very fast).
- Wrap `localStorage` in try/catch.
- Field data must never include owner identifiers (CVR or journal numbers).
- `npm run lint` enforces the layer boundaries above; don't silence it, move the code instead.

### Preparing for multiplayer
Multiplayer is planned ([docs/multiplayer.md](docs/multiplayer.md)): several farms in one region, with one host running the sim and players sending commands. The state already has a world and farms, several player farms work in the sim, and the game already runs behind a host speaking a JSON protocol; networking (a `RemoteHost`) doesn't exist yet. New code should not make them harder:
- New player actions are new sim commands that validate everything themselves (money, ownership, placement) and take ids and choices, never derived data such as prices or routes; the sim recomputes those.
- Don't add hidden coupling to a single player: keep what belongs to the farm separate from what the whole region shares (clock, weather, market, field owners), and don't let one farm's actions draw from randomness that affects everyone else.
- Which farm this browser plays is UI state, never game state.

## Verifying changes
1. `npm run check` (or at least `npx tsc --noEmit` and `npm test`) must pass; CI runs it plus the build. Balance changes should keep or extend the guard tests in `sim/balance.test.ts`.
   - `sim/determinism.test.ts` compares a scripted game against committed hashes. Intended rule or balance changes may change them: regenerate with `UPDATE_GOLDEN=1 npx vitest run src/sim/determinism.test.ts` and say so in the commit. After a refactor, changed hashes are a red flag: find out why first.
2. For visual changes, check in the browser.
   - The dev server exposes `window.__of` (the store, with `.host`) and `window.__ofsim` (sim commands and helpers) for scripted setups. Example in `docs/development.md`. With `npm run dev` running, `node scripts/smoke.mjs <dir>` (and again with `<dir> "http://localhost:5173/?host=local"`) plays a whole session in Playwright's Chromium (commands, Very fast, save and load, replay and host-copy checks, a second player) and takes screenshots.
   - Set money after `startFarm`, which resets it, on the host: `await __of.getState().debug((s, m) => { s.farms.p1.money = m; }, 1e7)`.
   - Screenshot at a fixed game hour; the day/night cycle darkens evenings.
3. Report what you verified, and what you couldn't (for example, the Dataforsyningen imagery needs a real token).

## Conventions
- Match the surrounding style: small functions, JSDoc on exports, short comments that explain *why*.
- UI wording is calm and uses farming terms ("plough", "sow", "harvest"). Prices are in DKK, formatted with `formatMoney`.
- No new runtime dependencies without a clear need.
- What's new (`src/app/changelog.ts`, shown on the About page) gets one entry per release, written when deploying: brief bullets from what changed since the last release. Don't add lines with each change; write commit messages a player-facing summary can be made from.
- Deploying: see [docs/development.md](docs/development.md#deploying) for the steps (What's new, `npm run deploy`, commit `src/save/released.json`).

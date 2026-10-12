# CLAUDE.md

Open Farming: a calm, Sim Farm–style farming game on real Danish fields (Kirke Hyllinge, Jyllinge, Torø Huse, Morup Mølle or Østerlars; see `geo/regions.ts`), shown over aerial imagery. It's a static browser app: Vite, TypeScript, React, Zustand and MapLibre GL, with no backend.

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
```

## Layout
Details and a file-by-file guide are in [docs/architecture.md](docs/architecture.md).
- `src/sim/`: pure, deterministic game logic; content and balance numbers in `sim/data/`.
- `src/geo/`: regions, local metric projection, field-work routes, placement.
- `src/assets/`: the asset registry shared by map and UI (browse at `/?assets`).
- `src/map/`: the MapLibre view; reads the game state, never writes it.
- `src/app/`: React UI, Zustand store and the game loop.
- `src/save/`: IndexedDB saves and migrations.
- `public/data/regions/*.json`: baked real-world data, from `scripts/fetch-region.ts`.

## Rules that keep the project healthy
- `src/sim` has **no DOM, React, MapLibre or `Math.random`**. Weather and market draw from the world stream (`rand(s)`/`randn(s)`, state in `GameState.rng`); anything that happens to the player's farm draws from its own stream (`farmRand(s)`, `GameState.farmRng`); neighbours use their own `r.rng`. Same seed and same commands must give the same state.
- `GameState` must stay plain JSON, because saves are `JSON.stringify(state)`. If you change its shape, bump `SAVE_VERSION` and add a step to `migrate()` in `save/persistence.ts`.
- Change money only with `addMoney(s, amount, category)`; it also keeps the Finance ledger.
- The UI changes the game only by sending a `Command` (plain JSON: ids and choices, never prices or routes): `useStore.getState().send({ type: 'buyField', fieldId })`. `apply(s, farmId, cmd, ctx)` in `sim/apply.ts` is the only way in besides the clock; it validates everything and returns `null` or a player-facing refusal. A new player action is a new `Command` variant handled in `apply`.
- `src/map` reads the game state and never writes to it. Visual-only state (animal positions, cars, route cache) lives in `MapView` and its modules and isn't saved.
- Register every map image up front in `MapView.setup()`, never lazily. New pictures go in the asset registry, not inline in `map/` or `app/`.
- Sizes on the map use `mpp(z) = 78271.52·cos(lat)/2^z` (512 px tiles) with base-2 zoom interpolation.
- Field feature ids are numbers (`numericId('f12') === 12`) for feature-state.
- Anything that follows game time must still look sane at 48 game hours per second (Very fast).
- Wrap `localStorage` in try/catch.
- Field data must never include owner identifiers (CVR or journal numbers).
- `npm run lint` enforces the layer boundaries above; don't silence it, move the code instead.

### Preparing for multiplayer
Multiplayer is planned ([docs/multiplayer.md](docs/multiplayer.md)): several farms in one region, with one host running the sim and players sending commands. None of that exists yet, but new code should not make it harder:
- New player actions are new sim commands that validate everything themselves (money, ownership, placement) and take ids and choices, never derived data such as prices or routes; the sim recomputes those.
- Don't add hidden coupling to a single player: keep what belongs to the farm separate from what the whole region shares (clock, weather, market, field owners), and don't let one farm's actions draw from randomness that affects everyone else.
- Which farm this browser plays is UI state, never game state.

## Verifying changes
1. `npm run check` (or at least `npx tsc --noEmit` and `npm test`) must pass; CI runs it plus the build. Balance changes should keep or extend the guard tests in `sim/balance.test.ts`.
   - `sim/determinism.test.ts` compares a scripted game against committed hashes. Intended rule or balance changes may change them: regenerate with `UPDATE_GOLDEN=1 npx vitest run src/sim/determinism.test.ts` and say so in the commit. After a refactor, changed hashes are a red flag: find out why first.
2. For visual changes, check in the browser.
   - The dev server exposes `window.__of` (the store) and `window.__ofsim` (sim commands and `newGame`) for scripted setups. Example in `docs/development.md`.
   - Set `g.money` after `startFarm`, which resets it.
   - Screenshot at a fixed game hour; the day/night cycle darkens evenings.
3. Report what you verified, and what you couldn't (for example, the Dataforsyningen imagery needs a real token).

## Conventions
- Match the surrounding style: small functions, JSDoc on exports, short comments that explain *why*.
- UI wording is calm and uses farming terms ("plough", "sow", "harvest"). Prices are in DKK, formatted with `formatMoney`.
- No new runtime dependencies without a clear need.

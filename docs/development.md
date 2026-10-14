# Development guide

## Setup
```bash
npm install
npm run dev          # http://localhost:5173
npm test             # Vitest: sim (including the determinism golden test), calendar/sun and route tests
npm run lint         # ESLint: layer boundaries and the sim's determinism rules
npm run cycles       # import-cycle check over src (dpdm)
npm run check        # tsc --noEmit + lint + test + cycles: run before you finish
npm run build        # tsc --noEmit + vite build → dist/ (static, host anywhere; base is './')
npm run preview      # serve dist/ on :4173
```
Optional: copy `.env.example` to `.env.local` and set `VITE_DATAFORSYNINGEN_TOKEN` for the Danish orthophotos. Without it, the game falls back to Esri imagery.

**Toolchain:** Vite 8 (rolldown), TypeScript 7 (strict, bundler resolution), React 19, Zustand 5, MapLibre GL 6, turf 7, idb-keyval and Vitest 5; ESLint 10 and dpdm for checks. The project is ESM only (`"type": "module"`).

## Testing

### Unit tests (`*.test.ts`, colocated)
- `sim/*.test.ts`, one per area: `crops`, `jobs`, `animals`, `market`, `finance`, `rivals`, `progress`, `advice` (the field advice and labels the UI shows), `apply` (commands' shape checks and the context), `farms` (two players side by side: isolation, the shared world, one owner per field), `replay` (a game played through commands equals the replay of its log), `streams` (the farm's choices leave the weather and market alone), and `balance` for the guard bands (dairy profit, crop margins, pest damage, neighbours' growth and so on). Shared fixtures (`farm()`, `fresh()`, `grow()`, `race()`, `runUntil()`, `HOME`, `PASTURE`, `testContext()`) are in `sim/testkit.ts`.
- `sim/determinism.test.ts`: the [determinism golden test](#determinism-golden-test).
- `save/persistence.test.ts`: the save round-trip (the same seed gives the same state, and a current save comes back byte for byte), filling in what an older save lacks, which versions open, and that `SAVE_VERSION` has gone up at most once since the last release.
- `sim/calendar.test.ts`: the sun's height and sunset times against real Roskilde values.
- `geo/fieldLanes.test.ts`: route coverage and direction, and that routes on concave fields and fields with holes stay inside.
- `geo/context.test.ts`: commands checked against a real region (placement, trips, neighbours).
- `geo/dispatch.test.ts`, `geo/placement.test.ts`, `geo/hash.test.ts`: contractor yards and routes, building placement, and that the shared hashes match the ones they replaced.
- `map/animals.test.ts`, `map/scale.test.ts`: animals stay on their pasture at full speed, and zoom-size expressions.
- `app/charts.test.ts`: the chart scale, gridlines and axis labels.
- `host/core.test.ts`: the game host in Node: opening, commands, the clock (speed, pause, capped steps, waiting for a farm), snapshots that save and load, replays across two farms, debug changes, and the protocol: a client fed every update through JSON over two years of two players' farming ends deep-equal (as text) to the host, resyncs after a lost update, shares unchanged parts and is frozen, and carries the clock on without going back.

Write sim tests against `newGame` and `tickHours`, the way `farm()` in `sim/testkit.ts` does. They run a simulated year in milliseconds. The player's farm in a test game is `s.farms.p1` (`PLAYER`), the world `s.world`, and the neighbours `npcFarms(s)`; call farm functions as the game does, `startJob(s.world, s.farms.p1, …)`.

### Determinism golden test
`sim/determinism.test.ts` plays a scripted three-year game on both difficulties (fixed seed, synthetic fields, neighbours on, every action sent as a `Command` through `apply`; it buys and leases land, buys machines and five species of animals, works fields with its own machines and with contractors, sells, signs and delivers contracts, and borrows and repays). The script is in `sim/determinismScript.ts`. The test hashes the whole `JSON.stringify(state)` (FNV-1a) every 60 game days and compares the hashes with `sim/determinism.golden.json`. It also checks that two runs in one process agree and that a JSON round-trip mid-game (a save and load) ends in the same state.

A changed hash means the game now behaves differently for the same seed and commands:
- **Expected** after a deliberate change to rules, balance numbers or the state's shape. Regenerate the hashes, check the other tests still pass, and say so in the commit message:
  ```bash
  UPDATE_GOLDEN=1 npx vitest run src/sim/determinism.test.ts
  ```
- **A red flag** after a refactor that shouldn't change behaviour, such as reordering `rand()` calls, iterating over keys in a different order or changing how saves are filled in. Find the cause before regenerating.

The multiplayer plan relies on this: a seed plus an ordered list of commands must replay a game exactly ([multiplayer.md](multiplayer.md)).

### Hosts
The game runs behind a host (`src/host/`, see [architecture.md](architecture.md#the-host-and-the-copy-of-the-game)). The app uses a `WorkerHost` (the simulation in a Web Worker) unless:
- the URL has `?host=local`, which runs it in the page (`LocalHost`), handy for stepping through the sim in the debugger;
- the browser has no module workers, or the worker fails to start (it then logs a warning and falls back to `LocalHost`).

`?host=worker` asks for the worker explicitly. Either way the page only has a read-only copy of the game, frozen in development builds: writing to `__of.getState().game` throws. Change the game with commands or the debug hook below.

### In the browser
Dev builds expose hooks (see `app/store.ts`):
- `window.__of` is the Zustand store: `__of.getState().game` (the host's latest copy, `{ version, world, farms }`, read-only; while the clock runs it is taken from the host once a frame), `.me` (the farm this browser plays), `.host` (the `GameHost`: `.kind` is `'worker'` or `'local'`), `.debug(fn, arg)` (run code on the host's live game, below), `.map`, `.region`, and `__of.setState({ speed: 3 })` (the host follows).
- `window.__ofsim` holds `apply`, `newGame`, `addPlayerFarm`, `PLAYER`, the farm lookups (`npcFarms`, `ownerOf`, `ownershipErrors`), the farm book (`unlockAll`), the replay functions and `regionContext`, for working on copies of the game (`structuredClone(__of.getState().game)`). Play through commands, as the UI does, with the store's `send`, which sends as `me` and resolves once the host has answered:

```js
const st = () => __of.getState(), send = (cmd) => st().send(cmd);
await st().newGame('cozy');                                   // a new game on the host, as the start screen does
await send({ type: 'startFarm', fieldId: 'f6', rivals: 2 });          // an affordable field in Torø Huse
// Cheats run on the host, after startFarm (which resets money). The function must be
// self-contained (it may run in the worker): pass data as the second argument, and use `kit`
// (the sim's state and farm-book helpers) rather than imports. The replay record starts afresh after it.
await st().debug((s, money, kit) => { kit.unlockAll(s.farms.p1); s.farms.p1.money = money; }, 1e7);
await send({ type: 'buyField', fieldId: 'f31' }); await send({ type: 'buildFence', fieldId: 'f31' });
await send({ type: 'buyAnimals', species: 'cow', count: 20, location: { kind: 'field', id: 'f31' } });
__of.setState({ speed: 2 });
```
`send` resolves to whether the command was done and shows a refusal as a card in the tray above the Diary button. To try a command without changing the game, apply it to a copy: `sim.apply(structuredClone(st().game), 'p1', cmd, sim.regionContext(st().region))`.

To try a second player in the same world, open a copy of the game with a second farm on the host and play it from this browser (the map then draws `p1` in its colour):
```js
const g = structuredClone(__of.getState().game);
__ofsim.addPlayerFarm(g, 'p2');
await __of.getState().openGame(g); __of.setState({ me: 'p2' });
await send({ type: 'startFarm', fieldId: 'f7' });
```
- `window.__ofreplay` is for bug reports (each returns a promise): `.download()` saves this session's replay record (the state the session started from, every command applied since with its game hour, and the hour reached) as JSON; `.record()` returns it; `.check()` plays it again and says whether it ends in the host's state; `.mirror()` says whether the page's copy equals the host's (pause first, or it may be an update behind). A record replays headlessly with `replayAll(record, regionContext(regionFromData(json)))` from `sim/replay.ts` and `geo/context.ts`.

`MapView` internals can be inspected from there too: `map.herds.groups`, `map.traffic.cars`, `map.darkness`. To select a field or start placing from a script, use the store's actions (`__of.getState().selectField('f31', true)`, `.setPlacing(…)`) so the map follows.

### Browser smoke test
`scripts/smoke.mjs` drives a running dev server (start `npm run dev` first; the script starts nothing itself) with Playwright's Chromium, headless with SwiftShader WebGL. Run it with both hosts:
```bash
node scripts/smoke.mjs /tmp/smoke                                   # the worker host; screenshots go to /tmp/smoke/mp-*.png
node scripts/smoke.mjs /tmp/smoke-local "http://localhost:5173/?host=local"
```
It starts a farm from the start screen, sends a range of commands through the store's `send` (buy, lease and fence fields, water them with troughs, a neighbour's field, a farmhouse on a valid and an invalid spot, machines, own and contractor jobs, sheep refused on a dry field, then bought, moved and sold, an empty sale, a loan and a repayment) and checks which are done and which are refused with a card. It watches the clock the map is drawn at for three seconds at Normal (it must move on and never go back), then runs at Very fast for ten seconds (closing celebration cards as a player would), printing the main thread's frame times and busy time; it checks the page's copy equals the host's (`__ofreplay.mirror()`), that debug code runs on the host and that the session replays (`__ofreplay.check()`). It saves through the Saves panel, goes back to the title, loads the save from the start screen, checks it equals what was saved, plays on (printing the host's update rate and sizes) and checks the replay again. Last, it opens the world with a second player (`p2`), plays it from this browser beside `p1` and checks that p1's farm is left alone. The day/night cycle is off, so screenshots look the same at any hour. Console errors fail it, except imagery and network failures (no token or network in a sandbox). It exits non-zero if any check fails.

The frame times in a headless sandbox are dominated by SwiftShader's software WebGL (about five frames a second), so compare runs on the same machine rather than reading them as real frame rates.

Playwright isn't a project dependency: the script finds a global install through `npm root -g` (or `PLAYWRIGHT_MODULE`), and Chromium under `PLAYWRIGHT_BROWSERS_PATH` (or `CHROME`). Take screenshots at a fixed game hour, because the day/night cycle darkens evening shots.

### Performance probe
`scripts/perf.mjs` measures a running dev server the same way each time, so changes can be compared on one machine:
```bash
EDGE=1 PLAYWRIGHT_MODULE=<path to playwright-core> node scripts/perf.mjs /tmp/perf/run.json
```
It times the start (page to store, new game to the map's set-up), then opens a mature game (aged ten years on the host with the debug kit's `tickHours`, kept in `perf-game.json` beside the output for later runs) in Torø Huse (the region with the most buildings) with contractor work on every field. It then runs scenarios: Normal, Fast and Very fast at several zooms, mouse hover, placing a farmhouse, each panel open at Fast, and the field pane. For each it records frame times, long tasks, the main thread's script and task time per second, the host's updates (rate, bytes, time applying them) and how often each map source is re-sent. `PERF_ONLY=<pattern>` runs some scenarios, `PERF_SECONDS` sets their length and `PERF_PROFILE=1` adds the functions with the most self time. Headless frame pacing follows the machine (120–144 fps here), so compare main-thread time per second rather than frame rates.

### Lint, cycles and CI
- `npm run lint` runs ESLint with a small rule set in `eslint.config.js` about the project's rules, not style:
  - `src/sim`: no `Math.random`, `Date.now`, `new Date()`, `performance`, `window`, `document`, `localStorage` or other browser globals, and no imports from React, MapLibre, idb-keyval, zustand, `app/`, `map/`, `assets/` or `save/` (tests may import `save/` for round-trips).
  - Random streams: the farm modules (`animals`, `contracts`, `events`, `goals`, `jobs`, `protection`, `rivals`) may not import `rand`/`randn` (they use `farmRand(farm)`), and `weather` and `economy` may not import `farmRand`.
  - `src/geo`: no imports from React, MapLibre, `app/` or `map/`.
  - `src/app`: no imports of `sim/commands` or `sim/jobs`, nor of the functions in `sim/progress`, `sim/rivals` and `sim/state` that change the state (`learnNode`, `addRivals`, `dailyNeighbour`, `addPlayerFarm`, `log`, …). The UI sends commands; read-only rules live in `sim/rules.ts` and `sim/work.ts`.
  - `src/app`: also no `sim/tick` (the host owns the clock), no `newGame` (open games on the host with the store's `newGame`), and none of `host/core` or `host/worker` (talk to a `GameHost`; `app/hosting.ts` makes one).
  - `src/map`: no imports of `sim/commands`, `sim/jobs`, `sim/tick`, `sim/apply`, `sim/replay` or anything in `host/` (the read-only `sim/work` helpers are fine).
  - `src/host`: no imports from React, MapLibre, idb-keyval, zustand, `app/`, `map/`, `assets/` or `save/`. `host/core.ts` and `host/protocol.ts` also use no browser globals (`window`, `self`, `fetch`, `performance`, …), import nothing from `geo/` and know no transport, so the core runs in a page, a worker or Node.
  - `src/assets`: no imports from `app/` or `map/`.
- ESLint parses TypeScript with Babel (`@babel/eslint-parser`), and import cycles are found with dpdm (`npm run cycles`). typescript-eslint and madge need TypeScript's JS API, which TypeScript 7 doesn't ship; switch to them once they support it if type-aware rules are wanted.
- **CI** (`.github/workflows/ci.yml`) runs on every push and pull request, on Node 22: `npm ci`, `tsc --noEmit`, lint, tests, the cycle check and the build.

### Before you finish a change
1. `npm run check` passes (type check, lint, tests and cycles).
2. For anything visual, load it in the browser, check the console is clean, and look at a screenshot.
3. `npm run build` for larger changes.

## Deploying
The game is served by Caddy from a small Hetzner Cloud VPS (EU, about €5 a month with 20 TB of traffic), which can later run the multiplayer host too.

**Setting up a server (once).** In the Hetzner console, create a server: Ubuntu 24.04 or newer (the live one runs 26.04), a small shared plan (CX23 or similar) in Falkenstein, Nuremberg or Helsinki, your SSH public key, and the contents of `deploy/cloud-init.yaml` pasted under *Cloud config*. After a few minutes `https://<ip-with-dashes>.sslip.io/` shows a placeholder. The server allows only SSH (keys only) and the web ports, applies security updates by itself, and has a `deploy` user that owns `/srv/homefield` and may only reload Caddy. Admin work is done as root over SSH.

**Deploying.** Put `DEPLOY_HOST=<the server's IP>` in `.env`, then `npm run deploy`. It builds with your `.env` (the Dataforsyningen token and Aptabase key go into the bundle), streams `dist/` to `/srv/homefield/releases/<time>`, uploads `deploy/Caddyfile`, switches the `current` link in one step and reloads Caddy. The last five releases are kept, and `npm run deploy -- --rollback` switches back one. `--no-build` uploads the `dist/` that is already there.

**A domain.** Point the domain's A record at the server, set `DEPLOY_SITE=<the domain>` (the game's is `barleybay.net`) in `.env` and deploy again; Caddy gets the certificate itself. To send other addresses to it, point them at the server too and list them in `DEPLOY_REDIRECT` (`DEPLOY_REDIRECT=www.barleybay.net`); each gets its own certificate and a permanent redirect to the same path on the site. Restrict the Dataforsyningen token to the address players use.

**Releasing, step by step.**
1. **What's new.** Add an entry at the top of `CHANGELOG` in `src/app/changelog.ts`, dated today, with a few brief bullets (one line each, in the game's calm farming words) on what a player will notice since the last release. `git log <commit>..HEAD`, with the commit from `src/save/released.json`, lists what changed. Fold small things together and leave out what players can't see. The About page shows it, and the newest date is the version analytics report.
2. `npm run check`, commit, then `npm run deploy`. It refuses if `src/` changed since the last release but the changelog didn't (pass `--no-news` for a release with nothing a player would notice), and warns if the newest entry isn't dated today or the working tree has uncommitted changes.
3. **Commit `src/save/released.json`**, which the deploy rewrote with the save version and the commit that went live (see [Change the save format](#change-the-save-format)).

**Caching.** `deploy/Caddyfile` marks Vite's hashed `/assets/*` as cacheable for a year and everything else (the page, the region data) as `no-cache`, so browsers check back and get a 304 when nothing changed.

## Recipes

### Add a crop
1. `sim/data/crops.ts`: add to `CropId` and to `CROPS` (sow window, grow days, yield, seed cost, harvest machine, family, colours, optional `bloom`, `soilWeight`, `limeSense`, `pressure`, `pollinated`, `pestName`, `diseaseName`, `premiumName`, and a `realName` pattern if real declared crops should map to it). If it's a new product, add it to `Commodity` and `COMMODITIES` in `data/market.ts` (with `contracts: true` if buyers should offer contracts for it) and possibly `GRAIN_FEED`. Old saves get new commodities automatically (they are filled in from a new game when a save opens).
2. `assets/crops.ts`: give it a `LOOK` (reuse one, or draw a new look). Texture ids come from `allPatternIds()`.
3. Check `data/progression.ts` for where it unlocks, and `rivals.ts` `STYLE` if neighbours should grow it.

### Add a building
1. `sim/data/buildings.ts`: add to `BuildingType` and `BUILDINGS` (size in metres, price, storage, housing, machine slots, description).
2. `assets/buildings.ts`: add a roof to `ROOFS`. It is registered as `bld-<type>` and sized from `size` automatically, and the Build panel and map popups show it.
3. If it houses animals, set `SPECIES[sp].housedIn`.
4. The Build panel lists every entry in `BUILDINGS` automatically.

### Add a machine
1. `sim/data/machines.ts`: add to `MachineType` and `MACHINES` (`tractor: true` for a tractor). If a job should use it, update `implementFor`.
2. `assets/vehicles.ts`: draw it and add it to `IMPLEMENTS` (or map it in `machineAsset`). Rigs for both owners and tractor sizes are generated from it.

### Add an animal species
1. `sim/data/animals.ts`: add to `Species` and `SPECIES` (prices, animal units, feed, housing, and what it gives: `produce`, `wool`, `births` or `weaners`). New ledger categories go in `data/ledger.ts`.
2. `sim/animals.ts` only needs a change for something new in kind (bees have their own yearly round).
3. `assets/animals.ts`: draw it, and register it under the species id with its length in metres in `assets/index.ts`.
4. `app/panels/AnimalsPanel.tsx`: add a `BLURB` entry.
5. If it should herd, add it to `HERDS` in `map/animals.ts`.

### Replace a picture with artwork
Save `src/assets/files/<id>.png` (ids and sizes are listed at `/?assets`). See `src/assets/files/README.md`.

### Add an imagery source
Append to `PROVIDERS` in `map/imagery/providers.ts`. It appears in Settings automatically.

### Add a region
See [data.md](data.md#adding-a-new-region).

### Add a difficulty knob
Add the field to `Tuning` and both entries of `DIFFICULTY` in `sim/data/difficulty.ts`, then read it with `tuning(s)`. Keep "Relaxed" forgiving.

### Change the save format
Saves aren't migrated step by step. When a save opens, `restore()` in `save/persistence.ts` fills in every key it lacks from a new game (`fillMissing`, into the world, each farm and the objects inside them), so:
- **Adding something** needs no save code: give it its default in `newGame`/`newFarm` in `sim/state.ts`. Things inside id-keyed maps and lists (a field, a herd, a building, a machine, a job) have no template there, so a new property on them must be optional (`?:`) and read with `??`. The same goes for a default that depends on the save (say, on the farm's buildings).
- **Breaking older saves** (re-baking a region, which renumbers its fields; renaming a field or changing what it means) needs a version bump: raise `SAVE_VERSION` and set `OLDEST_SAVE_VERSION` to it in `sim/state.ts`, and older saves are refused with a calm message. Bump at most once per release: `src/save/released.json` holds the version that is live, `npm run deploy` updates it (commit it), and a test fails if `SAVE_VERSION` is more than one past it. A second breaking change before the next deploy needs no further bump.

## Gotchas (learned the hard way)
- **MapLibre's worker:** MapLibre finds its worker relative to its own module URL, which breaks under bundling. It is imported with `?url` and set through `maplibregl.setWorkerUrl(workerUrl)` at the top of `MapView.ts`. Without that, no vector layers render ("Worker failed to load").
- **MapLibre import:** there's no default export. Use `import * as maplibregl from 'maplibre-gl'`.
- **512 px tiles:** the metres-per-pixel constant is 78271.52, not 156543. Getting this wrong halves every size.
- **Register images in `setup()`:** never lazily (see [map-rendering.md](map-rendering.md)).
- **Feature ids:** field feature ids must be numbers for feature-state. Use `numericId()`.
- **Purely visual state:** animal positions, cars and route caches are not saved. Keep anything that matters to the game in `GameState`.
- **Randomness:** `Math.random()` is fine in `src/map`, but never in `src/sim`.
- **Money:** use `addMoney(w, farm, amount, category)`, never `farm.money +=`, or the Finance ledger drifts. Its category must be a `LedgerCategory` from `data/ledger.ts`.
- **World or farm:** anything that happens to one farm reads and writes that farm and draws from its stream (`farmRand(farm)`); only the weather and market draw from the world's (`rand(w)`). Fields change hands only through the land commands, which keep `world.owners` in step.
- **Log cap:** `log()` keeps 120 entries, so diff by the last entry (by its content, as `loop.ts` does), not by array length.
- **Speeds:** game hours per second are `SPEEDS = [0, 1/15, 0.75, 8, 48]` (`host/protocol.ts`); Calm is tuned so a tractor works a medium field in about a minute, and Very fast is offered only in development builds. Any visual that follows game time must stay sensible at 48 h/s (the day/night cycle switches off there, and cars use √ scaling).
- **The game is a copy:** `store.game` is the host's latest copy, replaced by every update and frozen in development. Don't keep references to parts of it across frames expecting them to change (read the store again), don't compare diary entries by reference (`loop.ts` compares their content), and never write to it: send a command, or use `host.debug` in development.
- **Commands are async:** `send` resolves once the host has answered (in the worker, a message round trip later). Await it before reading the change from `store.game`.
- **Browser storage:** wrap `localStorage` in try/catch. It can throw in private mode.
- **Geometry in metres:** use `geo/local.ts` (`metresPerDeg`, `frameAt`, `toLocal`, `toLonLat`) for field-sized maths rather than raw degrees, and `geo/polygon.ts` for point-in-polygon and ring areas.
- **Commands, not calls:** a new player action is a new `Command` variant in `sim/apply.ts` (with its shape check in `wellFormed`), sent with `send`. Anything that needs the region's geometry goes through `ApplyContext` (`geo/context.ts`), never as data in the command: commands carry ids and choices, and `apply` works out prices, routes and placement itself.

## Writing UI
- Read the game with `useGame()` in panels, or `useGameSelector(fn, isEqual?)` for a small value in something always on screen (the top bar's money, date and weather), so it only re-renders when that value changes. Both give `{ s, w, farm, me }`: the whole state, the world, this browser's farm and its id. Show another farm by its name (`farmLabel(farm, me)` gives your own as "Engly (you)", or "Your farm" before it is named).
- Game rules and wording the UI shows go in the sim (`sim/advice.ts`, `sim/labels.ts`) with a test, not in components.
- Reuse the parts in `app/ui.tsx`: `PriceButton`/`Choice` with a price for anything that costs money, `ConfirmButton` for anything that can't be undone, `ShopTile` for shop tiles, `LevelBar` for health and condition bars, and `app/charts.tsx` for charts.
- Change the selection or placement mode through `selectField` and `setPlacing`, so the map follows. Save through `trySave` (`app/saving.ts`), which tells the player when the browser refuses.

## Code style
- Match the surrounding code: small pure functions, JSDoc on exported functions and anything non-obvious, and British/Danish farming terms in the UI ("plough", "harvest").
- UI text is calm and helpful. Errors are returned as strings from commands and shown as cards in the tray.
- No new runtime dependencies without a good reason. The whole game is a static site.

## Ideas and known gaps
- Cars don't queue or avoid each other.
- Ambient sound was planned but isn't implemented.
- The Dataforsyningen imagery path hasn't been tested with a real token.
- Routes on one irregular edge field (f144) still leave the field for a few short stretches.

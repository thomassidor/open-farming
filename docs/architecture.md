# Architecture

Homefield Farms is a static single-page app with no backend. Everything runs in the browser: a deterministic farm simulation, a MapLibre map over aerial imagery, and a React UI. Real-world data (fields, roads, buildings) is baked once into a static JSON file per region. The code is heading towards several competing farms in one region ([multiplayer.md](multiplayer.md)); choices behind that are in [decisions.md](decisions.md).

```
             ┌──────────────────────────────── browser ─────────────────────────────────┐
             │                                                                           │
 public/     │  geo/region.ts ──► Region ──► map/MapView.ts (MapLibre layers, traffic,   │
 data/       │        │                       night, animals, machines)                 │
 regions/ ───┤        │                              ▲ syncFarm / frame(game, frac)     │
 *.json      │        │                              │                                  │
             │        │      app/loop.ts (requestAnimationFrame: draw, light, cards)    │
             │        │                              ▲ pullGame()                       │
             │        │      app/store.ts (Zustand: game copy, me, speed, ui state)     │
             │        │        ▲ updates (full / patch)    │ send(cmd), setSpeed,       │
             │        │        │                           ▼ snapshot()                 │
             │        │      host/host.ts  GameHost (HostClient: read-only copy, clock) │
             │        │        ▲          │   LocalHost (in page)  or  WorkerHost        │
             │        │        │          ▼   ─────── postMessage (JSON) ───────         │
             │        └──────► host/worker.ts ─► host/core.ts HostCore                  │
             │   (worker fetches             live GameState, ApplyContext (geo/context),│
             │    the same JSON)             clock: tickHour() × n ──► sim/ (pure TS)    │
             │                                                                           │
             │  app/*.tsx (React HUD, panels) ── save/persistence.ts ──► IndexedDB       │
             └───────────────────────────────────────────────────────────────────────────┘
```

## Layers and their rules

| Folder | Responsibility | Rules |
|---|---|---|
| `src/sim/` | The game: state, time, crops, jobs, animals, weather, market, commands | **Pure TypeScript.** No DOM, React, MapLibre or `Math.random`. Deterministic given the seed. All randomness through `rng.ts`: the world's stream (`World.rng`: weather, market) and each farm's own (`Farm.rng`). |
| `src/geo/` | Geometry: region loading, local metric projection, field driving routes, building placement, building density | No UI. May use turf. |
| `src/assets/` | The asset registry: every sprite, roof, texture and marker, drawn in code or replaced by an image file | Used by both `map/` and `app/`, so the map and the UI show the same pictures. |
| `src/host/` | The game host: `HostCore` (the live game, the clock, commands, replay log, updates), the JSON protocol, the client half (`GameHost`/`HostClient`) and its transports (`LocalHost`, `WorkerHost` and the worker) | No UI, map, assets or storage. `core.ts` and `protocol.ts` also use no browser APIs and don't load regions, so they run in a page, a worker or Node. |
| `src/map/` | Everything drawn on the map: imagery providers, MapLibre layers, ambient traffic, night lights, animal and machine animation | Reads the `GameState` copy it is given; never mutates it, and never talks to the host. Draws this browser's farm (`me`) in full and every other farm in its colour. Purely visual state (animal positions, cars) lives here and is **not saved**. |
| `src/app/` | React UI, Zustand store, the animation loop, choosing the host | UI changes the game only by sending a `Command` with `store.send()`; it never imports `sim/commands`, `sim/jobs`, `sim/tick` or the host core. |
| `src/save/` | IndexedDB saves, autosave, JSON export and import, migrations | |
| `scripts/` | Node tooling (region baking, the browser smoke test and performance probe) | Not shipped to the browser. |

The rules on imports and on the sim's purity are enforced by ESLint (`eslint.config.js`, `npm run lint`), and import cycles are checked by `npm run cycles`.

## The game state: world and farms
`GameState` is `{ version, world, farms }` (`sim/state.ts`), all plain JSON:

- **`world: World`**, what every farm shares: `hour`, `regionId`, `difficulty`, `seed`, the world's random stream `rng` (weather and market only), `weather`, the market's `priceDrift`, `livestockDrift` and `priceHistory`, `owners` (which farm has each field) and the `race`. Only the clock changes it, apart from `owners`, which the land commands keep in step.
- **`farms: Record<FarmId, Farm>`**, one per player (`p1`, `p2`, …) or computer neighbour (`r1`, …). A `Farm` holds everything it owns, owes and remembers: `id`, `name`, `colour` (its place in the map's farm palette), `controller` (`{ kind: 'human' }` or `{ kind: 'npc', temper, prospects, work }`), its own random stream `rng`, `nextId`, `money`, `loan`, `startLoanLeft`, `homeFieldId`, `fields`, `jobs`, `machines`, `herds`, `buildings`, `storage`, `manure`, `quality`, `contracts`, `organic`, `goals`, `offers`, `ledger`, `finance`, `stats` (the Farm stats record), `log`, `flags`, `reminders` and `progress` (the farm book and the tonnes harvested).

A neighbour is a `Farm` like a player's, with empty machines, herds and buildings and no farm book; its controller holds what only the computer needs (its temper, the fields it may take on, the field work it has ordered). Which farm this browser plays is UI state (`me` in the store), never game state.

**Function convention.** Code about one farm takes the world and that farm, `(w: World, farm: Farm, …)`, or just `(farm, …)` when it needs nothing from the world (`storageCapacity(farm)`, `herdsAt(farm, …)`, `lockedReason(farm, …)`); code about the world alone takes `(w, …)` (`price(w, c)`, `rollWeather(w, month)`, `tuning(w)`). So a farm's rules can't reach another farm by construction. Only code that spans farms takes the whole `GameState`: `tickHour`, `apply`, the land commands (`settleFarm`, `buyField`, `leaseField`, `releaseField`, which keep `world.owners` in step and may name another farm), the race (`standings`, `checkRace`), `news` (a line in every player's diary) and `ownershipErrors`. Money changes only through `addMoney(w, farm, amount, category)`, which books it in that farm's ledger, and a farm's diary through `log(w, farm, …)`.

**Ids.** Field ids are the region's (`f12`). Everything a farm creates gets `nextId(farm, kind)`, `${farmId}-${kind}${n}` (`p1-j7`), so ids never clash between farms.

**The clock.** `tickHour(s)` moves the world first (at midnight the weather, the market and, weekly, the price samples), then runs every farm in sorted id order: players' farms get the full farm sim (crops, pests, animals, contracts, events, the weekly finance sample, bills, the new year and the monthly stats sample on the 1st, goals, then hourly field work and milestones), neighbours their controller (`rivals.ts`). The race is checked once every farm has had its day. Each farm draws only on its own stream, so the order of farms changes nothing but the order of diary entries.

### Why the split matters
- The sim can be unit-tested headlessly and run thousands of hours in milliseconds (`tickHours`).
- Saves are just `JSON.stringify(GameState)`: anything in `GameState` must stay plain JSON (no Maps, classes or functions).
- Visual-only behaviour (cow herding, cars, lights) can change freely without breaking saves or tests.

## Data flow

### Startup (`App.tsx`)
1. `loadRegion('kirke-hyllinge')` fetches `public/data/regions/kirke-hyllinge.json`, builds `region.info` (`FieldInfo` per field, including perimeter) and `region.feature` (GeoJSON per field id).
2. `new MapView(container, region, activeProvider(), callbacks)` creates the map, registers every sprite and texture, and adds all sources and layers (`setup()`).
3. Meanwhile `createHost(region)` (`app/hosting.ts`) starts the game host: a `WorkerHost`, whose worker fetches the same region JSON and builds its own `ApplyContext`, or a `LocalHost` (`?host=local`, or when a worker can't start).
4. When both are ready, the store gets `{ region, map, host }` (`attachHost`), a save waiting for this region is opened on the host, and `startLoop()` begins.
5. `StartScreen` (shown whenever this browser's farm has no home field, including while a region's map loads, so its choices survive switching places) either loads a save with `store.openGame(g)` or sets up a new farm: place, difficulty, neighbours and race target, then `store.newGame(difficulty)` starts a game on the host and the player picks a home field, which sends the `startFarm` command with the chosen neighbours and race target. Going back from the field choice closes that unstarted game. The map stays in daylight until the home field is chosen.

### The host and the copy of the game
The live `GameState` exists only inside the host's `HostCore` (`host/core.ts`). It runs the clock: a timer (in the worker, or in the page for a `LocalHost`) calls `advance(dt)` about 60 times a second, which adds `dt × SPEEDS[speed]` game hours (once a player has a home field; capped at 0.25 s and 200 hours a step) and runs `tickHour` for each whole hour. After every step that ran an hour, and after every command, it sends the clients a patch of what changed with the clock (`hour` plus the fraction run, and the rate); opening, closing or a resync sends the whole game. The protocol is in [multiplayer.md](multiplayer.md#the-host-protocol).

The page's `GameHost` (`HostClient`) applies those updates to its own copy, sharing unchanged parts with the copy before (so an unchanged farm keeps its identity) and freezing the new parts in development builds, so a UI that writes to the game fails loudly. A whole new game reaches the store at once (`game`, and `rev` is bumped); patches are taken into the store once a frame by the loop (`pullGame()`).

### Each animation frame (`app/loop.ts`)
1. `pullGame()`: the host's latest copy becomes the store's `game`.
2. `host.clockAt(now)` gives `frac`, how far into the current hour the clock is, carried on from the last update at the host's rate. It never passes the next hour (the host will send it) and never goes back within an hour, so machines move smoothly at Normal (an update every half second) and keep up at Very fast (one every game hour, about 48 a second).
3. If a new copy arrived, `visualKey(g, me)` (fields owned, crop textures, fences, buildings, on any farm) decides whether `map.syncFarm(g, me)` rebuilds the farm GeoJSON, and the UI is marked for a re-render. `store.bump()` makes React re-render (components read the game through `useGame()` or `useGameSelector()`, which give `{ s, w, farm, me }`: the state, the world and this browser's farm). While the clock runs this is throttled to about nine re-renders a second (`UI_BUMP_MS`); it flushes at once when the game pauses or the diary has news.
4. Work out the darkness from the sun (`sim/calendar.darkness`) at `hour + frac` and call `map.setDarkness()`, easing across jumps (a new game, a speed change).
5. `map.frame(g, me, frac, animDt, dt)` moves this farm's machines along their routes, updates worked strips, steps its animals and the traffic.
6. New entries in this farm's diary (compared by content, as each update brings a new copy) are sorted by kind: reminders become cards that stay, warnings cards that fade (both in the tray above the Diary button, `app/Notifications.tsx`), levels and nodes the celebration card; everything else waits in the Diary, whose button counts what hasn't been read. Autosave every 20 s and when the tab is hidden, from `host.snapshot()`; while the tab is hidden the store asks the host to pause.

### Player actions
Every player action is a `Command` (`sim/apply.ts`): plain JSON with ids and choices, such as `{ type: 'startJob', fieldId: 'f12', kind: 'plow', contractor: true }`, never derived data like prices, quotes or route plans. The UI calls `useStore.getState().send(cmd)`, which sends it to the host as this browser's farm (`host.send(me, cmd)`) and resolves to whether it was done. The host runs `apply(game, farmId, cmd, ctx)` and logs it for replays. `apply` accepts any player's farm (`p1`, `p2`, …), never a computer neighbour's. `apply` checks the command's shape, then the existing command function in `sim/commands.ts` or `sim/jobs.ts` checks the rules and changes the state, or returns a player-facing refusal, shown as a card in the tray. A command that was done reaches the page as a patch before its answer, so when `send` resolves the store already shows the change and the UI re-renders at once; a refused command changes nothing.

**ApplyContext.** Some rules need the region's geometry, which the sim doesn't have: a field's facts (`FieldInfo`) for `startFarm`, `buyField` and `leaseField`; the road trip for `startJob` (`geo/dispatch`); whether a building fits for `placeBuilding` and `moveBuilding` (`geo/placement.validatePlacement`); and where neighbours settle for `startFarm` (`geo/rivals`). `apply` takes them from an `ApplyContext`, an interface defined in `sim/apply.ts` and implemented in `geo/context.ts` (`regionContext(region)`), which the host's transport builds from the region and hands to `HostCore`. So the sim still never imports `geo/`, and the same check runs wherever a command comes from. Sim tests use `testContext(fields)` from `sim/testkit.ts`, whose made-up fields have no shapes.

**Replays.** The host appends each command that was done, as `{ hour, farmId, cmd }`, to a log for the current session, kept outside `GameState` (in `HostCore`) so saves don't grow; it starts afresh when a game is opened, and after a development `debug` change. `sim/replay.ts` plays a start state plus that log again (`replay`, `replayAll`); dev builds can download the record for a bug report (see [development.md](development.md#in-the-browser)).

**Saving.** Manual saves, export and autosave ask the host for a snapshot (`host.snapshot()`, a copy of the live game) and store `JSON.stringify` of it as before; loading restores the save in the page (filling in what it lacks) (`save/persistence.ts`) and opens it on the host.

UI state that the map also shows goes through store actions, which keep the two in step: `selectField(id, fly?)`, `setPlacing(p)`, and `newGame(difficulty)` / `openGame(g)` / `closeGame()`, which share one reset of the per-game UI state (selection, panel, placement, popup, hover, celebration).

## Time model
- 1 tick = 1 game hour. `World.hour` counts hours since **1 March, year 1, 00:00**. Every game year has 365 days laid out like 2027 (no 29 February), so sow windows fall on the same dates each year.
- Daily logic runs at midnight: weather, market, crops, animals. Monthly logic runs on day 1: lease and interest bills.
- Field work progresses hourly, but only from 6:00 to 20:00 and when the weather allows.
- Speeds (`SPEEDS` in `host/protocol.ts`, re-exported by the store) are 0, 1/15, 0.75, 8 and 48 game hours per real second (Pause, Calm, Normal, Fast, Very fast). Very fast is offered only in development builds (`SPEED_COUNT` in the store). The host's clock runs at them; the page only asks.
- Visual animation uses `animDt = dt × max(1, hoursPerSec / 2)`, so animals and cars move at their natural pace at Calm and Normal and speed up with the game above 2 h/s. Cars use `√(animDt·dt)`, so they don't become streaks at high speed.

## State ownership

| State | Lives in | Saved |
|---|---|---|
| The world (clock, weather, market, field owners, race) and every farm (fields, jobs, machines, herds, buildings, money, books, diary, flags), neighbours included | `GameState` (`sim/state.ts`), live in the host's `HostCore`; the page has a read-only copy | ✔ IndexedDB and export, from `host.snapshot()` |
| The clock's fraction of an hour, the speed it runs at, this session's command log | `HostCore` | ✘ |
| Which farm this browser plays (`me`), selected field, hover, open panel, placement mode, the speed asked for, notification cards, how far the diary has been read | Zustand store | ✘ |
| Day/night toggle, imagery provider choice, imagery token | `localStorage` (per browser) | ✘, per browser |
| Animal positions, herd anchors, cars, machine trips | `MapView` and its `Herds`, `Traffic` and `Machines` | ✘ (regenerated) |
| Field and road routes | `Dispatch` (`geo/dispatch.ts`), one per region | ✘ (regenerated) |

## Key modules at a glance

| File | What to know |
|---|---|
| `sim/data/` | **All content and balance numbers**, one file per topic (`difficulty`, `crops`, `soil`, `market`, `machines`, `animals`, `buildings`, `ledger`, `progression`), re-exported from `data/index.ts`. Start here to tune the game. |
| `sim/state.ts` | Types for the whole save (`GameState`, `World`, `Farm`), `newGame(regionId, seed, difficulty)`, `addPlayerFarm()`, `nextId()`, `log()` (keeps the last 120 entries), `news()`, farm lookups (`farmIds`, `humanFarms`, `npcFarms`, `ownerOf`) and `ownershipErrors()`. |
| `sim/apply.ts`, `sim/replay.ts` | The `Command` union, `apply(s, farmId, cmd, ctx)` and the `ApplyContext` interface; replaying a start state plus a command log. `geo/context.ts` builds the context from a region. |
| `sim/commands.ts` | Every player action except field work: buy or lease land (shared with the neighbours, and the only code that writes `world.owners`), fence, buildings, machines, animals, market, loans. Their read-only rules (`fieldPrice`, `machinePrice`, `machineSlots`, `relocateCost`, `locationError`) are in `sim/rules.ts`. |
| `sim/jobs.ts`, `sim/work.ts` | Field work. `jobs.ts` changes the game: `startJob`, hourly progress, wear, completion. `work.ts` is read-only: `jobBlocker`, `quoteJob` (own machines or contractor), `contractorWait`, `jobStint`/`jobPhase` (where a crew is). |
| `sim/crops.ts`, `sim/fields.ts` | Growth, yield, rotation and `harvestField` (shared with the neighbours); `makeField` for a newly acquired field. |
| `sim/economy.ts`, `sim/finance.ts` | Money (`addMoney`), market, storage, land, loans, contractor prices, machine values; the statement, net worth and `yearResult`. |
| `sim/stats.ts` | The Farm stats record (`farm.stats`): harvests by crop and field, animal produce, monthly samples, and the queries the Stats panel reads (`yearRows`, `fieldRanking`, `district`). |
| `sim/tick.ts` | `tickHour`/`tickHours`: the hourly tick that runs field work and the daily and monthly rules. |
| `sim/progress.ts` | The farm book's rules; its content is in `data/progression.ts`. |
| `sim/planning.ts` | The crop plan: dates (`absDay`), estimates (`ripeDay`), `planBlocker`, the plan commands, `fieldTimeline` for the Plan pane and the morning `planNotices`. |
| `sim/rivals.ts` | The computer neighbours' controller (farms with `controller.kind === 'npc'`) and the net-worth race over every farm; `geo/rivals.ts` places them. |
| `sim/query.ts`, `sim/labels.ts` | Small read-only helpers (`farmHa`, `animalCount`, `hiveCount`, `fieldLabel`) and display-only words and icons (`stageLabel`, `offerText`, `WEATHER_ICON`, `JOB_LABEL`, `inBloom`, `jobWhat`, `fieldName`, `herdLabel`, `limeLabel`, `fertilityLabel`). |
| `sim/advice.ts` | What the UI tells the player about a field, as pure functions: `progressOf` (the season strip and status line), `waitingReason`, `fieldReadiness`, `grazersText`, the spray and spread choices and `rotationNote`. Rules the UI shows belong here, not in components. |
| `host/core.ts`, `host/protocol.ts` | `HostCore`: the live game, the clock, commands, the replay log and debug changes, sending full snapshots and patches. The protocol's messages, `SPEEDS`, the `Differ` (host side) and `applyPatch` (client side). |
| `host/host.ts`, `host/local.ts`, `host/workerHost.ts`, `host/worker.ts` | `GameHost` and `HostClient` (the page's read-only copy, requests, resync, `clockAt`); `LocalHost` runs the core in the page, `WorkerHost` in a Web Worker (`worker.ts` loads the region and runs the core on a timer). `app/hosting.ts` chooses one. |
| `save/persistence.ts` | IndexedDB slots, export and import; `restore()` checks the version (`SAVE_VERSION`, `OLDEST_SAVE_VERSION`) and fills in what a save lacks from a new game (`fillMissing`). |
| `map/MapView.ts` | The MapLibre wrapper: sources, `syncFarm`, `frame`, `destroy`. Layers are in `map/layers.ts`, hover, picking and the placement ghost in `map/interaction.ts`, animals in `map/animals.ts`, machines in `map/machines.ts`; what moves every frame and the night lights are drawn by custom WebGL layers in `map/sprites.ts` and `map/lights.ts`. See [map-rendering.md](map-rendering.md#modules-srcmap). |
| `geo/local.ts`, `geo/polygon.ts` | Metres per degree and a local metric frame; point-in-polygon, segment-inside and ring area helpers. |
| `geo/fieldLanes.ts` | Driving routes for field work, which stay inside the field. See [map-rendering.md](map-rendering.md). |
| `app/store.ts` | Zustand store: `host`, `game` (the host's read-only copy), `me` (the farm this browser plays, `p1` by default), `speed` (passed on to the host), `send()` (async) and `replay()`, `attachHost`, `pullGame`, `selectField`, `setPlacing`, `newGame`/`openGame`/`closeGame`, notification cards (`toast`, `notify`, folded by message) and the diary's read mark (`diarySeen`, `unreadCount`), day/night toggle, dev mode (dev builds: learns the whole farm book on the host); `gameView()`, `useGame()` and `useGameSelector(fn, isEqual?)`, which give `{ s, w, farm, me }`. Dev builds expose `window.__of`, `window.__ofsim` and `window.__ofreplay`. |
| `app/ui.tsx`, `app/charts.tsx` | Shared UI parts: `PriceButton` and `Choice` (greyed out while the farm can't pay), `ConfirmButton` (asks once more before anything that can't be undone), `ShopTile`, `HoverCard` (a card beside a chip or tile on mouse rest or keyboard focus, in a portal), `LevelBar`, `Section` and the asset pictures; the charts' scale, ticks, tips, bars and `Sparkline`. |
| `app/encyclopedia.ts`, `app/encyclopediaUi.tsx`, `app/panels/EncyclopediaPanel.tsx` | The encyclopedia: a page per crop and animal whose facts are read from `sim/data` (only the prose and the usual harvest months are written there, and a test checks those months against the sim), the hover cards on the sow chooser and the animal shop (`CropCard`, `AnimalCard`), and `AboutLink`, which opens the panel at an entry (`openEncyclopedia` in the store). |
| `app/analytics.ts` | Anonymous usage counts through Aptabase: `initAnalytics()` (from `main.tsx`; nothing without `VITE_APTABASE_APP_KEY`, under Playwright, or when the player or browser opts out), `track()`, and `trackCommand()`, which the store calls after a successful command and which counts only a few milestones. |
| `app/saving.ts` | `trySave(slot)` and `tryExport()`: saving the host's snapshot from the UI, with a calm card when the browser refuses. |

See also:
- [simulation.md](simulation.md): game rules and balance.
- [multiplayer.md](multiplayer.md): the plan for several competing farms, which new code should prepare for.
- [decisions.md](decisions.md): short records of choices that shape the code.
- [map-rendering.md](map-rendering.md): layers, sprites, routes, traffic, night.
- [data.md](data.md): regions and data sources.
- [development.md](development.md): workflow, testing, recipes and gotchas.

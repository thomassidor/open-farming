# Multiplayer design

Homefield Farms is heading towards **several farms competing in one region**: real players and computer-run neighbours side by side, racing to the same net-worth target and bidding for the same fields. This document is the plan the code is built towards. Decisions and their reasons are logged in [decisions.md](decisions.md).

## The model: one authoritative host

```
 player tab ──send(Command)──►  HOST  ──snapshot / changes──► every player tab
                               (the sim)
```

- One place runs the simulation: the **host**. Every player, the host's own UI included, only *sends commands* and *receives state*.
- For now the host is one player's browser tab (later reached over WebRTC). Because `src/sim` is pure TypeScript with no DOM, the same host code runs unchanged in a Web Worker or in a Node server. Moving to a server means swapping the transport, not the game.
- We do **not** use lockstep (every client simulating). The sim uses `Math.sin`/`Math.cos`/`Math.exp`, which may differ in the last bit between JavaScript engines, so independent copies would drift. Joining mid-game also needs a full snapshot either way.

## Building blocks

### 1. Commands are data
Every change a player can make is a plain JSON object:

```ts
type Command =
  | { type: 'buyField'; fieldId: string }
  | { type: 'startJob'; fieldId: string; kind: JobKind; ... }
  | ...;

apply(state, farmId, cmd): string | null   // null = done, string = player-facing refusal
```

- `apply` is the only way the game changes apart from `tickHour`. It validates everything itself (money, ownership, placement geometry) because a remote player can send anything.
- The command carries **ids and choices, never derived data** (no prices, no route plans): the host recomputes them.
- Seed + the ordered list of `(hour, farmId, command)` replays a game exactly. That is the save-game log, the bug report and the network protocol in one.
- **Done (step 2).** `Command` and `apply(s, farmId, cmd, ctx)` are in `sim/apply.ts`; the UI sends commands with `useStore.getState().send(cmd)`, as the farm this browser plays (`me`). Since step 4 any player's farm is accepted (`'p1'`, `'p2'`, …); the computer neighbours are run by the clock and are never sent commands.
- **ApplyContext.** What a command needs from the region's geometry comes from an `ApplyContext` passed to `apply`: `fieldInfo(id)` (area, soil, perimeter), `planTrip(farm, fieldId, contractor)` (the road trip for field work, from that farm's shed or farmhouse), `placementError(farm, {building, fieldId, lon, lat, rotation, moving?})` and `rivalSeeds(home, n, seed)`. It is defined in the sim and implemented in `geo/context.ts` from the region, so the host needs the region data, but the sim still never imports `geo/`. Each method is pure, so the host and a replay get the same answers.
- **The log.** `sim/replay.ts` has `CommandEntry` (`{ hour, farmId, cmd }`), `applyLogged`, `replay(start, entries, ctx, toHour)` and `ReplayRecord` (start state, entries, end hour). The app keeps this session's log outside `GameState`, and dev builds can download it (`window.__ofreplay.download()`). A test checks that a game played through commands equals the replay of its log.

### 2. World and farms
```ts
interface GameState {
  version: number;
  world: World;                 // shared: clock, weather, market, region, field owners, race
  farms: Record<FarmId, Farm>;  // one per player or computer neighbour
}
```
- `World` holds what everyone shares: `hour`, `seed`, world `rng`, `weather`, market drift and price history, `regionId`, `difficulty`, `owners: Record<fieldId, FarmId>` and the race.
- `Farm` holds everything one farm owns: money, loans, fields, jobs, machines, herds, buildings, storage, ledger, finance history, log, flags, goals, contracts, offers, reminders, progress, its own `rng` and `nextId`, and a `controller`: `{ kind: 'human' }` or `{ kind: 'npc', temper, prospects, work }`.
- **A field has exactly one owner**, recorded in `world.owners`. Buying or leasing checks it; a test asserts it always matches the farms' field records.
- Which farm *this* browser plays is UI state (`me: FarmId`), never game state. Single-player is simply a game with one human farm.
- **Done (step 4, save version 16).** The fields of `World` and `Farm` are listed in [architecture.md](architecture.md#the-game-state-world-and-farms), with the function convention: farm code takes `(w, farm)`, world code `(w)`, and only what spans farms (the clock, `apply`, the land commands, the race) takes the whole state. The computer neighbours are farms `r1`… with an `npc` controller (`sim/rivals.ts`); they buy, lease and give up land through the same `buyField`, `leaseField` and `releaseField` a player's commands use, so who may farm what is decided in one place, and they start through the same `settleFarm`. Their field work is still abstract (a contractor after a wait, no machines, buildings or animals), they keep a ledger but no farm book, and they aren't sent commands. `ownershipErrors(s)` checks that `world.owners` matches the farms, and the tests run it as neighbours trade land and at the end of the determinism script. `sim/farms.test.ts` plays two players side by side.

### The market (open question)
Prices are the world's: every farm sells at the same `price(w, c)` (times its own quality, organic premium and buyer offers), and today **selling doesn't move prices**, as in single-player. With several players that invites one farm to dump a crop at no cost to itself. Options to settle when networking lands: a daily sales volume per commodity that pushes the next day's drift down (rolled from the world stream at midnight, so the order of sales within a day doesn't matter), or a cap on what the market takes per day at full price. Either would change single-player balance too, so it needs its own guard tests.

### 3. Random streams
- `world.rng`: weather, market, region-wide events. Nothing a farm does may draw from it.
- `farm.rng`: anything about that farm (breakdowns, births, its event offers, goals, contracts).
- So one player's choices never change another player's luck, and adding or removing a farm doesn't change the weather.
- **Done (step 3)** for the player's farm, before the state split (save version 15), and **step 4** moved the streams into the farms: `world.rng` is the world stream and `farm.rng` each farm's, a player's seeded with `streamSeed(seed, farmId)`, a neighbour's as it always was. `rand(w)`/`randn(w)` draw from the world, `farmRand(farm)` from a farm, and lint keeps the farm modules to the latter. The classification of every draw is in [simulation.md](simulation.md#determinism).

### 4. Ids
Field ids are the region's (`f12`). Everything a farm creates gets an id from `farm.nextId`, prefixed with the farm id (`p1-j7`), so ids are unique across farms without coordination. **Done (step 4)**; saves from before keep their old ids (`j7`), which can't clash with the prefixed ones.

### 5. The host
```ts
interface GameHost {                       // host/host.ts
  readonly game: Readonly<GameState> | null;   // the latest copy, replaced by every update
  open(game: { state } | { newGame: { regionId, seed, difficulty } }): Promise<void>;
  close(): Promise<void>;
  send(farmId: FarmId, cmd: Command): Promise<string | null>;
  setSpeed(speed: number): void;           // an index into SPEEDS
  subscribe(listener: (u: { game, full }) => void): () => void;
  clockAt(nowMs): { frac, hoursPerSec };   // the clock carried on since the last update
  snapshot(): Promise<GameState | null>;   // for saving
  replay(): Promise<{ record, state } | null>;
  debug(fn, arg?): Promise<unknown>;       // development only
  dispose(): void;
}
```
- **`HostCore`** (`host/core.ts`) is the host itself, with no transport and no DOM: it owns the live `GameState`, the region's `ApplyContext`, the clock (speed, pause, real time × speed in steps capped at 0.25 s and 200 hours), the session's replay log, and turns changes into protocol messages. It runs unchanged in the page, in a worker and in Node (its tests do).
- **`HostClient`** (`host/host.ts`) is the client half every transport shares: it keeps the read-only copy of the game up to date from the host's messages, answers requests, resyncs after a gap and carries the clock on between updates. A transport only moves messages: **`LocalHost`** (`host/local.ts`) calls the core directly, **`WorkerHost`** (`host/workerHost.ts`, `host/worker.ts`) posts them to a Web Worker. A `RemoteHost` will be a third.
- The UI and the map never hold the live game: they read the store's `game` (the client's copy, frozen in development), send commands, and ask the host for snapshots to save.
- **Who plays which farm** stays UI state (`me` in the store); the farm list is simply `game.farms`. A remote host will tell a joining client its farm id when it joins.
- **Done (step 5).** The app uses a `WorkerHost` (one per region, made with the map in `app/hosting.ts`) and falls back to a `LocalHost` with `?host=local`, without module workers, or if the worker fails to start. The worker loads the region's baked JSON itself from a URL the page sends (see [decisions.md](decisions.md)).

### The host protocol
All messages are plain JSON (`host/protocol.ts`, `PROTOCOL_VERSION = 1`), so the same messages cross a worker boundary today and a network later.

Client → host:

| Message | Answer |
|---|---|
| `{ t: 'open', id, game: { state } \| { newGame } }` | a `full` update, then `reply` |
| `{ t: 'close', id }` | `full` with `game: null`, then `reply` |
| `{ t: 'send', id, farmId, cmd }` | on success a `patch` at once, then `reply` with `value: null` or the refusal string |
| `{ t: 'speed', speed }` | a `patch` with the new clock |
| `{ t: 'resync' }` | a `full` update |
| `{ t: 'snapshot', id }` | `reply` with a copy of the state |
| `{ t: 'replay', id }` | `reply` with `{ record, state }` taken at the same moment |
| `{ t: 'debug', id, fn, arg }` | `reply` with the result (development hosts only; `fn` is source text) |

Host → client:
- `{ t: 'full', v, seq, game, clock }`: the whole game (or `null`), on open, close and resync. `v` is the protocol version; a client refuses another.
- `{ t: 'patch', seq, del, set, clock }`: what changed since `seq - 1`. `del` lists paths to remove, `set` pairs of path and new value, applied in that order. Paths go at most four levels deep (`['farms', 'p1', 'fields', 'f12']`) and only through objects, never into arrays, so a changed diary is sent whole but a changed field is sent alone. A patch may be empty and carry only the clock.
- `{ t: 'reply', id, value? , error? }`: the answer to request `id`. `error` means the request failed, not that a command was refused.
- `clock` is `{ hour, hoursPerSec, speed }`: `world.hour` plus the part of the next hour already run, the rate, and the speed asked for.

**Ordering and resync.** Updates are numbered; a client that sees a gap stops applying patches and sends `resync`. A request's answer always comes after the update it caused, so when `send` resolves the change is already in the client's copy.

**How patches are made.** The core's `Differ` remembers, per path, the JSON of what it last sent; each update serialises the state's leaves and sends those whose text changed (an object whose keys were reordered is sent whole, so the client's copy serialises exactly like the host's). The core sends an update after every step that ran a game hour or a command, so the client always knows the current hour and only carries the clock on within it.

**Measured** (a five-year farm with 13 fields and three neighbours, 72 KB of JSON): a full snapshot costs about 1 ms to `structuredClone` in Chromium and 0.5 ms each way through `postMessage`, so the full state at 48 updates a second would be 3.5 MB/s. Patches at one per game hour average about 1 KB (2.5 KB at 2.4 hours per update), with the yearly roll-over up to 60 KB; a diff costs about 0.5 ms. In the browser smoke test at Very fast the worker sends 48 patches a second averaging about 270 bytes (13 KB/s), and applying them takes the page about 1–2 ms a second.

### What a RemoteHost needs next
- A transport: a `HostClient` subclass whose `post` sends `JSON.stringify(msg)` over a WebRTC data channel and whose `receive` is fed the parsed replies, and a host-side loop that runs `HostCore` for the hosting tab (or a Node process) and fans its messages out to every connection, answering each client's requests to that client only.
- `minUpdateMs` (a `HostCore` option) raised to about 100 ms, so a remote client gets a few patches a second rather than one per game hour; it already carries the clock on between them.
- A join message that gives the client its farm id (`me`) and a snapshot; host-side checks that a client sends only as its own farm; and the speed and pause rules (who may change them).
- A per-connection allow-list on the host: remote clients may only `send` (as their own farm), `resync` and, if the rules allow, `speed`. `open`, `close`, `snapshot`, `replay` and above all `debug` (which evaluates source text) must never be accepted from a remote connection, whatever the build.
- Optionally gzip of `full` messages for late joiners on slow links.

## Rules that follow (also in CLAUDE.md)
- New player actions are new `Command` variants handled by `apply`, never direct calls from the UI.
- Never read or write another farm's state from a command except through `world` (ownership, market).
- Farm-specific randomness uses `farm.rng`; world randomness uses `world.rng`.
- Everything stays plain JSON.

## Roadmap
1. Guard rails: CI, lint rules for the layer boundaries, a committed determinism test.
2. Commands as data, with `apply` and a command log. **Done.**
3. Separate random streams. **Done.**
4. World/farm split; computer neighbours become farms with an `npc` controller. **Done.** Still to do: draw other players' machines and animals on the map (only their fields and buildings are drawn), let neighbours do field work with real jobs and machines, and settle the market question above.
5. `GameHost` with `LocalHost` and `WorkerHost`. **Done.**
6. Networking: `RemoteHost` over WebRTC, lobby, join with a snapshot, speed and pause rules.

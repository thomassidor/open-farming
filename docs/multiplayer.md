# Multiplayer design

Open Farming is heading towards **several farms competing in one region**: real players and computer-run neighbours side by side, racing to the same net-worth target and bidding for the same fields. This document is the plan the code is built towards. Decisions and their reasons are logged in [decisions.md](decisions.md).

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
- **Done (step 2).** `Command` and `apply(s, farmId, cmd, ctx)` are in `sim/apply.ts`; the UI sends commands with `useStore.getState().send(cmd)`. Until step 4 only the player's farm id, `PLAYER` (`'p1'`), is accepted.
- **ApplyContext.** What a command needs from the region's geometry comes from an `ApplyContext` passed to `apply`: `fieldInfo(id)` (area, soil, perimeter), `planTrip(s, fieldId, contractor)` (the road trip for field work), `placementError(s, {building, fieldId, lon, lat, rotation, moving?})` and `rivalSeeds(home, n, seed)`. It is defined in the sim and implemented in `geo/context.ts` from the region, so the host needs the region data, but the sim still never imports `geo/`. Each method is pure, so the host and a replay get the same answers.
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

### 3. Random streams
- `world.rng`: weather, market, region-wide events. Nothing a farm does may draw from it.
- `farm.rng`: anything about that farm (breakdowns, births, its event offers, goals, contracts).
- So one player's choices never change another player's luck, and adding or removing a farm doesn't change the weather.
- **Done (step 3)** for the player's farm, before the state split: `GameState.rng` is the world stream and `GameState.farmRng` the player farm's (seeded with `streamSeed(seed, 'p1')`, save version 15); neighbours already had `Rival.rng`. Step 4 moves `farmRng` into `farm.rng`. The classification of every draw is in [simulation.md](simulation.md#determinism).

### 4. Ids
Field ids are the region's (`f12`). Everything a farm creates gets an id from `farm.nextId`, prefixed with the farm id (`p1-j7`), so ids are unique across farms without coordination.

### 5. The host interface
```ts
interface GameHost {
  send(farmId: FarmId, cmd: Command): string | null | Promise<string | null>;
  subscribe(listener: (s: Readonly<GameState>) => void): () => void;
  setSpeed(speed: Speed): void;
}
```
- `LocalHost` runs the sim in the page (today's behaviour), `WorkerHost` in a Web Worker, `RemoteHost` talks to a host elsewhere.
- The UI and the map only ever read the state they are given and send commands; they never hold the live, mutable state.

### 6. Time
The host owns the clock. In multiplayer the speed is the host's choice, capped below Very fast; pausing pauses everyone. (Details to settle when networking lands.)

## Rules that follow (also in CLAUDE.md)
- New player actions are new `Command` variants handled by `apply`, never direct calls from the UI.
- Never read or write another farm's state from a command except through `world` (ownership, market).
- Farm-specific randomness uses `farm.rng`; world randomness uses `world.rng`.
- Everything stays plain JSON.

## Roadmap
1. Guard rails: CI, lint rules for the layer boundaries, a committed determinism test.
2. Commands as data, with `apply` and a command log. **Done.**
3. Separate random streams. **Done.**
4. World/farm split; computer neighbours become farms with an `npc` controller.
5. `GameHost` with `LocalHost` and `WorkerHost`.
6. Networking: `RemoteHost` over WebRTC, lobby, join with a snapshot, speed and pause rules.

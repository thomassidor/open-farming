# Decisions

Short records of choices that shape the code, newest last, so they aren't argued again. Add one when you make a choice someone could reasonably undo.

## 2026-10 · Multiplayer: competing farms, host in a tab
**Decision.** Multiplayer means several farms competing in one region. One player's tab hosts the authoritative simulation; others send commands and receive state. The host code stays pure so it can move to a Web Worker or a Node server without changes.
**Why.** Keeps the game a static app for now, with no backend to run. Server-authoritative (rather than lockstep) because the sim's floating-point maths may differ between JavaScript engines, and late joiners need a snapshot anyway.
**See.** [multiplayer.md](multiplayer.md).

## 2026-10 · Commands are data
**Decision.** Player actions are JSON `Command` objects applied by one `apply(state, farmId, cmd)` function, not closures passed to `act()`.
**Why.** Needed to send actions over a network; also gives replays, reproducible bug reports and scripted tests.

## 2026-10 · World and farm state, separate random streams
**Decision.** `GameState` is `{ world, farms }`. World randomness and each farm's randomness use separate generators.
**Why.** One player's choices must not change another player's weather or luck, and a field must have exactly one owner.

## 2026-10 · Geometry reaches `apply` through a context; the command log is kept outside the save
**Decision.** `apply(s, farmId, cmd, ctx)` takes an `ApplyContext` (field facts, job trips, building placement, neighbour homes), defined in the sim and implemented from the region in `geo/context.ts`. The log of applied commands lives beside the game (`sim/replay.ts`, kept by the app), not in `GameState`.
**Why.** `apply` must check placement and work out routes itself, because a remote sender can't be trusted, but the sim has no geometry and must not import `geo/`. Keeping the log out of the save keeps saves small; a replay record carries its own start state.

## 2026-10 · Farm code takes `(w, farm)`
**Decision.** After the world/farm split, a function about one farm takes the world and that farm, `(w: World, farm: Farm, …)`, or `(farm, …)` when it needs nothing from the world; world code takes `(w, …)`. Only what spans farms takes the whole `GameState`: the clock, `apply`, the land commands (they write `world.owners` and name the farm that has a field), the race and the ownership check.
**Why.** A farm's rules then can't read or change another farm by accident; the type says what a function may touch. The alternative, `(s, farmId)`, looks each farm up again everywhere and leaves every other farm in reach.

## 2026-10 · Neighbours are farms, sharing the players' land rules
**Decision.** Computer neighbours are `Farm`s with an `npc` controller (`temper`, `prospects`, `work`). They start through `settleFarm` and buy, lease and give up land through the same `buyField`, `leaseField` and `releaseField` as a player's commands, called directly rather than through `apply` (which takes player farms only). Their field work stays abstract: a contractor after a wait, no machines, buildings, animals or farm book. Their money goes through `addMoney`, grouped exactly as before, so the split changed no outcome.
**Why.** One place decides who may farm what. Giving neighbours real jobs and machines would change their balance and their random draws, so it is a separate step with its own guard tests.

## 2026-10 · One market, and sales don't move prices (for now)
**Decision.** Every farm sells at the world's prices; selling doesn't move them, as in single-player.
**Why.** Keeps single-player balance and determinism as they were. With several players this lets one farm sell without cost to itself; options are in [multiplayer.md](multiplayer.md#the-market-open-question).

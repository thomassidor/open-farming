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

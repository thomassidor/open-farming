# Contributing to Barley Bay

Thank you for wanting to help. Bug reports, ideas and pull requests are all welcome.

## Reporting a bug or an idea
Open an issue on GitHub. For a bug, say what you did, what you expected and what happened instead, and include the region, the game speed and your browser. A screenshot helps, and so does an exported save (Saves → Export to file) if the bug needs a particular farm to show.

## Making a change
1. Fork the repo, `npm install`, then `npm run dev` (see the [README](README.md#run)). The game runs without an imagery token; it falls back to Esri World Imagery.
2. Read the doc for the part you're changing in [`docs/`](docs/). [`CLAUDE.md`](CLAUDE.md) is a short list of the rules that keep the project healthy, for people as much as for AI agents. The most important ones:
   - `src/sim` is pure and deterministic: no DOM, React, MapLibre or `Math.random`.
   - The UI changes the game only by sending a `Command`, and the map only reads the game state.
   - Saves are plain JSON: give a new field a default in `newGame`/`newFarm` rather than breaking older saves.
3. Run `npm run check` (type check, lint, tests and the import-cycle check) before you open the pull request. CI runs the same, plus the build.
4. For anything visual, check it in the browser and add a screenshot to the pull request.
5. Keep pull requests small and focused, and describe what a player would notice. If you change the rules or balance on purpose, `src/sim/determinism.test.ts` will fail: regenerate its hashes with `UPDATE_GOLDEN=1 npx vitest run src/sim/determinism.test.ts` and say so in the pull request.

Please don't add new runtime dependencies without a clear need, and don't edit `src/app/changelog.ts` or `src/save/released.json`: they are written when a release goes out.

## Releases
Releases to https://barleybay.net/ are made by the maintainer with `npm run deploy`, which needs access to the server. You don't need it: `npm run build` gives a static site in `dist/` that you can host anywhere.

## Licence
By contributing you agree that your contribution is licensed under the [MIT licence](LICENSE), like the rest of the code.

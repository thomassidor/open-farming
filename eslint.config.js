// ESLint guards the layer boundaries and the sim's determinism rules (see CLAUDE.md), not style.
//
// The parser is Babel's: typescript-eslint and madge both need TypeScript's JS API, which the
// project's TypeScript 7 no longer ships, so they can't run here yet. Only core ESLint rules are
// used, so nothing needs type information.
import babelParser from '@babel/eslint-parser';

/** Restricted imports: bare package names and relative paths into a sibling layer, at any depth. */
const pkgs = (names, message) => names.map((name) => ({ regex: `^${name.replace(/[/.]/g, '\\$&')}(/|$)`, message }));
const layers = (names, message) => [{ regex: `^(\\.\\./)+(${names.join('|')})(/|$)`, message }];

/** Parse these files with Babel and the given syntax plugins. */
const parse = (files, plugins) => ({
  files,
  languageOptions: {
    parser: babelParser,
    parserOptions: { requireConfigFile: false, babelOptions: { babelrc: false, configFile: false, parserOpts: { plugins } } },
  },
});

const SIM_MSG = 'src/sim is pure, deterministic game logic: no UI, map, browser storage or saves.';
const HOST_MSG = 'src/host runs the game wherever it is hosted: no UI, map, assets or browser storage.';
const simImports = [
  ...pkgs(['react', 'react-dom', 'maplibre-gl', 'idb-keyval', 'zustand'], SIM_MSG),
  ...layers(['app', 'map', 'assets'], SIM_MSG),
];

export default [
  { ignores: ['dist/**', 'node_modules/**', '.claude/**', 'public/**'] },
  // Plain syntax plugins rather than a preset: the parser only needs to read the code.
  parse(['**/*.ts', '**/*.js'], ['typescript']),
  parse(['**/*.tsx'], ['typescript', 'jsx']),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    // Same seed and same commands must give the same state, so nothing in the sim may read the
    // clock, the browser or an unseeded random source. Tests included.
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'performance', 'indexedDB'].map((name) => ({
          name,
          message: 'src/sim has no DOM or browser APIs; it must run headless and deterministically.',
        })),
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use rand(w)/randn(w) or farmRand(farm) from sim/rng.ts; their state is saved in World.rng and Farm.rng.' },
        { object: 'Date', property: 'now', message: 'The sim has its own clock (World.hour); never read the real one.' },
        { object: 'globalThis', message: 'src/sim has no DOM or browser APIs.' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'The sim has its own clock (World.hour); never read the real one.' },
      ],
      'no-restricted-imports': ['error', { patterns: [...simImports, ...layers(['save'], SIM_MSG)] }],
    },
  },
  {
    // Random streams (sim/rng.ts): what happens to a farm draws from its own stream (farm.rng), so
    // it can never change the world's weather and market rolls, and the world never draws from a farm's.
    files: ['src/sim/{animals,contracts,events,goals,jobs,protection,rivals}.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: './rng', importNames: ['rand', 'randn'], message: 'This is about one farm: draw from its own stream with farmRand(farm).' }],
          patterns: [...simImports, ...layers(['save'], SIM_MSG)],
        },
      ],
    },
  },
  {
    files: ['src/sim/{weather,economy}.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: './rng', importNames: ['farmRand'], message: 'Weather and market belong to the world: use rand(w)/randn(w) on the world stream.' }],
          patterns: [...simImports, ...layers(['save'], SIM_MSG)],
        },
      ],
    },
  },
  {
    // Tests may use the save format to check round-trips.
    files: ['src/sim/**/*.test.ts', 'src/sim/testkit.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: simImports }] },
  },
  {
    files: ['src/geo/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...pkgs(['react', 'react-dom', 'maplibre-gl'], 'src/geo is geometry only: no UI or map.'),
            ...layers(['app', 'map'], 'src/geo is geometry only: no UI or map.'),
          ],
        },
      ],
    },
  },
  {
    // The game host owns the live game and the clock. It runs in the page, in a Web Worker and
    // (later) in Node, so it has no UI, map or storage of its own.
    files: ['src/host/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...pkgs(['react', 'react-dom', 'maplibre-gl', 'idb-keyval', 'zustand'], HOST_MSG),
            ...layers(['app', 'map', 'assets', 'save'], HOST_MSG),
          ],
        },
      ],
    },
  },
  {
    // The core and its protocol don't know where they run: no browser APIs, no region loading
    // (the transport builds the ApplyContext and hands it in).
    files: ['src/host/{core,protocol}.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'performance', 'indexedDB', 'self', 'postMessage', 'fetch'].map((name) => ({
          name,
          message: 'The host core runs anywhere (page, worker, Node): transports bring the clock, the messages and the region.',
        })),
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...pkgs(['react', 'react-dom', 'maplibre-gl', 'idb-keyval', 'zustand'], HOST_MSG),
            ...layers(['app', 'map', 'assets', 'save', 'geo'], HOST_MSG),
            { regex: '^\\./(local|worker|workerHost|host)$', message: 'The core knows no transport.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/assets/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: layers(['app', 'map'], 'The asset registry is shared by app and map, so it must not depend on either.') }],
    },
  },
  {
    // The UI changes the game only by sending commands (store.send → sim/apply), so it never
    // imports the functions that change the state. Their read-only rules are in sim/rules and sim/work.
    files: ['src/app/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '(^|/)sim/(commands|jobs)$', message: 'The UI changes the game only through useStore.getState().send(command); read-only rules are in sim/rules and sim/work.' },
            { regex: '(^|/)sim/progress$', importNames: ['learnNode', 'unlockAll', 'earnKnowHow', 'checkMilestones', 'addHarvested'], message: 'Send a command instead (e.g. { type: \'learnNode\' }).' },
            { regex: '(^|/)sim/rivals$', importNames: ['addRivals', 'dailyNeighbour', 'monthlyNeighbour', 'checkRace'], message: 'Neighbours move in through the startFarm command, and the clock runs them.' },
            { regex: '(^|/)sim/state$', importNames: ['addPlayerFarm', 'newFarm', 'log', 'news', 'newGame'], message: 'The UI changes the game only through commands; new games are opened on the host (store.newGame).' },
            { regex: '(^|/)sim/tick$', message: 'The host owns the clock (host/core.ts); the UI only draws what it sends.' },
            { regex: '(^|/)host/(core|worker)$', message: 'The UI talks to a GameHost (host/host.ts), made in app/hosting.ts; the core runs behind a transport.' },
          ],
        },
      ],
    },
  },
  {
    // The map reads the game state and never writes to it.
    files: ['src/map/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '(^|/)sim/(commands|jobs|tick|apply|replay)$', message: 'src/map only reads the game state; player actions go through the UI and store.send().' },
            { regex: '(^|/)host/', message: 'src/map draws the game it is given; the UI talks to the host.' },
          ],
        },
      ],
    },
  },
];

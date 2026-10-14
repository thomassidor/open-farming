#!/usr/bin/env node
// Browser smoke test (dev tool, not shipped). Drives a running `npm run dev` (it starts nothing
// itself) with Playwright's Chromium: starts a farm, sends a range of commands through the store's
// `send`, runs at Very fast (measuring frame times and the host's updates), pauses, saves and
// loads through the Saves panel and the start screen, checks that the session replays
// (`__ofreplay.check()`) and that the page's copy of the game equals the host's, plays a second
// farm (p2) beside the first, collects console errors and takes screenshots. See
// docs/development.md ("Browser smoke test").
//
//   node scripts/smoke.mjs [outDir] [url]        # e.g. http://localhost:5173/?host=local for the in-page host
//
// Playwright isn't a project dependency: the global install is found through `npm root -g`, or
// set PLAYWRIGHT_MODULE to its path. Chromium comes from PLAYWRIGHT_BROWSERS_PATH, or set CHROME.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const outDir = process.argv[2] ?? process.env.SMOKE_OUT ?? 'smoke-out';
const url = process.argv[3] ?? 'http://localhost:5173/';
mkdirSync(outDir, { recursive: true });

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', path.join(execSync('npm root -g').toString().trim(), 'playwright')];
  for (const c of candidates) {
    if (!c) continue;
    try {
      return require(c);
    } catch {
      // try the next one
    }
  }
  throw new Error('Playwright not found: install it globally or set PLAYWRIGHT_MODULE.');
}

/** A Chromium binary: $CHROME, or the newest one under PLAYWRIGHT_BROWSERS_PATH; undefined lets Playwright choose. */
function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (!root || !existsSync(root)) return undefined;
  const dirs = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort();
  const p = dirs.length && path.join(root, dirs[dirs.length - 1], 'chrome-linux', 'chrome');
  return p && existsSync(p) ? p : undefined;
}

/** Console noise that isn't a bug: aerial imagery and other tiles can't load without a token or network. */
const IGNORED = [/tile/i, /imagery/i, /arcgis/i, /dataforsyningen/i, /ERR_|net::/i, /Failed to load resource/i, /AJAXError/i, /status of 4\d\d|5\d\d/i, /fetch/i, /Download the React DevTools/i];

const { chromium } = loadPlaywright();
const browser = await chromium.launch({ executablePath: chromePath(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
// Main-thread time spent running scripts and tasks, from the DevTools protocol (the worker's isn't counted).
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');
const mainThread = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.filter((m) => /^(ScriptDuration|TaskDuration|LayoutDuration)$/.test(m.name)).map((m) => [m.name, m.value]));
const errors = [];
const ignored = new Map();
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  if (!IGNORED.some((r) => r.test(m.text()))) errors.push(`console: ${m.text()}`);
  else ignored.set(m.text().slice(0, 120), (ignored.get(m.text().slice(0, 120)) ?? 0) + 1);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

const results = [];
/** Record one check. */
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}
const shot = async (name) => {
  const file = path.join(outDir, `mp-${name}.png`);
  await page.screenshot({ path: file });
  console.log(`     screenshot ${file}`);
};

// In-page helpers: the local farm and the world, whatever the state's shape (before and after the
// world/farm split), and `send` returning the refusal card it raised. Since the game runs behind a host
// (worker or in-page), `send` resolves once the host has answered and the change has arrived.
const HELPERS = `
  window.__smoke = {
    me: () => __of.getState().me ?? 'p1',
    farm: (g = __of.getState().game) => (g.farms ? g.farms[__smoke.me()] : g),
    world: (g = __of.getState().game) => (g.world ?? g),
    async send(cmd) {
      const ok = await __of.getState().send(cmd);
      const t = __of.getState().notes;
      return { ok, msg: ok ? null : (t[t.length - 1]?.msg ?? '?') };
    },
    /** Sample frame intervals (and long tasks) on the main thread until stopped. */
    sampleFrames() {
      const frames = [], long = [];
      let last = performance.now(), on = true;
      const f = (t) => { frames.push(t - last); last = t; if (on) requestAnimationFrame(f); };
      requestAnimationFrame((t) => { last = t; requestAnimationFrame(f); });
      let obs = null;
      try { obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); }); obs.observe({ type: 'longtask' }); } catch {}
      const host = __of.getState().host;
      let updates = 0;
      const off = host?.subscribe(() => updates++);
      window.__smokeFrames = () => {
        on = false; obs?.disconnect(); off?.();
        const s = [...frames].sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
        const sum = frames.reduce((a, b) => a + b, 0);
        return { frames: frames.length, seconds: +(sum / 1000).toFixed(1), meanMs: +(sum / frames.length).toFixed(1), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), p99: +q(0.99).toFixed(1), maxMs: +s[s.length - 1].toFixed(1), over50: frames.filter((x) => x > 50).length, longTasks: long.length, longTaskMs: Math.round(long.reduce((a, b) => a + b, 0)), updatesPerSec: +(updates / (sum / 1000)).toFixed(1) };
      };
    },
    /** Watch the game time the map is drawn at (hour + fraction) for \`ms\`: it must never go back. */
    async sampleTime(ms) {
      const host = __of.getState().host;
      if (!host?.clockAt) return null;
      const times = [];
      let on = true;
      const f = (now) => {
        const g = __of.getState().game;
        if (g) times.push(g.world.hour + host.clockAt(now).frac);
        // A celebration card pauses the game; close it as a player would (the speed comes back).
        if (__of.getState().celebration) __of.getState().endCelebration();
        if (on) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
      await new Promise((r) => setTimeout(r, ms));
      on = false;
      let back = 0, maxStep = 0;
      for (let i = 1; i < times.length; i++) { const d = times[i] - times[i - 1]; if (d < -1e-9) back++; maxStep = Math.max(maxStep, d); }
      return { frames: times.length, hours: +(times.at(-1) - times[0]).toFixed(2), backwards: back, maxStepHours: +maxStep.toFixed(2) };
    },
    /** Measure the host's messages (as JSON) for \`ms\`: how many, and how big. */
    async measureUpdates(ms) {
      const host = __of.getState().host;
      if (!host?.receive) return null;
      const sizes = [];
      let applyMs = 0;
      const orig = host.receive;
      host.receive = function (msg) {
        const t0 = performance.now();
        const r = orig.call(this, msg);
        applyMs += performance.now() - t0;
        if (msg.t === 'patch' || msg.t === 'full') sizes.push(JSON.stringify(msg).length);
        return r;
      };
      await new Promise((r) => setTimeout(r, ms));
      host.receive = orig;
      const sum = sizes.reduce((a, b) => a + b, 0);
      // applyMsPerSec: main-thread time applying updates (patch and dev-mode freeze), per real second.
      return { perSec: +(sizes.length / (ms / 1000)).toFixed(1), meanBytes: Math.round(sum / Math.max(1, sizes.length)), maxBytes: Math.max(0, ...sizes), bytesPerSec: Math.round(sum / (ms / 1000)), applyMsPerSec: +(applyMs / (ms / 1000)).toFixed(2) };
    },
  };`;

try {
  await page.goto(url);
  await page.waitForFunction(() => window.__of && window.__ofsim && window.__ofreplay, null, { timeout: 60_000 });
  await page.evaluate(HELPERS);
  // Daylight all the time, so screenshots don't depend on the hour they are taken at.
  await page.evaluate(() => __of.setState({ dayNight: false }));
  // The title shows only the aerial map: no fields, no game host, until they are needed.
  await page.waitForTimeout(1500);
  const idle = await page.evaluate(() => ({ region: !!__of.getState().region, host: !!__of.getState().host }));
  check('the start screen loads no fields', !idle.region && !idle.host, JSON.stringify(idle));
  // Fresh browser profile, so no autosave: start a new farm from the start screen.
  await page.getByRole('button', { name: /Start a new farm/ }).click();
  await page.getByRole('button', { name: /Choose your home field/ }).click();
  await page.waitForFunction(() => window.__of.getState().game, null, { timeout: 60_000 });
  // Return a boolean: handing the MapView itself back makes Playwright serialize the whole map, which never finishes.
  check('start screen loads the fields and opens a new game', await page.evaluate(() => !!(__of.getState().region && __of.getState().map)));
  const hostKind = await page.evaluate(() => __of.getState().host?.kind ?? 'none');
  console.log(`     game host: ${hostKind}`);

  // The home field: the first affordable field over 3 ha, as `geo/context.test.ts` picks it.
  const setup = await page.evaluate(() => {
    const { region } = __of.getState();
    const g = __of.getState().game;
    const sim = __ofsim, ctx = sim.regionContext(region);
    const ids = [...region.info.values()].filter((f) => f.ha > 3 && f.ha < 12).map((f) => f.id);
    let home = null;
    for (const id of ids) {
      const t = structuredClone(g);
      if (!sim.apply(t, sim.PLAYER, { type: 'startFarm', fieldId: id }, ctx)) { home = id; break; }
    }
    return { home };
  });
  check('found an affordable home field', setup.home, setup.home);
  await page.evaluate((home) => __of.getState().selectField(home, true), setup.home);
  await page.getByRole('button', { name: 'Make this my farm' }).click();
  await page.waitForFunction(() => __smoke.farm()?.homeFieldId, null, { timeout: 10_000 }).catch(() => {});
  // Use 2 neighbours (the start screen's default).
  const started = await page.evaluate(() => ({ home: __smoke.farm().homeFieldId, rivals: (__smoke.world().race ? 1 : 0), money: __smoke.farm().money }));
  check('startFarm through the UI', started.home === setup.home, JSON.stringify(started));
  await page.waitForTimeout(1500);
  await shot('1-started');

  // Commands, as the UI sends them.
  const out = await page.evaluate(async () => {
    const { region } = __of.getState();
    const sim = __ofsim, ctx = sim.regionContext(region);
    const S = __smoke;
    const r = {};
    const home = S.farm().homeFieldId;
    __of.getState().setPlacing(null);

    // A farmhouse: a far-off spot is refused; then search the home field for a spot that fits.
    const feat = region.feature.get(home);
    const ring = feat.geometry.coordinates[0];
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    r.badPlace = await S.send({ type: 'placeBuilding', building: 'farmhouse', fieldId: home, lon: x0 - 0.01, lat: y0 - 0.01, rotation: 0 });
    let spot = null;
    for (let i = 1; i < 12 && !spot; i++)
      for (let j = 1; j < 12 && !spot; j++) {
        const p = { building: 'farmhouse', fieldId: home, lon: x0 + ((x1 - x0) * i) / 12, lat: y0 + ((y1 - y0) * j) / 12, rotation: 0 };
        if (!ctx.placementError(__smoke.farm(), p)) spot = p;
      }
    r.goodPlace = spot ? await S.send({ type: 'placeBuilding', ...spot }) : { ok: false, msg: 'no spot found' };
    // The farmhouse brings up the card for naming the farm, which pauses the game until it's named.
    r.nameFarm = await S.send({ type: 'nameFarm', name: 'Engly' });
    // A spot on one of the farm's fields where a building of this type fits.
    const spotIn = (fieldId, building) => {
      const ring = region.feature.get(fieldId).geometry.coordinates[0];
      const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
      const [a0, a1, b0, b1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      for (let i = 1; i < 16; i++)
        for (let j = 1; j < 16; j++) {
          const p = { building, fieldId, lon: a0 + ((a1 - a0) * i) / 16, lat: b0 + ((b1 - b0) * j) / 16, rotation: 0 };
          if (!ctx.placementError(__smoke.farm(), p)) return p;
        }
      return null;
    };
    const placeIn = async (fieldId, building) => {
      const p = spotIn(fieldId, building);
      return p ? S.send({ type: 'placeBuilding', ...p }) : { ok: false, msg: 'no spot found' };
    };

    r.loan = await S.send({ type: 'takeLoan', amount: 400000 });
    // Nearby free fields to buy and lease.
    const c0 = [(x0 + x1) / 2, (y0 + y1) / 2];
    const owned = (id) => Object.values(__of.getState().game.farms ?? {}).some((f) => f.fields[id]) || __smoke.farm().fields[id] || (__of.getState().game.rivals ?? []).some((rv) => rv.fields[id]);
    const near = [...region.info.values()]
      .filter((f) => f.ha > 1 && f.ha < 6 && !owned(f.id))
      .map((f) => { const p = region.feature.get(f.id).geometry.coordinates[0][0]; return { id: f.id, d: Math.hypot(p[0] - c0[0], p[1] - c0[1]) }; })
      .sort((a, b) => a.d - b.d);
    r.buyId = near[0].id; r.leaseId = near[1].id;
    r.buy = await S.send({ type: 'buyField', fieldId: r.buyId });
    r.buyAgain = await S.send({ type: 'buyField', fieldId: r.buyId });
    r.lease = await S.send({ type: 'leaseField', fieldId: r.leaseId });
    // A field a neighbour farms can't be bought.
    const rivalField = (() => {
      const g = __of.getState().game;
      if (g.farms) for (const f of Object.values(g.farms)) if (f.controller?.kind === 'npc') return Object.keys(f.fields)[0];
      return g.rivals?.[0] && Object.keys(g.rivals[0].fields)[0];
    })();
    r.buyRival = rivalField ? await S.send({ type: 'buyField', fieldId: rivalField }) : { ok: false, msg: 'no neighbour' };
    r.fence = await S.send({ type: 'buildFence', fieldId: r.buyId });
    r.learn = await S.send({ type: 'learnNode', node: 'grazing' });
    r.sheepDry = await S.send({ type: 'buyAnimals', species: 'sheep', count: 12, location: { kind: 'field', id: r.buyId } });
    r.trough = await placeIn(r.buyId, 'trough');
    r.buySheep = await S.send({ type: 'buyAnimals', species: 'sheep', count: 12, location: { kind: 'field', id: r.buyId } });
    const herd = S.farm().herds[0];
    r.moveUnfenced = herd ? await S.send({ type: 'moveHerd', herdId: herd.id, location: { kind: 'field', id: r.leaseId } }) : null;
    r.fenceHome = await S.send({ type: 'buildFence', fieldId: home });
    r.troughHome = await placeIn(home, 'trough');
    r.moveHerd = herd ? await S.send({ type: 'moveHerd', herdId: herd.id, location: { kind: 'field', id: home } }) : null;
    r.sellSheep = herd ? await S.send({ type: 'sellAnimals', herdId: herd.id, count: 4 }) : null;
    r.buyTractor = await S.send({ type: 'buyMachine', machine: 'tractorSmall' });
    r.buyPlow = await S.send({ type: 'buyMachine', machine: 'plow' });
    r.ownJob = await S.send({ type: 'startJob', fieldId: r.leaseId, kind: 'plow', contractor: false });
    r.contractorJob = await S.send({ type: 'startJob', fieldId: r.buyId, kind: 'plow', contractor: true });
    r.sellEmpty = await S.send({ type: 'sell', commodity: 'wheat', tonnes: 5 });
    r.repay = await S.send({ type: 'repayLoan', amount: 100000 });
    r.barnBad = await S.send({ type: 'placeBuilding', building: 'barn', fieldId: r.leaseId, lon: c0[0], lat: c0[1], rotation: 0 });
    const f = S.farm();
    r.after = { money: Math.round(f.money), loan: f.loan, fields: Object.keys(f.fields).length, herds: f.herds.map((h) => h.count), machines: f.machines.length, jobs: Object.keys(f.jobs).length, buildings: f.buildings.length };
    return r;
  });
  const want = {
    badPlace: false, goodPlace: true, nameFarm: true, loan: true, buy: true, buyAgain: false, lease: true, buyRival: false, fence: true, learn: true, sheepDry: false, trough: true, buySheep: true,
    moveUnfenced: false, fenceHome: true, troughHome: true, moveHerd: true, sellSheep: true, buyTractor: true, buyPlow: true, ownJob: true, contractorJob: true, sellEmpty: false, repay: true, barnBad: false,
  };
  for (const [k, ok] of Object.entries(want)) {
    const v = out[k];
    check(`command ${k} ${ok ? 'done' : 'refused'}`, v && v.ok === ok, v ? (v.msg ?? 'done') : 'missing');
  }
  console.log('     farm after commands', JSON.stringify(out.after));
  const errorShown = await page.locator('.note-error').count();
  check('refusals show an error card', errorShown > 0, `${errorShown} on screen`);
  await shot('2-commands');

  // At Normal the map's clock moves on smoothly between the host's hourly updates, never back.
  // Learning a node (above) shows a celebration card, which pauses the game: close it first.
  await page.waitForTimeout(300);
  await page.evaluate(() => { __of.getState().endCelebration(); __of.setState({ speed: 2 }); });
  const normal = await page.evaluate(async () => ({ ...(await __smoke.sampleTime(3000)), speed: __of.getState().speed, celebration: !!__of.getState().celebration }));
  if (normal.frames) check('the drawn clock runs smoothly at Normal', normal.backwards === 0 && normal.hours > 1.5 && normal.frames > normal.hours, JSON.stringify(normal));

  // Very fast for ten seconds, then pause.
  const h0 = await page.evaluate(() => __smoke.world().hour);
  // Learning a node, a new farm level and so on show a celebration card, which pauses the game.
  // Close each one as a player would, and carry on at Very fast.
  await page.waitForTimeout(300);
  await page.evaluate(() => __of.getState().endCelebration());
  await page.evaluate(() => __of.setState({ speed: 4 }));
  await page.evaluate(() => __smoke.sampleFrames());
  const busy0 = await mainThread();
  const fast = await page.evaluate(() => __smoke.sampleTime(2000));
  if (fast) check('the drawn clock never goes back at Very fast', fast.backwards === 0 && fast.hours > 40, JSON.stringify(fast));
  let celebrations = 0;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(500);
    celebrations += await page.evaluate(() => {
      if (!__of.getState().celebration) return 0;
      __of.getState().endCelebration();
      __of.setState({ speed: 4 });
      return 1;
    });
  }
  if (celebrations) console.log(`     closed ${celebrations} celebration card(s) during the run`);
  await page.evaluate(() => {
    __of.setState({ speed: 0 });
    __of.getState().endCelebration?.();
    __of.setState({ speed: 0 });
  });
  const perf = await page.evaluate(() => __smokeFrames());
  const busy1 = await mainThread();
  const per = (k) => +(((busy1[k] - busy0[k]) / perf.seconds) * 1000).toFixed(1);
  console.log(`     main-thread frames at Very fast: ${JSON.stringify(perf)}`);
  console.log(`     main-thread busy per second (ms): script ${per('ScriptDuration')}, all tasks ${per('TaskDuration')}`);
  // Let the host's last update (the pause) arrive.
  await page.waitForTimeout(300);
  const h1 = await page.evaluate(() => __smoke.world().hour);
  check('clock ran at Very fast', h1 - h0 > 150, `${h1 - h0} game hours`);
  if (await page.evaluate(() => !!__of.getState().host)) {
    check("the page's copy of the game equals the host's", (await page.evaluate(() => __ofreplay.mirror())) === true);
    const hour = await page.evaluate(() => __of.getState().host.debug((s) => s.world.hour));
    check('debug code runs on the host', hour === h1, `hour ${hour}`);
  }
  const jobsLeft = await page.evaluate(() => Object.keys(__smoke.farm().jobs).length);
  console.log(`     jobs still running: ${jobsLeft}`);
  check('the session replays to the live state', await page.evaluate(() => __ofreplay.check()) === true);
  // Show it at noon, so the shot isn't dark.
  await page.evaluate(() => __of.getState().selectField(__smoke.farm().homeFieldId, true));
  await page.waitForTimeout(1500);
  await shot('3-after-run');

  // Save through the Saves panel, back to the title, load it from the start screen.
  const before = await page.evaluate(() => JSON.stringify(__of.getState().game));
  await page.evaluate(() => __of.getState().setPanel('saves'));
  await page.locator('.buy-row input').fill('Smoke');
  await page.locator('.buy-row button', { hasText: 'Save' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Back to title' }).click();
  await page.waitForFunction(() => !window.__of.getState().game);
  await page.getByRole('button', { name: /Smoke/ }).click();
  await page.waitForFunction(() => window.__of.getState().game);
  await page.waitForTimeout(1000);
  const after = await page.evaluate(() => JSON.stringify(__of.getState().game));
  check('a saved and loaded game equals the one saved', before === after, `${before.length} chars`);
  await shot('4-loaded');

  // Play on a little after loading, and check that replays too.
  const more = await page.evaluate(async () => __smoke.send({ type: 'sellAnimals', herdId: __smoke.farm().herds[0]?.id ?? 'x', count: 1 }));
  check('a command after loading', more.ok, more.msg ?? 'done');
  await page.evaluate(() => __of.setState({ speed: 4 }));
  const updates = await page.evaluate(() => __smoke.measureUpdates(3000));
  if (updates) console.log(`     host updates at Very fast: ${JSON.stringify(updates)}`);
  await page.evaluate(() => {
    __of.getState().endCelebration();
    __of.setState({ speed: 0 });
  });
  await page.waitForTimeout(300);
  check('the loaded session replays too', await page.evaluate(() => __ofreplay.check()) === true);
  await page.evaluate(() => __of.getState().setPanel('rivals'));
  // A neighbour's home, to see their fields drawn in their colour.
  await page.evaluate(() => {
    const g = __of.getState().game;
    const npc = g.farms ? Object.values(g.farms).find((f) => f.controller.kind === 'npc') : g.rivals[0];
    if (npc) __of.getState().map.flyToField(npc.homeFieldId);
  });
  await page.waitForTimeout(2500);
  await shot('5-neighbours');

  // A second player on the same world (once the state has farms): this browser plays p2, beside p1.
  if (await page.evaluate(() => !!__of.getState().game.farms)) {
    await page.evaluate(() => __of.getState().setPanel(null));
    const two = await page.evaluate(async () => {
      const st = __of.getState();
      // Open a copy of the game with a second player on the host, and play it from this browser.
      const g = structuredClone(st.game);
      __ofsim.addPlayerFarm(g, 'p2');
      await st.openGame(g);
      __of.setState({ me: 'p2' });
      const live = () => __of.getState().game;
      const p1Before = JSON.stringify(live().farms.p1);
      const ctx = __ofsim.regionContext(st.region);
      const home = [...st.region.info.values()].filter((f) => f.ha > 3 && f.ha < 12 && !g.world.owners[f.id]).find((f) => !__ofsim.apply(structuredClone(g), 'p2', { type: 'startFarm', fieldId: f.id }, ctx));
      const started = await __smoke.send({ type: 'startFarm', fieldId: home.id });
      const taken = await __smoke.send({ type: 'buyField', fieldId: g.farms.p1.homeFieldId });
      const fence = await __smoke.send({ type: 'buildFence', fieldId: home.id });
      st.map.flyToField(g.farms.p1.homeFieldId);
      return { started, taken, fence, home: home.id, p1Same: JSON.stringify(live().farms.p1) === p1Before, owners: Object.values(live().world.owners).filter((x) => x === 'p2').length };
    });
    check('a second player starts a farm in the same world', two.started.ok && two.fence.ok && two.owners === 1, JSON.stringify(two));
    check("…and can't take the first player's home field", !two.taken.ok && /belongs to/.test(two.taken.msg), two.taken.msg);
    check("…and leaves the first player's farm alone", two.p1Same);
    await page.evaluate(() => __of.setState({ speed: 4 }));
    await page.waitForTimeout(2000);
    await page.evaluate(() => {
      __of.getState().endCelebration();
      __of.setState({ speed: 0 });
    });
    await page.waitForTimeout(300);
    check('the two-player session replays', (await page.evaluate(() => __ofreplay.check())) === true);
    await page.waitForTimeout(2000);
    await shot('6-second-player');
    await page.evaluate(() => __of.setState({ me: 'p1' }));
  }
} catch (e) {
  check('smoke run finished', false, String(e?.stack ?? e));
  await shot('error').catch(() => {});
}

for (const e of errors) console.log(`ERR  ${e}`);
if (ignored.size) console.log(`     ignored ${[...ignored.values()].reduce((a, b) => a + b, 0)} imagery/network errors, e.g. ${[...ignored.keys()].slice(0, 3).join(' | ')}`);
check('no console errors (imagery excepted)', errors.length === 0, `${errors.length}`);
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

#!/usr/bin/env node
// Browser smoke test (dev tool, not shipped). Drives a running `npm run dev` (it starts nothing
// itself) with Playwright's Chromium: starts a farm, sends a range of commands through the store's
// `send`, runs at Very fast, pauses, saves and loads through the Saves panel and the start screen,
// checks that the session replays (`__ofreplay.check()`), plays a second farm (p2) beside the
// first, collects console errors and takes screenshots. See docs/development.md ("Browser smoke test").
//
//   node scripts/smoke.mjs [outDir] [url]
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
// world/farm split), and `send` returning the toast it raised.
const HELPERS = `
  window.__smoke = {
    me: () => __of.getState().me ?? 'p1',
    farm: (g = __of.getState().game) => (g.farms ? g.farms[__smoke.me()] : g),
    world: (g = __of.getState().game) => (g.world ?? g),
    send(cmd) {
      const before = __of.getState().toasts.length;
      const ok = __of.getState().send(cmd);
      const t = __of.getState().toasts;
      return { ok, msg: ok ? null : (t[t.length - 1]?.msg ?? '?') };
    },
  };`;

try {
  await page.goto(url);
  await page.waitForFunction(() => window.__of?.getState().map && window.__of.getState().region && window.__ofsim && window.__ofreplay, null, { timeout: 60_000 });
  await page.evaluate(HELPERS);
  // Daylight all the time, so screenshots don't depend on the hour they are taken at.
  await page.evaluate(() => __of.setState({ dayNight: false }));
  // Fresh browser profile, so no autosave: start a new farm from the start screen.
  await page.getByRole('button', { name: /Start a new farm/ }).click();
  await page.waitForFunction(() => window.__of.getState().game);
  check('start screen opens a new game', true);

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
  // Use 2 neighbours (the start screen's default).
  const started = await page.evaluate(() => ({ home: __smoke.farm().homeFieldId, rivals: (__smoke.world().race ? 1 : 0), money: __smoke.farm().money }));
  check('startFarm through the UI', started.home === setup.home, JSON.stringify(started));
  await page.waitForTimeout(1500);
  await shot('1-started');

  // Commands, as the UI sends them.
  const out = await page.evaluate(() => {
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
    r.badPlace = S.send({ type: 'placeBuilding', building: 'farmhouse', fieldId: home, lon: x0 - 0.01, lat: y0 - 0.01, rotation: 0 });
    let spot = null;
    for (let i = 1; i < 12 && !spot; i++)
      for (let j = 1; j < 12 && !spot; j++) {
        const p = { building: 'farmhouse', fieldId: home, lon: x0 + ((x1 - x0) * i) / 12, lat: y0 + ((y1 - y0) * j) / 12, rotation: 0 };
        if (!ctx.placementError(__smoke.farm(), p)) spot = p;
      }
    r.goodPlace = spot ? S.send({ type: 'placeBuilding', ...spot }) : { ok: false, msg: 'no spot found' };

    r.loan = S.send({ type: 'takeLoan', amount: 400000 });
    // Nearby free fields to buy and lease.
    const c0 = [(x0 + x1) / 2, (y0 + y1) / 2];
    const owned = (id) => Object.values(__of.getState().game.farms ?? {}).some((f) => f.fields[id]) || __smoke.farm().fields[id] || (__of.getState().game.rivals ?? []).some((rv) => rv.fields[id]);
    const near = [...region.info.values()]
      .filter((f) => f.ha > 1 && f.ha < 6 && !owned(f.id))
      .map((f) => { const p = region.feature.get(f.id).geometry.coordinates[0][0]; return { id: f.id, d: Math.hypot(p[0] - c0[0], p[1] - c0[1]) }; })
      .sort((a, b) => a.d - b.d);
    r.buyId = near[0].id; r.leaseId = near[1].id;
    r.buy = S.send({ type: 'buyField', fieldId: r.buyId });
    r.buyAgain = S.send({ type: 'buyField', fieldId: r.buyId });
    r.lease = S.send({ type: 'leaseField', fieldId: r.leaseId });
    // A field a neighbour farms can't be bought.
    const rivalField = (() => {
      const g = __of.getState().game;
      if (g.farms) for (const f of Object.values(g.farms)) if (f.controller?.kind === 'npc') return Object.keys(f.fields)[0];
      return g.rivals?.[0] && Object.keys(g.rivals[0].fields)[0];
    })();
    r.buyRival = rivalField ? S.send({ type: 'buyField', fieldId: rivalField }) : { ok: false, msg: 'no neighbour' };
    r.fence = S.send({ type: 'buildFence', fieldId: r.buyId });
    r.learn = S.send({ type: 'learnNode', node: 'grazing' });
    r.buySheep = S.send({ type: 'buyAnimals', species: 'sheep', count: 12, location: { kind: 'field', id: r.buyId } });
    const herd = S.farm().herds[0];
    r.moveUnfenced = herd ? S.send({ type: 'moveHerd', herdId: herd.id, location: { kind: 'field', id: r.leaseId } }) : null;
    r.fenceHome = S.send({ type: 'buildFence', fieldId: home });
    r.moveHerd = herd ? S.send({ type: 'moveHerd', herdId: herd.id, location: { kind: 'field', id: home } }) : null;
    r.sellSheep = herd ? S.send({ type: 'sellAnimals', herdId: herd.id, count: 4 }) : null;
    r.buyTractor = S.send({ type: 'buyMachine', machine: 'tractorSmall' });
    r.buyPlow = S.send({ type: 'buyMachine', machine: 'plow' });
    r.ownJob = S.send({ type: 'startJob', fieldId: r.leaseId, kind: 'plow', contractor: false });
    r.contractorJob = S.send({ type: 'startJob', fieldId: r.buyId, kind: 'plow', contractor: true });
    r.sellEmpty = S.send({ type: 'sell', commodity: 'wheat', tonnes: 5 });
    r.repay = S.send({ type: 'repayLoan', amount: 100000 });
    r.barnBad = S.send({ type: 'placeBuilding', building: 'barn', fieldId: r.leaseId, lon: c0[0], lat: c0[1], rotation: 0 });
    const f = S.farm();
    r.after = { money: Math.round(f.money), loan: f.loan, fields: Object.keys(f.fields).length, herds: f.herds.map((h) => h.count), machines: f.machines.length, jobs: Object.keys(f.jobs).length, buildings: f.buildings.length };
    return r;
  });
  const want = {
    badPlace: false, goodPlace: true, loan: true, buy: true, buyAgain: false, lease: true, buyRival: false, fence: true, learn: true, buySheep: true,
    moveUnfenced: false, fenceHome: true, moveHerd: true, sellSheep: true, buyTractor: true, buyPlow: true, ownJob: true, contractorJob: true, sellEmpty: false, repay: true, barnBad: false,
  };
  for (const [k, ok] of Object.entries(want)) {
    const v = out[k];
    check(`command ${k} ${ok ? 'done' : 'refused'}`, v && v.ok === ok, v ? (v.msg ?? 'done') : 'missing');
  }
  console.log('     farm after commands', JSON.stringify(out.after));
  const toastShown = await page.locator('.toast.error').count();
  check('refusals show an error toast', toastShown > 0, `${toastShown} on screen`);
  await shot('2-commands');

  // Very fast for ten seconds, then pause.
  const h0 = await page.evaluate(() => __smoke.world().hour);
  // Learning a node, a new farm level and so on show a celebration card, which pauses the game.
  // Close each one as a player would, and carry on at Very fast.
  await page.waitForTimeout(300);
  await page.evaluate(() => __of.getState().endCelebration());
  await page.evaluate(() => __of.setState({ speed: 4 }));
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
  const h1 = await page.evaluate(() => __smoke.world().hour);
  check('clock ran at Very fast', h1 - h0 > 150, `${h1 - h0} game hours`);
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
  const more = await page.evaluate(() => __smoke.send({ type: 'sellAnimals', herdId: __smoke.farm().herds[0]?.id ?? 'x', count: 1 }));
  check('a command after loading', more.ok, more.msg ?? 'done');
  await page.evaluate(() => __of.setState({ speed: 4 }));
  await page.waitForTimeout(3000);
  await page.evaluate(() => __of.setState({ speed: 0 }));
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
    const two = await page.evaluate(() => {
      const st = __of.getState();
      const g = structuredClone(st.game);
      __ofsim.addPlayerFarm(g, 'p2');
      st.openGame(g);
      __of.setState({ me: 'p2' });
      const p1Before = JSON.stringify(g.farms.p1);
      const ctx = __ofsim.regionContext(st.region);
      const home = [...st.region.info.values()].filter((f) => f.ha > 3 && f.ha < 12 && !g.world.owners[f.id]).find((f) => !__ofsim.apply(structuredClone(g), 'p2', { type: 'startFarm', fieldId: f.id }, ctx));
      const started = __smoke.send({ type: 'startFarm', fieldId: home.id });
      const taken = __smoke.send({ type: 'buyField', fieldId: g.farms.p1.homeFieldId });
      const fence = __smoke.send({ type: 'buildFence', fieldId: home.id });
      st.map.flyToField(g.farms.p1.homeFieldId);
      return { started, taken, fence, home: home.id, p1Same: JSON.stringify(g.farms.p1) === p1Before, owners: Object.values(g.world.owners).filter((x) => x === 'p2').length };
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

#!/usr/bin/env node
// Performance probe (dev tool, not shipped). Drives a running `npm run dev` with headless Edge or
// Chromium (Playwright), opens a mature game in the largest region and measures, for a few
// scenarios (speed × zoom): frame times and long tasks, main-thread busy time, the host's updates
// (rate, bytes, time spent applying them) and how often the map's sources are rebuilt
// (`setData`, `setFeatureState`, style changes). Also times the start: page to start screen, and
// "new game" to a map that has drawn its fields. Compare runs on the same machine; see
// docs/development.md ("Performance probe").
//
//   node scripts/perf.mjs [outFile.json] [url]
//
// The first run ages a game ten years on the host (through the debug hook) and keeps it in
// PERF_GAME (default `perf-game.json` beside outFile), so later runs measure the same game.
// PERF_SECONDS sets each scenario's length (default 12), PERF_ONLY a pattern of scenarios to run,
// PERF_PROFILE=1 adds the functions with the most self time. Playwright is found as smoke.mjs finds it,
// or set PLAYWRIGHT_MODULE (playwright-core is enough); EDGE=1 uses the installed Microsoft Edge.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const outFile = process.argv[2] ?? 'perf-out.json';
const url = process.argv[3] ?? 'http://localhost:5173/';
const gameFile = process.env.PERF_GAME ?? path.join(path.dirname(outFile), 'perf-game.json');
const SECONDS = Number(process.env.PERF_SECONDS ?? 12);
const REGION = process.env.PERF_REGION ?? 'toroe-huse';
const PROFILE = !!process.env.PERF_PROFILE;
/** PERF_ONLY: a pattern; only scenarios whose name matches run. */
const ONLY = process.env.PERF_ONLY ? new RegExp(process.env.PERF_ONLY) : null;

/** The functions with the most self time in a CPU profile, in ms per second. */
function topSelf(profile, secs, n = 30) {
  const dt = new Map();
  const { samples, timeDeltas, nodes } = profile;
  const byId = new Map(nodes.map((x) => [x.id, x]));
  for (let i = 0; i < samples.length; i++) dt.set(samples[i], (dt.get(samples[i]) ?? 0) + (timeDeltas[i] ?? 0));
  const self = new Map();
  for (const [id, us] of dt) {
    const cf = byId.get(id).callFrame;
    if (/^\((idle|program|garbage collector)\)$/.test(cf.functionName) && cf.functionName !== '(garbage collector)') continue;
    const key = `${cf.functionName || '(anon)'} ${cf.url.replace(/^.*\/(src|node_modules)\//, '$1/').replace(/\?.*$/, '')}:${cf.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + us);
  }
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => `${(us / 1000 / secs).toFixed(1).padStart(6)} ${k}`);
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const globalRoot = (() => {
    try {
      return execSync('npm root -g').toString().trim();
    } catch {
      return '';
    }
  })();
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core', globalRoot && path.join(globalRoot, 'playwright')];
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

const { chromium } = loadPlaywright();
const browser = await chromium.launch({
  channel: process.env.EDGE ? 'msedge' : undefined,
  executablePath: process.env.CHROME,
  args: process.env.SWIFTSHADER ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : ['--ignore-gpu-blocklist', '--enable-gpu'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

// In-page probes: frames, long tasks, host updates and map calls, counted until `stop()`.
const PROBES = `
  window.__perf = {
    start() {
      const st = __of.getState(), mv = st.map, m = mv.map;
      const frames = [], long = [];
      let last = performance.now(), on = true;
      const f = (t) => { frames.push(t - last); last = t; if (on) requestAnimationFrame(f); };
      requestAnimationFrame((t) => { last = t; requestAnimationFrame(f); });
      let obs = null;
      try { obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); }); obs.observe({ type: 'longtask' }); } catch {}
      // Host updates: count, JSON size and the time spent applying them.
      const host = st.host;
      const upd = { n: 0, bytes: 0, maxBytes: 0, applyMs: 0 };
      const recv = host.receive;
      host.receive = function (msg) {
        const t0 = performance.now();
        const r = recv.call(this, msg);
        upd.applyMs += performance.now() - t0;
        if (msg.t === 'patch' || msg.t === 'full') { const b = JSON.stringify(msg).length; upd.n++; upd.bytes += b; upd.maxBytes = Math.max(upd.maxBytes, b); }
        return r;
      };
      // Map calls: setData per source (and features sent), feature-state, style changes.
      const calls = { setData: {}, features: {}, updateData: {}, featureState: 0, paint: 0, layout: 0, filter: 0 };
      const undo = [];
      const wrap = (obj, name, fn) => { const orig = obj[name]; obj[name] = function (...a) { fn(...a); return orig.apply(this, a); }; undo.push(() => { obj[name] = orig; }); };
      for (const id of Object.keys(m.style.sourceCaches ?? m.style.tileManagers ?? {})) {
        const src = m.getSource(id);
        if (!src || typeof src.setData !== 'function') continue;
        wrap(src, 'setData', (d) => { calls.setData[id] = (calls.setData[id] ?? 0) + 1; calls.features[id] = (calls.features[id] ?? 0) + (d?.features?.length ?? 0); });
        if (typeof src.updateData === 'function') wrap(src, 'updateData', () => { calls.updateData[id] = (calls.updateData[id] ?? 0) + 1; });
      }
      wrap(m, 'setFeatureState', () => calls.featureState++);
      wrap(m, 'setPaintProperty', () => calls.paint++);
      wrap(m, 'setLayoutProperty', () => calls.layout++);
      wrap(m, 'setFilter', () => calls.filter++);
      const t0 = performance.now();
      window.__perfStop = () => {
        on = false; obs?.disconnect(); host.receive = recv; for (const u of undo) u();
        const secs = (performance.now() - t0) / 1000;
        const s = [...frames].sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
        const per = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / secs).toFixed(1)]));
        return {
          seconds: +secs.toFixed(1),
          fps: +(frames.length / secs).toFixed(1), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), p99: +q(0.99).toFixed(1), maxMs: +(s.at(-1) ?? 0).toFixed(1),
          over33: frames.filter((x) => x > 33).length, longTasks: long.length, longTaskMs: Math.round(long.reduce((a, b) => a + b, 0)),
          updatesPerSec: +(upd.n / secs).toFixed(1), updateBytesPerSec: Math.round(upd.bytes / secs), updateMaxBytes: upd.maxBytes, applyMsPerSec: +(upd.applyMs / secs).toFixed(2),
          setDataPerSec: per(calls.setData), featuresPerSec: per(calls.features), updateDataPerSec: per(calls.updateData),
          featureStatePerSec: +(calls.featureState / secs).toFixed(1), paintPerSec: +(calls.paint / secs).toFixed(1), layoutPerSec: +(calls.layout / secs).toFixed(1),
        };
      };
    },
  };`;

const st = (fn, arg) => page.evaluate(fn, arg);
const result = { url, region: REGION, when: new Date().toISOString(), startup: {}, scenarios: {} };

try {
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => window.__of && window.__ofsim, null, { timeout: 60_000 });
  result.startup.pageToStore = Date.now() - t0;
  await page.evaluate(PROBES);
  const renderer = await st(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  result.renderer = renderer;
  console.log(`renderer: ${renderer}`);

  // Start: choose the region and open a new game, timing until the map has set up its layers.
  const m0 = await metrics();
  if (PROFILE) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    await cdp.send('Profiler.start');
  }
  const startMs = await st(async (region) => {
    const t = performance.now();
    __of.getState().chooseRegion(region);
    await __of.getState().newGame('cozy');
    const until = (pred) => new Promise((r) => { const f = () => (pred() ? r() : setTimeout(f, 10)); f(); });
    await until(() => __of.getState().map?.setupDone);
    const setup = performance.now() - t;
    await new Promise((r) => __of.getState().map.map.once('idle', r));
    return { newGameToSetup: Math.round(setup), newGameToIdle: Math.round(performance.now() - t) };
  }, REGION);
  const m1 = await metrics();
  if (PROFILE) result.startup.profile = topSelf((await cdp.send('Profiler.stop')).profile, 1, 40);
  Object.assign(result.startup, startMs, { mainThreadScriptMs: Math.round((m1.ScriptDuration - m0.ScriptDuration) * 1000), mainThreadTaskMs: Math.round((m1.TaskDuration - m0.TaskDuration) * 1000) });
  console.log('startup', result.startup);

  // The mature game: from the file, or aged now and kept for next time.
  let game = existsSync(gameFile) ? JSON.parse(readFileSync(gameFile, 'utf8')) : null;
  if (game && game.world.regionId !== REGION) game = null;
  if (!game) {
    console.log('ageing a game ten years (once)…');
    game = await st(async () => {
      const S = __of.getState(), sim = __ofsim, region = S.region, ctx = sim.regionContext(region);
      const send = (cmd) => S.send(cmd);
      const ids = [...region.info.values()].filter((f) => f.ha > 3 && f.ha < 12).map((f) => f.id);
      let home = null;
      for (const id of ids) if (!sim.apply(structuredClone(S.game), sim.PLAYER, { type: 'startFarm', fieldId: id }, ctx)) { home = id; break; }
      await send({ type: 'startFarm', fieldId: home, rivals: 4 });
      await S.debug((s, money, kit) => { kit.unlockAll(s.farms.p1); s.farms.p1.money = money; }, 5e7);
      // Nearby free fields: buy a dozen, fence and water one for a dairy herd.
      const g = () => __of.getState().game;
      const c = region.feature.get(home).geometry.coordinates[0][0];
      const free = (id) => !Object.values(g().farms).some((f) => f.fields[id]);
      const near = [...region.info.values()].filter((f) => f.ha > 1 && f.ha < 10 && free(f.id))
        .map((f) => { const p = region.feature.get(f.id).geometry.coordinates[0][0]; return { id: f.id, d: Math.hypot(p[0] - c[0], p[1] - c[1]) }; })
        .sort((a, b) => a.d - b.d).slice(0, 14);
      for (const f of near) await send({ type: 'buyField', fieldId: f.id });
      const pasture = near[0].id;
      await send({ type: 'buildFence', fieldId: pasture });
      const ring = region.feature.get(pasture).geometry.coordinates[0];
      const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
      for (const building of ['farmhouse', 'trough']) {
        const field = building === 'farmhouse' ? home : pasture;
        const r2 = region.feature.get(field).geometry.coordinates[0];
        const xx = r2.map((p) => p[0]), yy = r2.map((p) => p[1]);
        let done = false;
        for (let i = 1; i < 16 && !done; i++)
          for (let j = 1; j < 16 && !done; j++) {
            const p = { building, fieldId: field, lon: Math.min(...xx) + ((Math.max(...xx) - Math.min(...xx)) * i) / 16, lat: Math.min(...yy) + ((Math.max(...yy) - Math.min(...yy)) * j) / 16, rotation: 0 };
            if (!ctx.placementError(g().farms.p1, p)) { await send({ type: 'placeBuilding', ...p }); done = true; }
          }
      }
      void xs; void ys;
      await send({ type: 'buyAnimals', species: 'cow', count: 20, location: { kind: 'field', id: pasture } });
      await S.debug((s, _a, kit) => kit.tickHours(s, 24 * 365 * 10));
      return __of.getState().host.snapshot();
    });
    writeFileSync(gameFile, JSON.stringify(game));
  }
  await st(async (g) => {
    await __of.getState().openGame(g);
    const until = (pred) => new Promise((r) => { const f = () => (pred() ? r() : setTimeout(f, 10)); f(); });
    await until(() => __of.getState().game?.farms?.p1 && __of.getState().map?.setupDone);
    // Money for the jobs below, and contractor work on every field, so machines and strips are drawn.
    await __of.getState().debug((s) => { s.farms.p1.money = 5e7; });
  }, game);
  const sizes = await st(() => ({ stateBytes: JSON.stringify(__of.getState().game).length, years: Object.keys(__of.getState().game.farms.p1.stats?.years ?? {}).length }));
  result.game = sizes;
  console.log('game', sizes);

  /** Contractor work on the player's fields, whatever stage each is at. */
  const startWork = () =>
    st(async () => {
      const S = __of.getState();
      let n = 0;
      for (const id of Object.keys(S.game.farms.p1.fields)) {
        for (const kind of ['harvest', 'plow', 'cultivate', 'sow', 'spread', 'roll']) {
          const ok = await S.send({ type: 'startJob', fieldId: id, kind, contractor: true, crop: kind === 'sow' ? 'springBarley' : null });
          if (ok) { n++; break; }
        }
      }
      __of.getState().dismissAll();
      return n;
    });

  /** One scenario: speed (index into the speed list), zoom, day/night, for SECONDS; `mouse` sweeps the pointer over the map. */
  async function scenario(name, { speed, zoom, dayNight, mouse = false, placing = null, panel = null, field = false }) {
    if (ONLY && !ONLY.test(name)) return;
    const jobs = await startWork();
    await st(({ zoom, dayNight }) => {
      const S = __of.getState();
      __of.setState({ dayNight });
      const home = S.game.farms.p1.homeFieldId;
      const c = S.region.feature.get(home).geometry.coordinates[0][0];
      S.map.map.jumpTo({ center: c, zoom });
    }, { zoom, dayNight });
    await page.waitForTimeout(800);
    await st((speed) => __of.setState({ speed }), speed);
    await page.waitForTimeout(500);
    const m0 = await metrics();
    if (PROFILE) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
      await cdp.send('Profiler.start');
    }
    await st(() => __perf.start());
    if (placing) await st((type) => __of.getState().setPlacing({ type, rotation: 0 }), placing);
    // A panel open, or the home field selected (its pane shows), while the clock runs.
    if (panel) await st((p) => __of.getState().setPanel(p), panel);
    if (field) await st(() => __of.getState().selectField(__of.getState().game.farms.p1.homeFieldId, true));
    // Celebration cards pause the game; close them as a player would.
    const end = Date.now() + SECONDS * 1000;
    let step = 0;
    while (Date.now() < end) {
      if (mouse) {
        // A slow figure of eight over the middle of the map, as a player looking around would move.
        for (let i = 0; i < 30; i++, step++) {
          const t = step / 40;
          await page.mouse.move(700 + 380 * Math.sin(t), 450 + 220 * Math.sin(2 * t));
          await page.waitForTimeout(16);
        }
      } else await page.waitForTimeout(500);
      await st(() => { if (__of.getState().celebration) __of.getState().endCelebration(); });
    }
    if (placing) await st(() => __of.getState().setPlacing(null));
    if (panel) await st(() => __of.setState({ panel: null }));
    if (field) await st(() => __of.getState().selectField(null));
    const r = await st(() => __perfStop());
    const m1 = await metrics();
    if (PROFILE) r.profile = topSelf((await cdp.send('Profiler.stop')).profile, r.seconds);
    const secs = r.seconds;
    r.mainScriptMsPerSec = Math.round(((m1.ScriptDuration - m0.ScriptDuration) * 1000) / secs);
    r.mainTaskMsPerSec = Math.round(((m1.TaskDuration - m0.TaskDuration) * 1000) / secs);
    r.jobsStarted = jobs;
    await st(() => __of.setState({ speed: 0 }));
    result.scenarios[name] = r;
    console.log(name, JSON.stringify(r));
  }

  await scenario('normal-z15', { speed: 2, zoom: 15, dayNight: true });
  await scenario('fast-z15', { speed: 3, zoom: 15, dayNight: true });
  await scenario('fast-z13', { speed: 3, zoom: 13, dayNight: true });
  await scenario('fast-z17', { speed: 3, zoom: 17, dayNight: true });
  await scenario('veryfast-z15', { speed: 4, zoom: 15, dayNight: true });
  await scenario('hover-normal-z16', { speed: 2, zoom: 16, dayNight: false, mouse: true });
  for (const p of ['plan', 'finance', 'stats', 'rivals', 'fields', 'log', 'market']) await scenario(`panel-${p}-fast`, { speed: 3, zoom: 15, dayNight: false, panel: p });
  await scenario('field-pane-fast', { speed: 3, zoom: 15, dayNight: false, field: true });
  await scenario('place-house-z16', { speed: 0, zoom: 16, dayNight: false, mouse: true, placing: 'farmhouse' });
} finally {
  result.errors = errors;
  writeFileSync(outFile, JSON.stringify(result, null, 2));
  console.log(`wrote ${outFile}${errors.length ? ` (${errors.length} page errors)` : ''}`);
  await browser.close();
}

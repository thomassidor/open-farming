#!/usr/bin/env node
// Builds the game and puts it live with sitekeeper's `hostctl deploy` (github.com/thomassidor/sitekeeper),
// which runs Thomas's server, DNS and Caddy config.
//   npm run deploy                  build, upload the changed files as a new release, switch to it
//   npm run deploy -- --no-build    upload the dist/ that is already there
//   npm run deploy -- --no-news     deploy without a new What's new entry (nothing a player would notice)
//   npm run deploy -- --rollback    switch back to the release before the live one
// Finds hostctl through SITEKEEPER (the sitekeeper checkout) in the environment or .env, then a
// sitekeeper checkout next to this one, then `hostctl` on PATH (npm link in sitekeeper).
// See docs/development.md#deploying.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SITE = 'barleybay.net';

const args = new Set(process.argv.slice(2));
try { process.loadEnvFile('.env'); } catch { /* no .env: the environment alone */ }

function fail(msg) {
  console.error(`deploy: ${msg}`);
  process.exit(1);
}

/** Runs sitekeeper's hostctl with the given arguments; stops the deploy if it fails. */
function hostctl(...a) {
  const script = join(resolve(process.env.SITEKEEPER || '../sitekeeper'), 'bin', 'hostctl');
  const r = existsSync(script)
    ? spawnSync(process.execPath, [script, ...a], { stdio: 'inherit' })
    : spawnSync('hostctl', a, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.error || r.status === null) fail(`could not run hostctl (${r.error?.message ?? 'killed'}). Set SITEKEEPER to the sitekeeper checkout in .env, or run npm link there.`);
  if (r.status !== 0) fail(`hostctl ${a[0]} failed (see above).`);
}

if (args.has('--rollback')) {
  hostctl('rollback', SITE);
  process.exit(0);
}

// What the last deploy recorded (src/save/released.json): the save version and the commit that went live.
const releasedFile = 'src/save/released.json';
const released = JSON.parse(readFileSync(releasedFile, 'utf8'));
const git = (...a) => spawnSync('git', a, { encoding: 'utf8' });

// Every release gets a What's new entry (src/app/changelog.ts): refuse if the game changed since the
// last release and the changelog didn't. See docs/development.md#deploying.
if (released.commit && !args.has('--no-news')) {
  const changed = (...paths) => git('diff', '--quiet', released.commit, '--', ...paths).status !== 0;
  if (changed('src', ':!src/save/released.json') && !changed('src/app/changelog.ts')) {
    fail(`the game changed since the last release (${released.commit.slice(0, 7)}) but What's new didn't. Add an entry to src/app/changelog.ts, brief bullets from "git log ${released.commit.slice(0, 7)}..HEAD", or pass --no-news.`);
  }
}
const newsDate = readFileSync('src/app/changelog.ts', 'utf8').match(/date: '([\d-]+)'/)?.[1];
const today = new Date().toISOString().slice(0, 10);
if (!args.has('--no-news') && newsDate !== today) console.warn(`deploy: the newest What's new entry is dated ${newsDate}, not today (${today}).`);
if (git('status', '--porcelain').stdout.trim()) console.warn('deploy: there are uncommitted changes; they go live, but the release is recorded as the last commit.');

if (!args.has('--no-build')) {
  if (!process.env.VITE_DATAFORSYNINGEN_TOKEN) console.warn('deploy: VITE_DATAFORSYNINGEN_TOKEN is empty, so players must enter their own imagery token.');
  if (spawnSync('npm run build', { stdio: 'inherit', shell: true }).status !== 0) fail('the build failed.');
}
if (!existsSync('dist/index.html')) fail('there is no dist/ to upload; run without --no-build.');

// Uploads only the changed files, checks every file on the server, then switches in one step.
hostctl('deploy', SITE, '--dir', 'dist');

// Record what went live: the save version (a test keeps it from going up more than once before the
// next release) and the commit (the next deploy's What's new covers what came after it).
const saveVersion = Number(readFileSync('src/sim/state.ts', 'utf8').match(/export const SAVE_VERSION = (\d+);/)?.[1]);
const commit = git('rev-parse', 'HEAD').stdout.trim();
writeFileSync(releasedFile, `${JSON.stringify({ saveVersion, commit }, null, 2)}\n`);
console.log(`deploy: recorded save version ${saveVersion} and commit ${commit.slice(0, 7)}; commit ${releasedFile}.`);

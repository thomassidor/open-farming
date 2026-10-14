#!/usr/bin/env node
// Builds the game and puts it live on the Hetzner VPS (set up by deploy/cloud-init.yaml) over SSH.
//   npm run deploy                  build, upload a new release, switch to it
//   npm run deploy -- --no-build    upload the dist/ that is already there
//   npm run deploy -- --no-news     deploy without a new What's new entry (nothing a player would notice)
//   npm run deploy -- --rollback    switch back to the release before the live one
// Reads DEPLOY_HOST (the server's IP or name), optionally DEPLOY_SITE (the address Caddy serves,
// by default <ip-with-dashes>.sslip.io) and DEPLOY_REDIRECT (comma-separated addresses, such as
// www.<domain>, that redirect to the site) from the environment or .env. See docs/development.md#deploying.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const ROOT = '/srv/homefield';
const KEEP = 5;
const SSH = ['-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes'];

const args = new Set(process.argv.slice(2));
try { process.loadEnvFile('.env'); } catch { /* no .env: the environment alone */ }

const host = process.env.DEPLOY_HOST;
if (!host) fail('set DEPLOY_HOST (the server\'s IP) in .env or the environment.');
const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host);
const site = process.env.DEPLOY_SITE || (isIp ? `${host.replaceAll('.', '-')}.sslip.io` : host);
const redirects = (process.env.DEPLOY_REDIRECT ?? '').split(',').map((a) => a.trim()).filter(Boolean);
const target = `deploy@${host}`;

function fail(msg) {
  console.error(`deploy: ${msg}`);
  process.exit(1);
}

/** Runs a shell script on the server as the deploy user, with `input` on its stdin. */
function remote(script, input) {
  const r = spawnSync('ssh', [...SSH, target, script], {
    input,
    stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
  });
  if (r.status !== 0) fail(`the step on the server failed (${r.error?.message ?? `exit ${r.status}`}).`);
}

/** Resolves with the exit code of a child process. */
const exited = (child) => new Promise((resolve) => child.on('close', resolve));

/** Streams dist/ into a new release directory on the server; relative paths keep Git Bash's tar from reading C: as a host. */
async function upload(release) {
  const tar = spawn('tar', ['-czf', '-', '-C', 'dist', '.'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ssh = spawn('ssh', [...SSH, target, `set -e; mkdir -p ${ROOT}/releases/${release}; tar -xzf - -C ${ROOT}/releases/${release}`], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  tar.stdout.pipe(ssh.stdin);
  const [tarCode, sshCode] = await Promise.all([exited(tar), exited(ssh)]);
  if (tarCode !== 0 || sshCode !== 0) fail('the upload failed.');
}

/** Points `current` at a release in one rename, so a visitor never sees half of one. */
const switchTo = (release) => `ln -sfn "releases/${release}" current.new && mv -T current.new current`;

if (args.has('--rollback')) {
  remote(`set -e; cd ${ROOT}
cur=$(basename "$(readlink current)")
prev=$(ls -1 releases | sort | grep -B1 -x "$cur" | head -n 1)
if [ -z "$prev" ] || [ "$prev" = "$cur" ]; then echo "deploy: no release before $cur" >&2; exit 1; fi
${switchTo('$prev')}
echo "deploy: rolled back from $cur to $prev"`);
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

const release = new Date().toISOString().replace(/[:.]/g, '-');
console.log(`deploy: uploading release ${release} to ${host}`);
await upload(release);

// Each redirect address gets its own certificate and sends visitors on to the same path on the site.
const redirectBlocks = redirects.map((a) => `\n${a} {\n\tredir https://${site}{uri} permanent\n}\n`).join('');
const caddyfile = readFileSync('deploy/Caddyfile', 'utf8').replace(/\r/g, '').replaceAll('{$SITE_ADDRESS}', site) + redirectBlocks;
remote(`set -e; cd ${ROOT}
cat > Caddyfile.new
if ! out=$(caddy validate --adapter caddyfile --config Caddyfile.new 2>&1); then echo "$out" | tail -n 20 >&2; exit 1; fi
mv Caddyfile.new Caddyfile
${switchTo(release)}
sudo -n systemctl reload caddy
ls -1 releases | sort | head -n -${KEEP} | while read -r old; do rm -rf "releases/$old"; done`, caddyfile);

console.log(`deploy: live at https://${site}/`);

// Record what went live: the save version (a test keeps it from going up more than once before the
// next release) and the commit (the next deploy's What's new covers what came after it).
const saveVersion = Number(readFileSync('src/sim/state.ts', 'utf8').match(/export const SAVE_VERSION = (\d+);/)?.[1]);
const commit = git('rev-parse', 'HEAD').stdout.trim();
writeFileSync(releasedFile, `${JSON.stringify({ saveVersion, commit }, null, 2)}\n`);
console.log(`deploy: recorded save version ${saveVersion} and commit ${commit.slice(0, 7)}; commit ${releasedFile}.`);

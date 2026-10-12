#!/usr/bin/env node
// Builds the game and puts it live on the Hetzner VPS (set up by deploy/cloud-init.yaml) over SSH.
//   npm run deploy                  build, upload a new release, switch to it
//   npm run deploy -- --no-build    upload the dist/ that is already there
//   npm run deploy -- --rollback    switch back to the release before the live one
// Reads DEPLOY_HOST (the server's IP or name) and optionally DEPLOY_SITE (the address Caddy serves,
// by default <ip-with-dashes>.sslip.io) from the environment or .env. See docs/development.md#deploying.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const ROOT = '/srv/homefield';
const KEEP = 5;
const SSH = ['-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes'];

const args = new Set(process.argv.slice(2));
try { process.loadEnvFile('.env'); } catch { /* no .env: the environment alone */ }

const host = process.env.DEPLOY_HOST;
if (!host) fail('set DEPLOY_HOST (the server\'s IP) in .env or the environment.');
const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host);
const site = process.env.DEPLOY_SITE || (isIp ? `${host.replaceAll('.', '-')}.sslip.io` : host);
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

if (!args.has('--no-build')) {
  if (!process.env.VITE_DATAFORSYNINGEN_TOKEN) console.warn('deploy: VITE_DATAFORSYNINGEN_TOKEN is empty, so players must enter their own imagery token.');
  if (spawnSync('npm run build', { stdio: 'inherit', shell: true }).status !== 0) fail('the build failed.');
}
if (!existsSync('dist/index.html')) fail('there is no dist/ to upload; run without --no-build.');

const release = new Date().toISOString().replace(/[:.]/g, '-');
console.log(`deploy: uploading release ${release} to ${host}`);
await upload(release);

const caddyfile = readFileSync('deploy/Caddyfile', 'utf8').replace(/\r/g, '').replaceAll('{$SITE_ADDRESS}', site);
remote(`set -e; cd ${ROOT}
cat > Caddyfile.new
if ! out=$(caddy validate --adapter caddyfile --config Caddyfile.new 2>&1); then echo "$out" | tail -n 20 >&2; exit 1; fi
mv Caddyfile.new Caddyfile
${switchTo(release)}
sudo -n systemctl reload caddy
ls -1 releases | sort | head -n -${KEEP} | while read -r old; do rm -rf "releases/$old"; done`, caddyfile);

console.log(`deploy: live at https://${site}/`);

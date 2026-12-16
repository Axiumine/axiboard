// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an installed app reads to update itself (scripts/check-update-feed.mjs): a release whose feed names a file that
// is not there, or another content of it, stops at its build and not on people's computers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const yaml = require('js-yaml');
const pkg = require('../package.json');

const load = () => import('../scripts/check-update-feed.mjs');
const VERSION = '1.2.3';
const MAC = ['Axiboard-1.2.3-arm64.zip', 'Axiboard-1.2.3-x64.zip', 'Axiboard-1.2.3-arm64.dmg'];

/** A dist folder with a feed of `names`, each a file of its own; `change` edits the feed before it is written. */
function dist(t, feed, names, change = (info) => info) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'update-feed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = names.map((url) => {
    fs.writeFileSync(path.join(dir, url), `content of ${url}`);
    return { url, size: `content of ${url}`.length, sha512: createHash('sha512').update(`content of ${url}`).digest('base64') };
  });
  fs.writeFileSync(path.join(dir, feed), yaml.dump(change({ version: VERSION, files })));
  return dir;
}
const problems = async (dir) => (await load()).feedProblems(dir, VERSION);

test('a feed that names every file an app of its system installs is fine', async (t) => {
  assert.deepEqual(await problems(dist(t, 'latest-mac.yml', MAC)), []);
  assert.deepEqual(await problems(dist(t, 'latest.yml', ['Axiboard-1.2.3.exe', 'Axiboard-1.2.3-x64.exe', 'Axiboard-1.2.3-arm64.exe'])), []);
  assert.deepEqual(await problems(dist(t, 'latest-linux.yml', ['Axiboard-1.2.3-x86_64.AppImage', 'Axiboard-1.2.3-amd64.deb', 'axiboard-1.2.3.pacman'])), []);
});

test('it says what is wrong: another version, a file that is missing or changed, a kind that is not there', async (t) => {
  assert.deepEqual(await problems(dist(t, 'latest-mac.yml', MAC, (info) => ({ ...info, version: '1.2.2' }))), ['latest-mac.yml is of version 1.2.2, not 1.2.3']);
  const gone = dist(t, 'latest-mac.yml', MAC);
  fs.rmSync(path.join(gone, MAC[0]));
  fs.writeFileSync(path.join(gone, MAC[1]), 'signed again after the feed was written');
  assert.deepEqual(await problems(gone), [`latest-mac.yml names ${MAC[0]}, which is not there`, `${MAC[1]} is not the file latest-mac.yml describes (its SHA-512 differs)`]);
  assert.deepEqual(await problems(dist(t, 'latest-mac.yml', MAC.slice(1))), ['latest-mac.yml has no -arm64.zip']);
  assert.deepEqual(await problems(dist(t, 'latest-freebsd.yml', [])), ['latest-freebsd.yml is the feed of no system the app is built for']);
});

test('a build without a feed is one no installed app would find', async (t) => {
  const dir = dist(t, 'latest.yml', []);
  fs.rmSync(path.join(dir, 'latest.yml'));
  assert.deepEqual(await problems(dir), [`no latest*.yml in ${dir}: installed apps would not find this version`]);
});

test('the command reports each problem to GitHub Actions and fails, or names the feeds it checked', async (t) => {
  const { main } = await load();
  const lines = [];
  const write = (line) => lines.push(line);
  assert.equal(await main([dist(t, 'latest-mac.yml', MAC)], { write, version: VERSION }), 0);
  assert.deepEqual(lines.splice(0), ['latest-mac.yml: the files are those it describes\n']);
  assert.equal(await main([dist(t, 'latest-mac.yml', MAC.slice(1))], { write, version: VERSION }), 1);
  assert.deepEqual(lines.splice(0), ['::error::latest-mac.yml has no -arm64.zip\n']);
  assert.equal(await main([], { write, cwd: path.dirname(dist(t, 'latest.yml', [])) }), 1, 'dist, at the package\'s version');
});

test('run as a command, its exit status says it', (t) => {
  const { status, stdout } = spawnSync(process.execPath, [path.join(__dirname, '../scripts/check-update-feed.mjs'), dist(t, 'latest-mac.yml', MAC)], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.equal(stdout, `::error::latest-mac.yml is of version ${VERSION}, not ${pkg.version}\n`);
});

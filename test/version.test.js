// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/version.mjs: the one version that Axiboard, Axiboard Server, Axiboard Mobile and Axiboard Remote carry.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadScript, put, read, tempDir } = require('../testing/gate-fixtures');

const REPO = path.resolve(__dirname, '..');
const load = () => loadScript('version.mjs');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** A root with every file that carries a version, all at 1.2.3. */
function repository(t) {
  const root = tempDir(t);
  for (const folder of ['', 'server/', 'companion/', 'companion/desktop/']) {
    put(root, `${folder}package.json`, json({ name: 'x', version: '1.2.3', dependencies: { a: '1.2.3' } }));
    put(root, `${folder}package-lock.json`, json({ name: 'x', version: '1.2.3', packages: { '': { version: '1.2.3' }, 'node_modules/a': { version: '1.2.3' } } }));
  }
  put(root, 'companion/app.json', json({ expo: { name: 'X', version: '1.2.3' } }));
  return root;
}

function run(main, argv, root) {
  const out = [];
  const err = [];
  const status = main(argv, { root, out: (line) => out.push(line), err: (line) => err.push(line) });
  return { status, out, err };
}

test('every file of this repository carries one version', async () => {
  const { checkVersion } = await load();
  assert.equal(checkVersion(), JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version);
});

test('setting the version writes it in the nine files, and nowhere else in them', async (t) => {
  const { FILES, main } = await load();
  const root = repository(t);
  assert.deepEqual(run(main, ['1.3.0'], root), { status: 0, out: ['1.3.0'], err: [] });
  assert.equal(FILES.length, 9);
  for (const [file] of FILES) assert.match(read(root, file), /"version": "1\.3\.0"/, file);
  const lock = JSON.parse(read(root, 'companion/package-lock.json'));
  assert.deepEqual([lock.version, lock.packages[''].version, lock.packages['node_modules/a'].version], ['1.3.0', '1.3.0', '1.2.3']);
  assert.equal(JSON.parse(read(root, 'package.json')).dependencies.a, '1.2.3');
  const app = /** @type {{ expo: { version: string } }} */ (JSON.parse(read(root, 'companion/app.json')));
  assert.equal(app.expo.version, '1.3.0');
});

test('setting the version this repository has leaves its files as they are, byte for byte', async (t) => {
  const { FILES, checkVersion, setVersion } = await load();
  const root = tempDir(t);
  for (const [file] of FILES) put(root, file, fs.readFileSync(path.join(REPO, file), 'utf8'));
  setVersion(checkVersion(), root);
  for (const [file] of FILES) assert.equal(read(root, file), fs.readFileSync(path.join(REPO, file), 'utf8'), file);
});

test("the check says which files have another version, a lock file's own entry included", async (t) => {
  const { main } = await load();
  const root = repository(t);
  assert.deepEqual(run(main, ['--check'], root), { status: 0, out: ['1.2.3'], err: [] });
  put(root, 'companion/app.json', json({ expo: { version: '1.2.2' } }));
  put(root, 'companion/desktop/package-lock.json', json({ version: '1.2.3', packages: { '': { version: '1.0.0' } } }));
  assert.deepEqual(run(main, ['--check'], root), {
    status: 1,
    out: [],
    err: ['package.json has 1.2.3, but companion/app.json has 1.2.2, companion/desktop/package-lock.json has 1.0.0: run npm run version:set -- 1.2.3'],
  });
});

test('what is not a version is refused, and nothing is written', async (t) => {
  const { main } = await load();
  const root = repository(t);
  for (const wrong of ['v1.3.0', '1.3', '1.3.0-test.1']) {
    assert.deepEqual(run(main, [wrong], root), { status: 1, out: [], err: [`"${wrong}" is not MAJOR.MINOR.PATCH`] });
  }
  assert.match(read(root, 'package.json'), /"version": "1\.2\.3"/);
  for (const argv of [[], ['1.3.0', '1.4.0'], ['']]) assert.equal(run(main, argv, root).status, 2);
});

test('the command line prints the version of the repository, or the usage', () => {
  const cli = (...argv) => spawnSync(process.execPath, [path.join(REPO, 'scripts/version.mjs'), ...argv], { encoding: 'utf8' });
  const check = cli('--check');
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /^\d+\.\d+\.\d+\n$/);
  const usage = cli();
  assert.equal(usage.status, 2);
  assert.equal(usage.stderr, 'usage: node scripts/version.mjs <MAJOR.MINOR.PATCH> | --check\n');
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/env-files.ts: the .env files of a folder, in a walk that has a limit.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { listEnvFiles, ENV_SKIP_DIRS } = require(srcPaths.file('env-files'));

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-env-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const put = (root, rel, text = 'A=1\n') => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

test('something that is not a folder has none', (t) => {
  const root = folder(t);
  put(root, 'a-file', 'x');
  assert.deepEqual(listEnvFiles(5), []);
  assert.deepEqual(listEnvFiles('   '), []);
  assert.deepEqual(listEnvFiles(path.join(root, 'missing')), []);
  assert.deepEqual(listEnvFiles(path.join(root, 'a-file')), []);
});

test('.env and .env.* are found, sorted, and what is not one, hidden, a dependency folder or a link is left out', { skip: process.platform === 'win32' }, (t) => {
  const root = folder(t);
  for (const rel of ['.env', '.env.local', 'app/.env.production', 'app/environment.txt', 'app/.envrc', '.hidden/.env', 'node_modules/x/.env', '.git/.env', 'vendor/.env']) put(root, rel);
  fs.symlinkSync(path.join(root, '.env'), path.join(root, 'link.env'));
  fs.symlinkSync(path.join(root, 'app'), path.join(root, '.env.folder-link'));
  fs.mkdirSync(path.join(root, 'app', '.env.dir'));
  assert.deepEqual(listEnvFiles(root), ['.env', '.env.local', path.join('app', '.env.production')]);
  assert.deepEqual([...ENV_SKIP_DIRS].sort(), ['.git', '.hg', '.venv', 'node_modules', 'vendor', 'venv']);
});

test('a big file under the name, and one that goes away or cannot be looked at, are left out', (t) => {
  const root = folder(t);
  put(root, '.env', 'ok');
  put(root, '.env.big', 'x'.repeat(1024 * 1024 + 1));
  put(root, '.env.gone', 'x');
  const stat = fs.statSync;
  t.mock.method(fs, 'statSync', (target, ...rest) => {
    if (String(target).endsWith('.env.gone')) throw new Error('ENOENT');
    return stat.call(fs, target, ...rest);
  });
  assert.deepEqual(listEnvFiles(root), ['.env']);
});

test('a folder that cannot be read is passed over, and the others are still read', { skip: process.platform === 'win32' }, (t) => {
  const root = folder(t);
  put(root, 'locked/.env');
  put(root, 'open/.env');
  const read = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (target, ...rest) => {
    if (String(target) === path.join(root, 'locked')) throw new Error('EACCES');
    return read.call(fs, target, ...rest);
  });
  assert.deepEqual(listEnvFiles(root), [path.join('open', '.env')]);
});

test('the walk stops at 6 levels down', (t) => {
  const root = folder(t);
  const levels = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  for (let n = 1; n <= levels.length; n += 1) put(root, path.join(...levels.slice(0, n), '.env'));
  const found = listEnvFiles(root);
  assert.equal(found.length, 6, 'the root has none; the folders down to 6 levels have one each');
  assert.equal(found.at(-1), path.join(...levels.slice(0, 6), '.env'));
  assert.equal(found.includes(path.join(...levels.slice(0, 7), '.env')), false);
});

test('the walk reads no more than 2000 folders, the top one first', (t) => {
  const root = folder(t);
  put(root, '.env');
  for (let n = 0; n < 2100; n += 1) fs.mkdirSync(path.join(root, `d${String(n).padStart(4, '0')}`));
  for (let n = 0; n < 1998; n += 1) put(root, path.join(`d${String(n).padStart(4, '0')}`, '.env'));
  const read = fs.readdirSync;
  let reads = 0;
  t.mock.method(fs, 'readdirSync', (target, ...rest) => {
    reads += 1;
    return read.call(fs, target, ...rest);
  });
  const found = listEnvFiles(root);
  assert.equal(reads, 2000);
  assert.equal(found.includes('.env'), true, 'the top folder is read first');
  assert.equal(found.length <= 1999, true);
});

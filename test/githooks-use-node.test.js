// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// .githooks/use-node: the hooks find a Node that engines.node accepts, with or without a version manager.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { put, tempDir } = require('../testing/gate-fixtures');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', '.githooks', 'use-node'), 'utf8');
const GOOD = '#!/bin/sh\nexit 0\n';
const BAD = '#!/bin/sh\nexit 1\n';

/** A repository root holding the script, a home folder and a PATH folder; `node` stubs say yes (0) or no (1). */
function setup(t) {
  const root = tempDir(t);
  put(root, '.githooks/use-node', SCRIPT);
  const home = path.join(root, 'home');
  const bin = path.join(root, 'path');
  fs.mkdirSync(home);
  fs.mkdirSync(bin);
  return { root, home, bin };
}

/** Sources the script the way the hooks do, then reports the PATH, the variable and the function it must not leave. */
function source({ root, home, bin }, extra = {}) {
  const probe = 'printf \'%s|%s|%s\' "$PATH" "${axiboard_bin-unset}" "$(command -v axiboard_node_ok || echo gone)"';
  const out = execFileSync('/bin/sh', ['-c', `. ./.githooks/use-node; ${probe}`], {
    cwd: root,
    env: { HOME: home, PATH: bin, ...extra },
    encoding: 'utf8',
  });
  const [after, variable, fn] = out.split('|');
  return { path: after, variable, fn };
}

test('a Node on the PATH that engines.node accepts is left as it is', (t) => {
  const s = setup(t);
  put(s.bin, 'node', GOOD, 0o755);
  put(s.home, '.nvm/versions/node/v24.23.0/bin/node', GOOD, 0o755);
  assert.deepEqual(source(s), { path: s.bin, variable: 'unset', fn: 'gone' });
});

const LAYOUTS = [
  ['nvm', '.nvm/versions/node/v24.23.0/bin'],
  ['fnm on Linux', '.local/share/fnm/node-versions/v24.23.0/installation/bin'],
  ['fnm on macOS', 'Library/Application Support/fnm/node-versions/v24.23.0/installation/bin'],
  ['fnm in the home folder', '.fnm/node-versions/v24.23.0/installation/bin'],
  ['Volta', '.volta/tools/image/node/24.23.0/bin'],
  ['asdf', '.asdf/installs/nodejs/24.23.0/bin'],
  ['mise', '.local/share/mise/installs/node/24.23.0/bin'],
  ['nodenv', '.nodenv/versions/24.23.0/bin'],
];

for (const [name, dir] of LAYOUTS) {
  test(`${name}: a Node it installed comes first on the PATH, ahead of one that does not fit`, (t) => {
    const s = setup(t);
    put(s.bin, 'node', BAD, 0o755);
    put(s.home, path.join(dir, 'node'), GOOD, 0o755);
    assert.deepEqual(source(s), { path: `${path.join(s.home, dir)}:${s.bin}`, variable: 'unset', fn: 'gone' });
  });
}

test('with no Node on the PATH, the folder a version manager names in its variable is searched', (t) => {
  const s = setup(t);
  const volta = path.join(s.root, 'elsewhere');
  put(volta, 'tools/image/node/24.23.0/bin/node', GOOD, 0o755);
  const found = source(s, { VOLTA_HOME: volta });
  assert.equal(found.path, `${path.join(volta, 'tools/image/node/24.23.0/bin')}:${s.bin}`);
});

test('when no Node fits, the PATH is unchanged and sourcing still succeeds', (t) => {
  const s = setup(t);
  put(s.bin, 'node', BAD, 0o755);
  put(s.home, '.nvm/versions/node/v22.22.1/bin/node', BAD, 0o755);
  assert.deepEqual(source(s), { path: s.bin, variable: 'unset', fn: 'gone' });
});

test('an old version beside a good one in the same folder is skipped', (t) => {
  const s = setup(t);
  put(s.home, '.nvm/versions/node/v22.22.1/bin/node', BAD, 0o755);
  put(s.home, '.nvm/versions/node/v24.23.0/bin/node', GOOD, 0o755);
  assert.equal(source(s).path, `${path.join(s.home, '.nvm/versions/node/v24.23.0/bin')}:${s.bin}`);
});

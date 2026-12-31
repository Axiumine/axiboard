// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const electronBin = require('electron');

// db.js opens its database at require() time, under Electron's ABI: each start is a process of its own.
function start(dataDir, code = '', key = 'global') {
  const r = spawnSync(
    electronBin,
    [
      '-e',
      `
    const db = require(${JSON.stringify(srcPaths.file('db.js'))});
    ${code}
    console.log(JSON.stringify(db.getSetting(${JSON.stringify(key)})));
  `,
    ],
    {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dataDir },
      encoding: 'utf8',
    },
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

function inTempDir(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-fresh-'));
  try {
    run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('a new install starts Claude in bypass mode, and a later choice stays', () =>
  inTempDir((dir) => {
    assert.deepEqual(start(dir), { permissionMode: 'bypassPermissions' });
    start(dir, `db.setSetting('global', { permissionMode: null });`);
    assert.deepEqual(start(dir), { permissionMode: null });
  }));

test('only a new install is to see every one of the first steps, until they are closed', () =>
  inTempDir((dir) => {
    assert.equal(start(dir, '', 'onboarding'), 'new');
    start(dir, `db.setSetting('onboarding', 'done');`);
    assert.equal(start(dir, '', 'onboarding'), 'done');
    start(dir, `db.deleteSetting('onboarding');`);
    assert.equal(start(dir, '', 'onboarding'), null);
  }));

test('an install from before is left as it was', () =>
  inTempDir((dir) => {
    start(dir, `db.deleteSetting('global');`);
    assert.equal(start(dir), null);
  }));

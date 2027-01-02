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
const claude = require(srcPaths.file('harnesses/claude'));
const { resolveEffectiveSettings } = require(srcPaths.file('resolve-effective-settings'));
const { SETTING_DEFAULTS } = require(srcPaths.file('src/main/app/setting-defaults'));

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

test('a new install saves no mode of its own: Claude starts as the user has it in Claude Code, and a later choice stays', () =>
  inTempDir((dir) => {
    assert.equal(start(dir), null);
    const args = claude.buildLaunchArgs({ sessionId: 'a', isNew: true, options: resolveEffectiveSettings(SETTING_DEFAULTS, start(dir) ?? {}) });
    assert.ok(!args.includes('--permission-mode') && !args.includes('--dangerously-skip-permissions'), args.join(' '));
    start(dir, `db.setSetting('global', { permissionMode: 'auto' });`);
    assert.deepEqual(start(dir), { permissionMode: 'auto' });
  }));

test('a new install has nothing to be told about the bypass; one from before is not taken for new', () =>
  inTempDir((dir) => {
    assert.equal(start(dir, '', 'bypassNotice'), 'done');
    start(dir, `db.deleteSetting('bypassNotice');`);
    assert.equal(start(dir, '', 'bypassNotice'), null);
  }));

// Whoever has Axiboard keeps the mode they have, chosen or not: an update never writes the settings of the app or of a
// folder. The rows are compared as they are in the file, so that one written again with the same meaning is seen too.
const ROWS = "db.database.prepare(\"SELECT key, value FROM settings WHERE key IN ('global', 'project:/a') ORDER BY key\").all()";
for (const [name, global] of [
  ['the bypass, as new installs up to 2.1.8 had it', '{ "permissionMode": "bypassPermissions",  "appTheme": "x" }'],
  ["Claude Code's own setting", '{"permissionMode": null}'],
  ['another mode', '{"permissionMode":"acceptEdits" }'],
  ['no mode', '{ }'],
  ['no settings at all', null],
]) {
  test(`an install from before keeps its mode through the starts of a new version: ${name}`, () =>
    inTempDir((dir) => {
      const folder = '{ "permissionMode": "plan" }';
      const kept = [...(global === null ? [] : [{ key: 'global', value: global }]), { key: 'project:/a', value: folder }];
      start(
        dir,
        `
        db.deleteSetting('global');
        db.deleteSetting('bypassNotice');
        const write = db.database.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
        for (const { key, value } of ${JSON.stringify(kept)}) write.run(key, value);
      `,
      );
      for (const time of ['first', 'second']) {
        start(dir, `require('node:assert/strict').deepEqual(${ROWS}, ${JSON.stringify(kept)}, 'the ${time} start');`);
      }
    }));
}

test('only a new install is to see every one of the first steps, until they are closed', () =>
  inTempDir((dir) => {
    assert.equal(start(dir, '', 'onboarding'), 'new');
    start(dir, `db.setSetting('onboarding', 'done');`);
    assert.equal(start(dir, '', 'onboarding'), 'done');
    start(dir, `db.deleteSetting('onboarding');`);
    assert.equal(start(dir, '', 'onboarding'), null);
  }));

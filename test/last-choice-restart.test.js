// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last permissions the user chose are in the app's database: once it is closed and opened again, as when Axiboard
// restarts, the next sessions still have them, and a folder with a mode of its own still keeps it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { file, underElectron } = require('../testing/electron-db');

test('the last choice and the mode of a folder are still there after a restart', () =>
  assert.doesNotReject(
    underElectron(`
    const { createSettingsPatcher } = require(${file('settings-patch')});
    const { createSettingsReads } = require(${file('src/main/app/settings-reads.ts')});
    const patcher = createSettingsPatcher({
      getSetting: db.getSetting,
      setSetting: db.setSetting,
      withTransaction: (fn) => db.withImmediateTransaction(fn),
      harnessIds: () => ['claude', 'codex', 'opencode'],
      launchableHarnessIds: () => ['claude', 'codex', 'opencode'],
      shellProfileIds: () => [],
      onHarnessesChanged() {},
      onLanguageServers() {},
      emit() {},
    });
    assert.equal((await patcher.patch('project:/work/own', { permissionMode: 'plan' })).ok, true);
    for (const choice of [{ permissionMode: 'auto' }, { codexSandbox: 'danger-full-access', codexApproval: 'never' }, { permissionMode: 'bypassPermissions' }]) {
      assert.equal((await patcher.patch('global', choice)).ok, true);
    }
    database.close();

    // The app's own modules are read anew, as by a new process.
    for (const name of Object.keys(require.cache)) if (!name.includes('node_modules')) delete require.cache[name];
    const again = require(${file('db')});
    assert.notEqual(again.database, database);
    const { effectiveSettings } = createSettingsReads({ getSetting: again.getSetting, DEFAULT_HARNESS: 'claude' });
    const of = (folder) => {
      const { permissionMode, codexSandbox, codexApproval } = effectiveSettings(folder);
      return [permissionMode, codexSandbox, codexApproval];
    };
    assert.deepEqual(of('/work/any'), ['bypassPermissions', 'danger-full-access', 'never']);
    assert.deepEqual(of('/work/own'), ['plan', 'danger-full-access', 'never']);
    again.database.close();
  `),
  ));

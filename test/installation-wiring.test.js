// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation put together from the app's own locators (src/main/app/installation-wiring.ts), asked as a
// page and as a paired phone ask. The programs are scripts of the test, named by the variables that name one to the app;
// the agents' are never run: they are turned off here, and what runs them is in installation-parts.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createInstallation, partsDeps } = require(paths.file('src/main/app/installation-wiring'));
const { createRemoteApi } = require(paths.file('src/main/remote-api'));

const GLAB_HOSTS = JSON.stringify({ hosts: [{ host: 'gitlab.com', state: 'ok', token_source: 'keyring' }] });
/** What each program of the test answers, by the variable that names it to the app. */
const PROGRAMS = {
  AXIBOARD_GH: 'case "$1" in auth) echo "Logged in to github.com account ottavia";; *) echo "gh version 2.94.0";; esac',
  AXIBOARD_GLAB: `case "$1" in auth) echo '${GLAB_HOSTS}';; *) echo "glab 1.80.1";; esac`,
  AXIBOARD_CBM: 'echo "codebase-memory-mcp 99.0.0"',
  AXIBOARD_HC: 'echo "herdr-core 99.0.0"',
  AXIBOARD_GIT_MQ: 'echo "git-mq 0.4.0"',
};

/** A folder for the test, with its programs, and what main.ts hands to the wiring. */
function setUp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-installation-'));
  const before = Object.fromEntries(Object.keys(PROGRAMS).map(name => [name, process.env[name]]));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  for (const [name, script] of Object.entries(PROGRAMS)) {
    process.env[name] = path.join(dir, name);
    fs.writeFileSync(process.env[name], `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }
  const handlers = {};
  const shown = [];
  const deps = {
    wrappers: { guarded: fn => async (_event, ...args) => fn(...args) },
    shell: { showItemInFolder: (file) => { shown.push(file); } },
    log: { warn: () => {}, transports: { file: { getFile: () => ({ path: '/logs/main.log' }) } } },
    getSetting: () => null, isCliEnabled: () => false, effectiveShellProfileId: () => 'auto', cleanPtyEnv: {},
    dataDir: dir, userDataDir: dir, terminalEngine: () => ({ engine: 'hc' }),
    phoneAccess: () => ({ enabled: true, running: true, port: 47210, paired: 1, error: null }), configuredCbm: () => null,
  };
  return { deps, handlers, shown, ipcMain: { handle: (channel, fn) => { handlers[channel] = fn; } } };
}

test('a page and a phone get the same answers, made with the programs the app uses', { skip: process.platform === 'win32' }, async (t) => {
  const { deps, handlers, shown, ipcMain } = setUp(t);
  createInstallation(ipcMain, deps);
  const parts = await handlers['get-installation-parts']({});
  const rows = await Promise.all(parts.map(({ id }) => handlers['check-installation-part']({}, id)));
  assert.deepEqual(Object.fromEntries(rows.map(({ id, state, version }) => [id, [state, version].join(' ').trim()])), {
    claude: 'optional', codex: 'optional', opencode: 'optional', gh: 'ok 2.94.0', glab: 'ok 1.80.1', cbm: 'ok 99.0.0',
    'herdr-core': 'ok 99.0.0', 'git-mq': 'ok 0.4.0', 'phone-access': 'ok', 'data-folder': 'ok',
  });
  assert.deepEqual(await handlers['check-installation-part']({}, 'nothing'), { error: 'There is no such part.' });
  await handlers['show-log']({});
  assert.deepEqual(shown, ['/logs/main.log']);

  const phone = createRemoteApi({ getHandler: channel => handlers[channel] && { fn: handlers[channel] } });
  assert.deepEqual((await phone.call('get-installation-parts', [])).result, parts);
  assert.deepEqual((await phone.call('check-installation-part', ['git-mq'])).result, rows.find(({ id }) => id === 'git-mq'));
  assert.match((await phone.call('check-installation-part', [])).error, /Wrong parameter 1/);
  assert.ok(phone.capabilities().includes('check-installation-part'));
  assert.ok(!phone.capabilities().includes('show-log'), 'the log is the computer\'s');
});

test('what it takes from the settings and from the app', (t) => {
  const { deps } = setUp(t);
  const made = changes => partsDeps({ ...deps, ...changes });
  assert.deepEqual(made({}).engine(), { isWanted: true, isRunning: true, hasFailed: false });
  const failed = { getSetting: () => ({ terminalEngine: 'inside' }), terminalEngine: () => ({ engine: 'inside', reason: 'herdr-core could not start: no' }) };
  assert.deepEqual(made(failed).engine(), { isWanted: false, isRunning: false, hasFailed: true });
  const { path: file, isWsl } = made({}).shell();
  assert.deepEqual([typeof file, isWsl], ['string', false]);
  for (const cli of ['claude', 'codex', 'opencode']) {
    const found = made({}).find(cli);
    assert.ok(found === null || path.basename(found).startsWith(cli), cli);
  }
  process.env.AXIBOARD_GIT_MQ = '';
  const other = made({}).locateGitMq();
  assert.ok(other === null || !other.isBundled, 'the tests\' Electron carries none');
});

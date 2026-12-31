// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers' handlers (src/main/installers/ipc.ts): what a window asks,
// what every window hears after a change, and the files of Settings.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { InstallerStore } = require(paths.file('src/main/installers/store'));
const { installNotice, installerPrompt, installersForDevice, exportTextForDevice, importTextFromDevice, isInstallerCli, registerInstallers } = require(paths.file('src/main/installers/ipc'));
const { createRemoteApi } = require(paths.file('remote-api'));
const { DEFAULT_SETTINGS } = require(paths.file('src/common/installers/prompt'));

const ONE = { url: 'https://github.com/app/one', description: 'One.', category: 'Design' };
const MINE = { url: 'https://github.com/me/mine', description: 'Mine.', category: 'Games' };
const ID = 'default:github.com/app/one';

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-installers-ipc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const handlers = {};
  const told = [];
  const asked = [];
  const state = { global: { theme: 'x' }, picked: null };
  const store = new InstallerStore(memoryDatabase(), { defaults: [ONE], newId: () => 'own-1' });
  const runner = {
    start: async (...args) => {
      asked.push(['start', ...args]);
      return { ok: true };
    },
    cancel: (id) => {
      asked.push(['cancel', id]);
      return id === ID;
    },
  };
  const dialogOf = (kind) => async (win, options) => {
    asked.push([kind, win, options.title]);
    return state.picked ?? { canceled: true, filePaths: [] };
  };
  registerInstallers(
    {
      handle: (channel, fn) => {
        handlers[channel] = fn;
      },
    },
    () => ({
      store,
      runner,
      getSetting: (key) => (key === 'global' ? state.global : null),
      setSetting: (key, value) => {
        state[key] = value;
      },
      emit: (...event) => told.push(event),
      clis: () => ['claude', 'codex'],
      dialog: { showOpenDialog: dialogOf('open'), showSaveDialog: dialogOf('save') },
      BrowserWindow: { fromWebContents: (page) => (page === 'page' ? 'window of page' : null) },
      mainWindow: 'main window',
    }),
  );
  return { dir, handlers, told, asked, state, store, ask: (channel, ...args) => handlers[channel]({ sender: 'page' }, ...args) };
}
const urls = (state) => state.installers.map(({ url }) => url);

test('only the CLIs that can install are told as such', () => {
  assert.deepStrictEqual(['claude', 'codex', 'opencode', 'terminal'].filter(isInstallerCli), ['claude', 'codex', 'opencode']);
});

test('a window gets the list, the last runs, the settings and the CLIs there are', (t) => {
  const { ask, store } = setup(t);
  const run = { status: 'installed', cli: 'claude', folder: '/shop', summary: 'Done.', startedAt: 1, endedAt: 2 };
  store.setRun(ID, run);
  assert.deepEqual(ask('get-installers'), {
    installers: [{ id: ID, origin: 'default', ...ONE }],
    runs: { [ID]: run },
    settings: DEFAULT_SETTINGS,
    changedDefaults: 0,
    clis: ['claude', 'codex'],
  });
});

test('every window hears of an entry added, changed, deleted, and of the defaults restored', (t) => {
  const { ask, told } = setup(t);
  assert.deepEqual(ask('save-installer', null, MINE), { ok: true, id: 'own-1' });
  assert.deepEqual(ask('save-installer', ID, { ...ONE, description: 'Better.' }), { ok: true, id: ID });
  assert.deepEqual(ask('delete-installer', ID), { ok: true });
  assert.deepEqual(ask('restore-default-installers'), { ok: true });
  assert.deepEqual(
    told.map(([channel, state]) => [channel, urls(state).length, state.changedDefaults]),
    [
      ['installers-changed', 2, 0],
      ['installers-changed', 2, 1],
      ['installers-changed', 1, 1],
      ['installers-changed', 2, 0],
    ],
  );
});

test('a wrong entry is refused, and nobody hears', (t) => {
  const { ask, told } = setup(t);
  assert.match(ask('save-installer', null, { ...MINE, url: 'x' }).error, /https/);
  assert.match(ask('save-installer', 5, MINE).error, /not in the list/);
  assert.deepEqual(ask('delete-installer', 'own-9'), { ok: false });
  assert.deepEqual(told, []);
});

test('the install of an entry that is deleted stops', (t) => {
  const { ask, asked } = setup(t);
  ask('delete-installer', ID);
  assert.deepEqual(asked, [['cancel', ID]]);
});

test('the settings are kept beside the other global ones', (t) => {
  const { ask, told, state } = setup(t);
  assert.deepEqual(ask('set-installer-settings', { scope: 'user' }), { ok: true, settings: { ...DEFAULT_SETTINGS, scope: 'user' } });
  assert.deepEqual(state.global, { theme: 'x', installers: { ...DEFAULT_SETTINGS, scope: 'user' } });
  assert.deepEqual(ask('set-installer-settings', { timeoutMin: 30 }).settings, { ...DEFAULT_SETTINGS, scope: 'user', timeoutMin: 30 });
  assert.equal(told.length, 2);
  assert.match(ask('set-installer-settings', { timeoutMin: 0 }).error, /minutes/);
  assert.equal(told.length, 2);
  state.global = null;
  assert.deepEqual(ask('get-installers').settings, DEFAULT_SETTINGS);
  assert.equal(ask('set-installer-settings', { confirm: false }).ok, true);
});

test('an install starts for the session and the CLI of the window that asks', async (t) => {
  const { ask, asked } = setup(t);
  assert.deepEqual(await ask('run-installer', ID, { sessionId: 's1', cli: 'codex', more: 1 }), { ok: true });
  assert.deepEqual(ask('cancel-installer', ID), { ok: true });
  assert.deepEqual(ask('cancel-installer', 'own-9'), { ok: false });
  assert.deepEqual(asked, [
    ['start', ID, { sessionId: 's1', cli: 'codex' }],
    ['cancel', ID],
    ['cancel', 'own-9'],
  ]);
  for (const wrong of [
    [5, { sessionId: 's1', cli: 'codex' }],
    [ID, null],
    [ID, { sessionId: '', cli: 'codex' }],
    [ID, { sessionId: 's1' }],
  ]) {
    assert.deepEqual(await ask('run-installer', ...wrong), { ok: false, error: 'No session to install it for.' });
  }
});

test("the user's entries are exported to the file they choose, and can be imported again", async (t) => {
  const { ask, asked, dir, handlers, state, told } = setup(t);
  assert.deepEqual(await ask('export-installers'), { ok: false, error: 'You have no installers of your own to export.' });
  ask('save-installer', null, MINE);
  assert.deepEqual(await ask('export-installers'), { canceled: true });
  const file = path.join(dir, 'mine.json');
  state.picked = { canceled: false, filePath: file };
  assert.deepEqual(await ask('export-installers'), { ok: true, count: 1 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { version: 1, installers: [MINE] });
  ask('delete-installer', 'own-1');
  told.length = 0;
  state.picked = { canceled: false, filePaths: [file] };
  assert.deepEqual(await ask('import-installers'), { ok: true, added: 1, duplicates: 0, invalid: 0 });
  assert.deepEqual(
    told.map(([channel, after]) => [channel, urls(after)]),
    [['installers-changed', [ONE.url, MINE.url]]],
  );
  assert.deepEqual(await ask('import-installers'), { ok: true, added: 0, duplicates: 1, invalid: 0 });
  assert.equal(told.length, 1, 'nothing new, nothing to hear');
  await handlers['export-installers']({ sender: 'a page that closed' });
  assert.deepEqual(asked.at(-1), ['save', 'main window', 'Export installers']);
  assert.deepEqual(asked.filter(([what]) => what === 'open')[0], ['open', 'window of page', 'Import installers']);
});

test('what cannot be read or written says why', async (t) => {
  const { ask, dir, state } = setup(t);
  assert.deepEqual(await ask('import-installers'), { canceled: true });
  state.picked = { canceled: false, filePaths: [path.join(dir, 'gone.json')] };
  assert.match((await ask('import-installers')).error, /ENOENT/);
  fs.writeFileSync(path.join(dir, 'other.json'), '{}');
  state.picked = { canceled: false, filePaths: [path.join(dir, 'other.json')] };
  assert.match((await ask('import-installers')).error, /not a list of installers/);
  fs.writeFileSync(path.join(dir, 'big.json'), 'a'.repeat(2 * 1024 * 1024 + 1));
  state.picked = { canceled: false, filePaths: [path.join(dir, 'big.json')] };
  assert.match((await ask('import-installers')).error, /too large/);
  ask('save-installer', null, MINE);
  state.picked = { canceled: false, filePath: path.join(dir, 'no', 'where.json') };
  assert.match((await ask('export-installers')).error, /ENOENT/);
});

test('a phone can neither change the list nor install anything', async (t) => {
  const { handlers } = setup(t);
  const remote = createRemoteApi({ getHandler: (channel) => (handlers[channel] ? { fn: handlers[channel] } : null) });
  for (const channel of Object.keys(handlers)) assert.match((await remote.call(channel, [])).error, /Not available/, channel);
  assert.equal(remote.forwardsEvent('installers-changed'), false);
});

test('how an install ended, in a notification', () => {
  const run = { cli: 'claude', folder: '/shop', startedAt: 1, endedAt: 2 };
  assert.deepEqual(installNotice(ONE, { ...run, status: 'installed', summary: 'In ~/.claude.' }), { kind: 'agent', title: 'Installed one', body: 'In ~/.claude.' });
  assert.equal(installNotice(ONE, { ...run, status: 'already', summary: '' }).title, 'one was already installed');
  const failed = installNotice(ONE, { ...run, status: 'failed', summary: 'a'.repeat(900) });
  assert.equal(failed.title, 'Could not install one');
  assert.equal(failed.body.length, 300);
});

test('a paired device reads the list with its names, and the prompt of a listed entry only', (t) => {
  const { store } = setup(t);
  const [entry] = store.list();
  const state = installersForDevice();
  assert.deepStrictEqual(
    state.installers.map((one) => one.url),
    [entry.url],
  );
  assert.ok(state.installers[0].name);
  assert.ok(installerPrompt(entry.id, 'claude').prompt.includes(entry.url));
  assert.deepStrictEqual(installerPrompt('another', 'claude'), { ok: false, error: 'This entry is not in the list any more.' });
});

test("a device takes the user's own entries as a file's text, and gives one back", (t) => {
  const { ask } = setup(t);
  assert.deepStrictEqual(exportTextForDevice(), { ok: false, error: 'You have no installers of your own to export.' });
  ask('save-installer', null, MINE);
  const { text, count } = exportTextForDevice();
  assert.strictEqual(count, 1);
  assert.deepStrictEqual(importTextFromDevice(text), { ok: true, added: 0, duplicates: 1, invalid: 0 });
  assert.strictEqual(importTextFromDevice('not a list').ok, false);
  assert.deepStrictEqual(importTextFromDevice('x'.repeat(3_000_000)), { ok: false, error: 'This file is too large for a list of installers.' });
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/claude-accounts.ts: the account of a session, adding and forgetting a Claude folder, and choosing one.
const srcPaths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createClaudeAccounts } = require(srcPaths.file('claude-accounts'));
const ipcAccounts = require(srcPaths.file('ipc/claude-accounts'));

let home, work, accounts;

beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-accounts-')));
  const settings = {};
  accounts = createClaudeAccounts({
    home,
    env: {},
    getSetting: (k) => settings[k] ?? null,
    setSetting: (k, v) => {
      settings[k] = v;
    },
  });
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  work = accounts.add('~/.claude-work').id;
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function deps(over = {}) {
  const log = { changed: 0, removed: [], dialogs: [] };
  const base = {
    accounts,
    DEFAULT_HARNESS: 'claude',
    liveSession: (id) => over.live?.[id] ?? null,
    liveSessions: () => Object.values(over.live || {}),
    getCachedSession: (id) => over.cached?.[id],
    frontSessionId: over.front ?? null,
    listSchedules: () => over.schedules || [],
    indexedFolders: () => over.folders || [],
    removeIndexedFolder: (folder) => log.removed.push(folder),
    listProjects: () => over.projects || [],
    accountsChanged: () => {
      log.changed += 1;
    },
    BrowserWindow: { fromWebContents: () => over.senderWindow ?? null },
    mainWindow: { id: 'main-window' },
    dialog: {
      showOpenDialog: async (win, options) => {
        log.dialogs.push([win, options]);
        return over.picked ?? { canceled: false, filePaths: ['/chosen'] };
      },
    },
    homedir: '/the/home',
  };
  return { deps: base, log };
}

function world(over) {
  const ipc = fakeIpc();
  const d = deps(over);
  ipcAccounts.register(ipc.ipcMain, () => d.deps);
  return { ipc, ...d };
}

test('a session has the account it runs with; one that has not told yet is pending; no session has the app own', () => {
  const own = accounts.fallback();
  const live = {
    mine: { claudeAccount: work },
    fresh: {},
    shell: { isPlainTerminal: true, claudeAccount: work },
    codex: { runtime: 'codex', claudeAccount: work },
    explicit: { runtime: 'claude' },
  };
  const { deps: d } = deps({ live });
  assert.deepEqual(ipcAccounts.accountOf(d, 'mine'), { current: work, pending: false });
  assert.deepEqual(ipcAccounts.accountOf(d, 'fresh'), { current: own, pending: true });
  assert.deepEqual(ipcAccounts.accountOf(d, 'explicit'), { current: own, pending: true });
  assert.deepEqual(ipcAccounts.accountOf(d, 'shell'), { current: own, pending: false });
  assert.deepEqual(ipcAccounts.accountOf(d, 'codex'), { current: own, pending: false });
  assert.deepEqual(ipcAccounts.accountOf(d, ''), { current: own, pending: false });
  assert.deepEqual(ipcAccounts.accountOf(d, 42), { current: own, pending: false });
});

test('a session that is over has the account of the folder its conversation is in', () => {
  const own = accounts.fallback();
  const { deps: d } = deps({
    cached: {
      theirs: { folder: path.join(work, 'projects', '-app') },
      ours: { folder: '-app', runtime: null },
      other: { folder: path.join(work, 'projects', '-app'), runtime: 'codex' },
    },
  });
  assert.deepEqual(ipcAccounts.accountOf(d, 'theirs'), { current: work, pending: false });
  assert.deepEqual(ipcAccounts.accountOf(d, 'ours'), { current: own, pending: false });
  assert.deepEqual(ipcAccounts.accountOf(d, 'other'), { current: own, pending: false });
  assert.deepEqual(ipcAccounts.accountOf(d, 'unknown'), { current: own, pending: false });
});

test('the accounts are listed with the one of the named session, or of the one in front, and the last used in the folder', () => {
  const w = world({ live: { s1: { claudeAccount: work } }, front: 's1' });
  const named = w.ipc.invoke('get-claude-accounts', 's1', '/some/cwd');
  assert.equal(named.current, work);
  assert.equal(named.accounts.length, 2);
  assert.equal(named.lastUsed, accounts.lastUsedIn('/some/cwd'));
  const front = w.ipc.invoke('get-claude-accounts', undefined, undefined);
  assert.equal(front.current, work, 'no session named: the one in front');
  assert.equal(front.lastUsed, undefined);
  const none = w.ipc.invoke('get-claude-accounts', null, 5);
  assert.equal(none.current, accounts.fallback());
  assert.equal(none.lastUsed, undefined);
});

test('a folder is added, and the windows are told only when one really was', () => {
  const w = world();
  const second = path.join(home, '.claude-more');
  fs.mkdirSync(second);
  fs.mkdirSync(path.join(second, 'projects'));
  const added = w.ipc.invoke('add-claude-folder', second, true);
  assert.equal(added.ok, true);
  assert.equal(w.log.changed, 1);
  assert.equal(w.ipc.invoke('add-claude-folder', second, true).added, false);
  assert.equal(w.ipc.invoke('add-claude-folder', 'relative/dir', 'yes').ok, false);
  assert.equal(w.log.changed, 1);
});

test('a folder is forgotten after its conversations leave the list; the app own folder and unknown ones stay', () => {
  const inWork = path.join(work, 'projects', '-app');
  const w = world({ folders: [inWork, '-app', path.join(home, '.claude', 'projects', '-mine')] });
  assert.deepEqual(w.ipc.invoke('forget-claude-folder', 'default'), { ok: false, error: 'This folder cannot be forgotten' });
  assert.deepEqual(w.ipc.invoke('forget-claude-folder', '/not/an/account'), { ok: false, error: 'This folder cannot be forgotten' });
  assert.deepEqual(w.ipc.invoke('forget-claude-folder', work), { ok: true });
  assert.deepEqual(w.log.removed, [inWork]);
  assert.equal(w.log.changed, 1);
  assert.equal(accounts.has(work), false);
});

test('a folder that a project, a scheduled task or a running session uses is not forgotten', () => {
  const project = world({ projects: [{ name: 'Shop', claudeConfigDir: work }] });
  assert.deepEqual(project.ipc.invoke('forget-claude-folder', work), { ok: false, error: 'The project Shop uses it. Choose another account there first.' });
  const schedule = world({ schedules: [null, { name: 'Other' }, { name: 'Nightly', sessionConfig: { claude: { claudeConfigDir: work } } }] });
  assert.deepEqual(schedule.ipc.invoke('forget-claude-folder', work), { ok: false, error: 'The scheduled task Nightly uses it. Choose another account there first.' });
  const plain = world({ schedules: [{ name: 'Plain', sessionConfig: { claude: undefined, codex: { claudeConfigDir: '/else' } } }] });
  const running = world({ live: { s: { claudeAccount: work } } });
  assert.deepEqual(running.ipc.invoke('forget-claude-folder', work), { ok: false, error: 'A running session uses it. Stop it first.' });
  assert.deepEqual(plain.ipc.invoke('forget-claude-folder', work), { ok: true }, 'a schedule of another account does not hold it');
  assert.deepEqual([project.log.changed, schedule.log.changed, running.log.changed, plain.log.changed], [0, 0, 0, 1]);
});

test('the folder dialog is over the window that asked, or the main one, and answers the path or null', async () => {
  const sender = { id: 'sender-window' };
  const over = world({ senderWindow: sender });
  assert.equal(await over.ipc.invoke('choose-claude-folder'), '/chosen');
  assert.equal(over.log.dialogs[0][0], sender);
  assert.equal(over.log.dialogs[0][1].defaultPath, '/the/home');
  assert.deepEqual(over.log.dialogs[0][1].properties, ['openDirectory', 'createDirectory', 'showHiddenFiles']);
  const main = world({ picked: { canceled: true, filePaths: ['/x'] } });
  assert.equal(await main.ipc.invoke('choose-claude-folder'), null);
  assert.equal(main.log.dialogs[0][0].id, 'main-window');
  assert.equal(await world({ picked: { canceled: false, filePaths: [] } }).ipc.invoke('choose-claude-folder'), null);
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's own helpers for the trust of folders, the menu, the quit, the
// unsaved drafts and the opened files. Run by test/main-process-services.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
const fresh = (/** @type {import('./types').BootOptions} */ options = {}) => h.bootMain({ before: () => db().setSetting('global', {}), ...options });
/** @returns {Map<string, import('./types').FakeSession>} */
const sessionsOf = (/** @type {Ctx} */ ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const mainOf = (/** @type {Ctx} */ ctx) =>
  h.need(
    ctx.windows.find((w) => w.loaded.some((f) => String(f).endsWith('index.html'))),
    'the main window',
  );
const tmpDir = (/** @type {string} */ name) => h.tmp(name);
const claudeConfig = () => path.join(os.homedir(), '.claude.json');
const seedConfig = () => fs.writeFileSync(claudeConfig(), '{"projects":{}}');
/** @returns {Record<string, { hasTrustDialogAccepted?: boolean }>} */
const readTrust = () => {
  /** @type {{ projects?: Record<string, { hasTrustDialogAccepted?: boolean }> }} */
  const config = JSON.parse(fs.readFileSync(claudeConfig(), 'utf8'));
  return config.projects || {};
};

test('a folder the user attaches is trusted in Claude Code, once, and never throws', async () => {
  const ctx = await fresh();
  const folder = tmpDir('trust');
  /** @type {{ trustFolders(folders: unknown): void }} */
  const projects = ctx.first('register', 'ipc/projects').args[1];
  seedConfig();
  projects.trustFolders([]);
  projects.trustFolders(null);
  projects.trustFolders([folder, folder, '']);
  await ctx.until(() => readTrust()[fs.realpathSync(folder)], 'the trust record');
  assert.equal(readTrust()[fs.realpathSync(folder)].hasTrustDialogAccepted, true);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'info' && /\[trust] Claude Code now trusts/.test(String(text))));
  ctx.logCalls.length = 0;
  ctx.stubs['claude-trust.recordTrust'] = async () => ({ ok: true, keys: [] });
  projects.trustFolders([folder]);
  await ctx.flush();
  assert.deepEqual(
    ctx.logCalls.filter(([level]) => level === 'info' || level === 'warn'),
    [],
  );
  ctx.stubs['claude-trust.recordTrust'] = async () => ({ error: 'the config is not readable' });
  projects.trustFolders([folder]);
  await ctx.flush();
  assert.deepEqual(h.last(ctx.logCalls), ['warn', "[trust] could not record Claude Code's trust: the config is not readable"]);
  delete ctx.stubs['claude-trust.recordTrust'];
  fs.rmSync(claudeConfig());
});

test('a handler that adds a folder to a project trusts the new folder unless it failed', async () => {
  const ctx = await fresh();
  const { trustingNewFolders, projectFolderPaths } = ctx.first('register', 'ipc/projects').args[1];
  const folder = tmpDir('added');
  seedConfig();
  const added = trustingNewFolders(async (/** @type {string} */ id, /** @type {string} */ extra) => {
    db().upsertProjectFolder({ projectId: id, path: folder });
    return { ok: extra };
  });
  assert.deepEqual(await added('p-trust', 'fine'), { ok: 'fine' });
  await ctx.until(() => readTrust()[fs.realpathSync(folder)], 'the trust record');
  assert.deepEqual(projectFolderPaths('p-trust'), [folder]);
  assert.equal(readTrust()[fs.realpathSync(folder)].hasTrustDialogAccepted, true);
  const other = tmpDir('refused');
  const failed = trustingNewFolders(async (/** @type {string} */ id) => {
    db().upsertProjectFolder({ projectId: id, path: other });
    return { error: 'no' };
  });
  assert.deepEqual(await failed('p-trust'), { error: 'no' });
  await ctx.flush();
  assert.equal(readTrust()[fs.realpathSync(other)], undefined);
  const nothing = trustingNewFolders(async () => null);
  assert.equal(await nothing('p-trust'), null);
  ctx.stubs['db.listProjectFolders'] = () => {
    throw new Error('closed');
  };
  assert.deepEqual(projectFolderPaths('p-trust'), []);
  delete ctx.stubs['db.listProjectFolders'];
  fs.rmSync(claudeConfig(), { force: true });
});

test('a session with untrusted attached folders asks once, in the window that starts it', async () => {
  const ctx = await fresh();
  const confirm = ctx.first('register', 'app/open-terminal').args[1]().confirmFolderTrust;
  const dirs = [tmpDir('ask-a'), tmpDir('ask-b')];
  seedConfig();
  const win = mainOf(ctx);
  await confirm(win, dirs);
  assert.equal(ctx.dialog.calls.length, 1);
  const [, parent, options] = h.need(ctx.dialog.calls[0]);
  assert.equal(parent, win);
  assert.equal(h.record(options).message, 'Trust these 2 attached folders for Claude Code?');
  assert.ok(String(h.record(options).detail).includes(`• ${dirs[0]}`));
  assert.equal(readTrust()[fs.realpathSync(dirs[0])]?.hasTrustDialogAccepted, true);
  await confirm(win, dirs);
  assert.equal(ctx.dialog.calls.length, 1);
  seedConfig();
  ctx.dialog.answer = 1;
  await confirm(null, [dirs[0]]);
  assert.equal(ctx.dialog.calls.length, 2);
  assert.equal(ctx.dialog.calls[1].length, 2);
  assert.equal(h.record(ctx.dialog.calls[1][1]).message, 'Trust this attached folder for Claude Code?');
  assert.deepEqual(readTrust(), {});
  ctx.dialog.answer = 0;
  const many = Array.from({ length: 10 }, (/** @type {unknown} */ _, i) => tmpDir(`many-${i}`));
  await confirm({ isDestroyed: () => true }, many);
  assert.match(String(h.record(ctx.dialog.calls[2][1]).detail), /\+ 2 more/);
  ctx.stubs['claude-trust.untrustedFolders'] = async () => {
    throw new Error('unreadable');
  };
  await confirm(null, [dirs[0]]);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'warn' && text === '[trust] check failed'));
  delete ctx.stubs['claude-trust.untrustedFolders'];
  fs.rmSync(claudeConfig(), { force: true });
});

test("before a session that another one starts, the trust of its project's folders is recorded again", async () => {
  const ctx = await fresh();
  const renew = ctx.first('register', 'app/open-terminal').args[1]().renewFolderTrust;
  const folder = tmpDir('renew');
  db().upsertProjectFolder({ projectId: 'p-renew', path: folder });
  seedConfig();
  await renew('p-renew');
  assert.equal(readTrust()[fs.realpathSync(folder)]?.hasTrustDialogAccepted, true);
  // No project, one with no folders, or a database that fails: nothing is written.
  seedConfig();
  await renew(null);
  await renew('p-none');
  ctx.stubs['db.listProjectFolders'] = () => {
    throw new Error('closed');
  };
  await renew('p-renew');
  delete ctx.stubs['db.listProjectFolders'];
  assert.deepEqual(readTrust(), {});
  fs.rmSync(claudeConfig(), { force: true });
});

test('a failing handler answers with its message, and the log keeps it', async () => {
  const ctx = await fresh();
  const { guarded } = ctx.first('register', 'ipc/projects').args[1];
  assert.equal(await guarded((/** @type {number} */ a, /** @type {number} */ b) => a + b)({}, 2, 3), 5);
  assert.deepEqual(
    await guarded(() => {
      throw new Error('nope');
    })({}),
    { error: 'nope' },
  );
  const { guardedEvent } = ctx.first('register', 'ipc/github').args[1];
  assert.equal(await guardedEvent((/** @type {{ id: string }} */ event, /** @type {string} */ a) => `${event.id}:${a}`)({ id: 'e' }, 'x'), 'e:x');
  assert.deepEqual(
    await guardedEvent(async () => {
      throw new Error('later');
    })({}),
    { error: 'later' },
  );
  assert.equal(ctx.logCalls.filter(([level, tag]) => level === 'error' && tag === '[projects]').length, 2);
});

test('the app menu shows the licences and quits after stopping every running session', async () => {
  const ctx = await fresh();
  const item = (/** @type {string} */ label) => h.having(h.need(h.need(h.need(ctx.menu.built)[0].submenu).find((entry) => entry.label === label)), 'click');
  const win = mainOf(ctx);
  item('Licenses…').click();
  assert.deepEqual(win.webContents.sent.at(-1), ['show-licenses']);
  win.emit('closed');
  item('Licenses…').click();
  const replacement = h.last(ctx.windows);
  assert.notEqual(replacement, win);
  replacement.webContents.emit('did-finish-load');
  assert.deepEqual(replacement.webContents.sent.at(-1), ['show-licenses']);
  const sessions = sessionsOf(ctx);
  const quit = async () => {
    item('Quit and Stop All Sessions…').click();
    await ctx.flush();
  };
  await quit();
  assert.equal(ctx.app.quits, 1);
  assert.equal(ctx.dialog.calls.length, 0);
  /** @type {string[]} */
  const stopped = [];
  /** @type {import('./types').FakeSession} */
  const live = {
    exited: false,
    pty: {
      kill: () => {
        stopped.push('one');
        return Promise.resolve();
      },
    },
  };
  sessions.set('a', live);
  sessions.set('b', live);
  sessions.set('c', {
    exited: false,
    pty: {
      kill() {
        throw new Error('gone');
      },
    },
  });
  sessions.set('d', { exited: true, pty: { kill: () => stopped.push('exited') } });
  ctx.dialog.answer = 1;
  await quit();
  assert.deepEqual([ctx.app.quits, stopped], [1, []]);
  assert.equal(h.record(ctx.dialog.calls[0][2]).message, 'Stop 2 running sessions and quit?');
  assert.equal(h.record(ctx.dialog.calls[0][2]).detail, 'Quitting stops them either way.');
  assert.equal(ctx.dialog.calls[0][0], 'showMessageBox');
  ctx.dialog.answer = 0;
  await quit();
  assert.deepEqual([ctx.app.quits, stopped, live.stopRequested], [2, ['one'], true]);
  sessions.clear();
  sessions.set('solo', { exited: false, pty: { kill: () => null } });
  await quit();
  assert.equal(h.record(h.last(ctx.dialog.calls)[2]).message, 'Stop 1 running session and quit?');
});

test('with herdr-core running, the quit dialog says a plain quit leaves the sessions running', async () => {
  const ctx = await fresh({
    before: (c) => {
      db().setSetting('global', {});
      c.fakes.hc.found = { path: '/opt/hc', version: '1.2.3', source: 'path' };
    },
  });
  await ctx.flush();
  const sessions = sessionsOf(ctx);
  sessions.set('x', { exited: false, pty: { kill: () => null } });
  h.having(h.need(h.need(h.need(ctx.menu.built)[0].submenu).find((entry) => entry.label === 'Quit and Stop All Sessions…')), 'click').click();
  await ctx.flush();
  assert.match(String(h.record(h.last(ctx.dialog.calls)[2]).detail), /leaves them running in herdr-core/);
  ctx.dialog.answer = 0;
});

test('closing a window whose unsaved text was not kept asks first, and the answer decides', async () => {
  const ctx = await fresh();
  const make = (/** @type {string} */ type) => Object.assign(new EventEmitter(), { getType: () => type, setWindowOpenHandler() {} });
  const web = make('webview');
  ctx.electron.app.emit('web-contents-created', {}, web);
  const unload = (/** @type {EventEmitter} */ contents) => {
    const event = {
      prevented: false,
      preventDefault() {
        event.prevented = true;
      },
    };
    contents.emit('will-prevent-unload', event);
    return event.prevented;
  };
  assert.equal(unload(web), false);
  const page = make('window');
  ctx.electron.app.emit('web-contents-created', {}, page);
  ctx.dialog.answer = 1;
  assert.equal(unload(page), true);
  assert.equal(h.last(ctx.dialog.calls)[0], 'showMessageBoxSync');
  assert.equal(h.last(ctx.dialog.calls).length, 2);
  ctx.dialog.answer = 0;
  ctx.electron.BrowserWindow.fromContents = mainOf(ctx);
  assert.equal(unload(page), false);
  assert.equal(h.last(ctx.dialog.calls).length, 3);
  assert.equal(h.record(h.last(ctx.dialog.calls)[2]).message, 'Your unsaved changes could not be kept');
  ctx.electron.BrowserWindow.fromContents = null;
});

test('main knows the short name of a folder and the markdown files in a folder', async () => {
  const ctx = await fresh();
  const app = ctx.first('register', 'ipc/app').args[1];
  assert.equal(app.folderToShortPath('-Users-me-dev-my-app'), 'my/app');
  assert.equal(app.folderToShortPath('solo'), 'solo');
  assert.equal(app.folderToShortPath('--a--b'), 'a/b');
  const dir = tmpDir('md');
  fs.writeFileSync(path.join(dir, 'one.md'), '# one\n');
  fs.writeFileSync(path.join(dir, 'blank.md'), ' \n');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'text');
  fs.mkdirSync(path.join(dir, 'dir.md'));
  const found = app.scanMdFiles(dir);
  assert.deepEqual(
    found.map((f) => [f.filename, f.filePath]),
    [['one.md', path.join(dir, 'one.md')]],
  );
  assert.match(found[0].modified, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(app.scanMdFiles(path.join(dir, 'missing')), []);
  assert.deepEqual(app.scanMdFiles(path.join(dir, 'one.md')), []);
});

test('the opened files are kept as a setting and their text goes into the search index', async () => {
  const ctx = await fresh();
  /** @type {{ readOpenedFilesState(): { opened: unknown[] }, saveOpenedFilesState(state: object, options?: { reindex?: boolean }): Promise<object>, describeOpenedFilesState(): Promise<object>, indexOpenedFiles(state: object): unknown }} */
  const app = ctx.first('register', 'ipc/app').args[1];
  const dir = tmpDir('opened');
  const files = { text: 'notes.md', html: 'page.html', image: 'pic.png', binary: 'tool.exe' };
  fs.writeFileSync(path.join(dir, files.text), 'search me');
  fs.writeFileSync(path.join(dir, files.html), '<p>html text</p>');
  fs.writeFileSync(path.join(dir, files.image), 'not really a png');
  fs.writeFileSync(path.join(dir, files.binary), 'MZ');
  const now = new Date().toISOString();
  const state = { opened: [...Object.values(files), 'gone.md'].map((name) => ({ filePath: path.join(dir, name), openedAt: now })), pinned: [], pinnedProjects: [] };
  assert.deepEqual(app.readOpenedFilesState().opened, []);
  const openedOf = (/** @type {unknown} */ described) => h.list(h.record(described).opened);
  assert.equal(openedOf(await app.saveOpenedFilesState(state)).length, 5);
  assert.equal(app.readOpenedFilesState().opened.length, 5);
  assert.equal(db().searchByType('opened', 'search').length, 0);
  await app.saveOpenedFilesState(state, { reindex: true });
  // The files are read in the background: the save does not wait for them.
  while (!db().searchByType('opened', 'search').length) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    db()
      .searchByType('opened', 'search')
      .map((hit) => hit.id),
    [path.join(dir, files.text)],
  );
  assert.equal(openedOf(await app.describeOpenedFilesState()).length, 5);
  await app.indexOpenedFiles({ opened: [] });
  assert.equal(db().searchByType('opened', 'search').length, 0);
});

test('an index that cannot be written does not fail the save of the opened files', async () => {
  const ctx = await fresh({
    stubs: {
      'db.deleteSearchType': () => {
        throw new Error('index closed');
      },
    },
  });
  /** @type {{ saveOpenedFilesState(state: object, options?: { reindex?: boolean }): Promise<object>, indexOpenedFiles(state: object): unknown }} */
  const app = ctx.first('register', 'ipc/app').args[1];
  await assert.doesNotReject(() => app.saveOpenedFilesState({ opened: [], pinned: [], pinnedProjects: [] }, { reindex: true }));
  await assert.doesNotReject(async () => app.indexOpenedFiles({ opened: [] }));
});

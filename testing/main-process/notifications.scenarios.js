// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's wiring of the notification centre, the installers, the shortcuts and the untitled files: what it hands
// to each of them, which they call back. Run by test/main-process-notifications.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */
/** @typedef {import('./types').Captured} Captured */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
const mainOf = (/** @type {Ctx} */ ctx) =>
  h.need(
    ctx.windows.find((w) => w.loaded.some((f) => String(f).endsWith('index.html'))),
    'the main window',
  );

/** @returns {value is new (...args: unknown[]) => object} @param {unknown} value */
const isClass = (value) => typeof value === 'function';

/** How many objects each of the classes a scenario captures is made with. */
const ARGUMENTS = { InstallerRunner: 1, UntitledWindows: 2 };

/**
 * @returns {args is Captured[K]} true when they are as many objects as the class of `name` is made with
 * @template {keyof Captured} K
 * @param {unknown[]} args
 * @param {K} name
 */
function isArgsOf(args, name) {
  return args.length === ARGUMENTS[name] && args.every((arg) => h.isRecord(arg));
}

/**
 * Boots main with the options a module of main is built with kept, for the one that is made with `new`.
 * @template {keyof Captured} K
 * @param {string} module
 * @param {K} name
 */
function capturing(module, name) {
  /** @type {Captured[K][]} */
  const made = [];
  const patch = (/** @type {Record<string, unknown>} */ exports) => {
    const Base = exports[name];
    if (!isClass(Base)) throw new Error(`${name} is not a class of ${module}`);
    return {
      ...exports,
      [name]: class extends Base {
        constructor(/** @type {unknown[]} */ ...args) {
          super(...args);
          if (!isArgsOf(args, name)) throw new Error(`${name} was made with other arguments than expected`);
          made.push(args);
        }
      },
    };
  };
  return { made, boot: (/** @type {import('./types').BootOptions} */ extra = {}) => h.bootMain({ before: () => db().setSetting('global', {}), ...extra, patches: { [module]: patch, ...(extra.patches || {}) } }) };
}

/** The unread notifications of the centre. */
const unread = async (/** @type {Ctx} */ ctx) => h.list(h.record(await ctx.invoke('get-notifications', 'unread')).items).map((item) => h.record(item));

test('the installers run with the settings, the archive and the news main gives them', async () => {
  const { made, boot } = capturing('installers/runner', 'InstallerRunner');
  const ctx = await boot();
  const [options] = h.need(made[0]);
  /** @type {typeof import('../../src/common/installers/prompt')} */
  const prompt = require(path.join(h.ROOT, 'src', 'common', 'installers', 'prompt.ts'));
  assert.deepEqual(options.settings(), prompt.settingsFrom(undefined));
  options.hideSession('helper-session');
  assert.equal(db().getMeta('helper-session')?.archived, 1);
  const win = mainOf(ctx);
  win.webContents.sent.length = 0;
  h.need(options.changed)();
  const [channel, state] = h.last(win.webContents.sent);
  assert.equal(channel, 'installers-changed');
  assert.deepEqual(Object.keys(h.record(state)).sort(), ['changedDefaults', 'clis', 'installers', 'runs', 'settings']);
  assert.deepEqual(state, await ctx.invoke('get-installers'));
});

test('an install that ends tells the session it was asked from, in the notification centre', async () => {
  const { made, boot } = capturing('installers/runner', 'InstallerRunner');
  const ctx = await boot();
  /** @type {{ ended(sessionId: string, installer: { url: string }, result: { status: string; summary: string }): unknown }} */
  const options = h.having(made[0][0], 'ended');
  options.ended('asker', { url: 'https://example.test/owner/tool' }, { status: 'installed', summary: 'Installed with npm' });
  options.ended('asker', { url: 'https://example.test/owner/other' }, { status: 'failed', summary: 'No network' });
  assert.deepEqual(
    (await unread(ctx))
      .filter((item) => item.sessionId === 'asker')
      .map((item) => [item.sessionId, item.title, item.body])
      .sort(),
    [
      ['asker', 'Could not install other', 'No network'],
      ['asker', 'Installed tool', 'Installed with npm'],
    ],
  );
});

test('a change of the shortcuts reaches every window, and the paired devices by an event of their own', async () => {
  const ctx = await h.bootMain({ before: () => db().setSetting('global', {}) });
  const other = new ctx.electron.BrowserWindow({ width: 300, height: 200 });
  for (const win of ctx.windows) win.webContents.sent.length = 0;
  ctx.first('createShortcuts').args[0].emit('shortcuts-changed', { fake: true });
  assert.deepEqual(other.webContents.sent, [['shortcuts-changed', { fake: true }]]);
  // What every client hears goes to the main window too, whose page has no use for this one.
  assert.deepEqual(mainOf(ctx).webContents.sent, [['shortcuts-changed', { fake: true }], ['computer-shortcuts-changed']]);
});

test('a new untitled file goes where the main window is, in the projects folder, from a session or a project page only', async () => {
  const { made, boot } = capturing('app/untitled-window', 'UntitledWindows');
  const ctx = await boot();
  /** @type {{ mainWindow(): unknown; projectsRoot(): string; isPlace(page: { id: unknown }): boolean }} */
  const options = made[0][1];
  assert.equal(options.mainWindow(), mainOf(ctx));
  /** @type {typeof import('../../src/main/projects')} */
  const projects = require(h.src('projects.ts'));
  assert.equal(options.projectsRoot(), projects.projectsRoot());
  assert.equal(options.isPlace({ id: 'unknown-page' }), false);
});

test("the notification centre finds its window, its sessions' projects and what an agent tells", async () => {
  const ctx = await h.bootMain({ before: () => db().setSetting('global', {}) });
  const wiring = ctx.first('createAlertCentre').args[0];
  assert.equal(wiring.windows.ofNotifications(), undefined);
  /** @type {typeof import('../../src/main/projects')} */
  const projectsModule = require(h.src('projects.ts'));
  const created = h.record(await projectsModule.createProject({ name: 'Notified project' }));
  assert.ok(!created.error, String(created.error));
  /** @type {{ byId(id: unknown): { name: string } | null | undefined; ofFolder(folder: string): unknown }} */
  const projects = wiring.projects;
  assert.equal(projects.byId(created.id ?? (created.project ? h.record(created.project).id : undefined))?.name, 'Notified project');
  assert.equal(projects.byId('no-such-project') ?? null, null);
  assert.equal(projects.ofFolder('/folder/of/no/project') ?? null, null);
  const control = ctx.first('createSessionControl').args[0];
  const told = control.notify('agent-session', { kind: 'agent', title: 'Done', body: 'All good' });
  assert.equal(typeof h.record(told).id, 'number');
  assert.deepEqual(
    (await unread(ctx)).filter((item) => item.sessionId === 'agent-session').map((item) => item.title),
    ['Done'],
  );
});

test('Send reads the phones and the downloads folder from main, and the list of notifications opens in a window of its own', async () => {
  const ctx = await h.bootMain({ before: () => db().setSetting('global', {}) });
  const options = ctx.first('createNotifications').args[1];
  const { auth, server } = options.remote();
  assert.deepEqual(auth.devices(), []);
  assert.deepEqual(server.status().clients, []);
  assert.equal(options.downloads(), ctx.electron.app.getPath('downloads'));
  const { windows } = ctx.first('createAlertCentre').args[0];
  const before = ctx.windows.length;
  windows.openNotifications();
  assert.equal(ctx.windows.length, before + 1);
  assert.equal(windows.ofNotifications(), ctx.windows.at(-1));
});

test('the open questions are the ones of the live sessions, and of no session that ended', async () => {
  const row = (/** @type {string} */ id) => ({ sessionId: id, folder: '-asks', runtime: 'claude', projectPath: '/asks' });
  const ctx = await h.bootMain({
    before: () => db().setSetting('global', { showOpenQuestions: true, agentTextComputer: true }),
    stubs: {
      'db.getCachedSessionInfo': row,
      // The transcript worker is not started: every session's transcript would end with a question.
      'transcript-reads.createTranscriptReads': () => ({
        openQuestion: async (/** @type {{ sessionId: string }} */ { sessionId }) => ({ stamp: '1', question: { callId: `call-${sessionId}`, text: 'Which port?', more: 0, at: 5 } }),
      }),
    },
  });
  assert.deepEqual(await ctx.invoke('get-open-questions'), []);
  /** @type {Map<string, import('./types').FakeSession>} */
  const sessions = ctx.first('init', 'session-cache').args[0].activeSessions;
  sessions.set('asking', { runtime: 'claude', projectPath: '/asks', _needsAttention: true });
  sessions.set('ended', { runtime: 'claude', projectPath: '/asks', exited: true });
  const questions = h.list(await ctx.invoke('get-open-questions')).map((question) => h.record(question));
  assert.deepEqual(
    questions.map(({ sessionId, callId, text }) => [sessionId, callId, text]),
    [['asking', 'call-asking', 'Which port?']],
  );
  sessions.clear();
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's session alerts, and the paths of its code that depend on a setting
// being missing, a module failing or a window being gone. Run by
// test/main-process-alerts.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
/** @type {{ rows: Map<string, object>, meta: Map<string, object> }} */
const state = { rows: new Map(), meta: new Map() };
/** @returns {never} */
const failWith = (/** @type {unknown} */ error) => {
  throw error;
};
const stubs = {
  'db.getCachedSessionInfo': (/** @type {string} */ id) => state.rows.get(id) ?? h.real('db').getCachedSessionInfo(id),
  'db.getMeta': (/** @type {string} */ id) => state.meta.get(id) ?? h.real('db').getMeta(id),
  'db.searchFtsRecreated': false,
};
const fresh = (/** @type {Record<string, unknown>} */ extra = {}, /** @type {import('./types').BootOptions} */ more = {}) =>
  h.bootMain({
    stubs: { ...stubs, ...extra },
    ...more,
    before: (ctx) => {
      db().setSetting('global', {});
      more.before?.(ctx);
    },
  });
const mainOf = (/** @type {Ctx} */ ctx) =>
  h.need(
    ctx.windows.find((w) => w.loaded.some((f) => String(f).endsWith('index.html'))),
    'the main window',
  );
/** @returns {Map<string, import('./types').FakeSession>} */
const sessionsOf = (/** @type {Ctx} */ ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const noGlobal = () => db().deleteSetting('global');

test('somebody looks at a session when the focused window shows it and the user is not away', async () => {
  const ctx = await fresh();
  const looking = h.having(ctx.first('createLookingCheck').args[0], 'sessionWindow');
  const win = mainOf(ctx);
  assert.equal(looking.focusedWindow(), null);
  ctx.electron.BrowserWindow.focused = win;
  assert.equal(looking.focusedWindow(), win);
  assert.equal(looking.mainWindow(), win);
  const sidebar = new ctx.electron.BrowserWindow({ width: 380, height: 800 });
  win.webContents.emit('did-create-window', sidebar, { frameName: 'axiboard-sidebar' });
  ctx.electron.BrowserWindow.focused = sidebar;
  assert.equal(looking.focusedWindow(), win);
  assert.equal(looking.frontSessionId(), null);
  ctx.first('register', 'ipc/sessions').args[1].frontSessionId = 'front-1';
  assert.equal(looking.frontSessionId(), 'front-1');
  const own = new ctx.electron.BrowserWindow({ width: 800, height: 600 });
  Object.assign(ctx.first('createSessionWindows').result, { windowFor: (/** @type {string} */ id) => (id === 'in-window' ? own : null) });
  assert.equal(looking.sessionWindow('in-window'), own);
  assert.equal(looking.sessionWindow('elsewhere'), null);
  ctx.electron.BrowserWindow.focused = null;
});

test('an alert names the session as the lists do, on one short line', async () => {
  const ctx = await fresh();
  const { titleOf } = h.having(ctx.first('createSessionAlerts').args[0], 'titleOf');
  assert.equal(titleOf('none'), '');
  sessionsOf(ctx).set('live', { exited: false, _cliTitle: 'From the <b>CLI</b>\n title' });
  assert.equal(titleOf('live'), 'From the CLI title');
  state.rows.set('live', { aiTitle: '', summary: 'A summary' });
  assert.equal(titleOf('live'), 'A summary');
  state.rows.set('live', { aiTitle: 'AI title', summary: 'A summary' });
  assert.equal(titleOf('live'), 'AI title');
  state.meta.set('live', { name: 'My   name' });
  assert.equal(titleOf('live'), 'My name');
  state.meta.set('live', { name: 'x'.repeat(200) });
  assert.equal(h.need(titleOf('live')).length, 80);
  state.rows.clear();
  state.meta.clear();
  sessionsOf(ctx).clear();
});

test('a notification is shown unless the setting is off, and a click brings the session forward', async () => {
  const ctx = await fresh();
  const options = ctx.first('createDesktopNotifications').args[0];
  assert.equal(options.enabled(), true);
  db().setSetting('global', { desktopNotifications: false });
  assert.equal(options.enabled(), false);
  noGlobal();
  assert.equal(options.enabled(), true);
  db().setSetting('global', {});
  /** @type {string[]} */
  const opened = [];
  Object.assign(ctx.first('createSessionAlerts').result, {
    opened: (/** @type {string} */ id) => {
      opened.push(id);
    },
  });
  const win = mainOf(ctx);
  const own = new ctx.electron.BrowserWindow({ width: 800, height: 600 });
  own.state.minimized = true;
  Object.assign(ctx.first('createSessionWindows').result, { windowFor: (/** @type {string} */ id) => (id === 'own' ? own : null) });
  options.open('own');
  assert.equal(own.state.visible, true);
  assert.deepEqual(opened, ['own']);
  win.state.visible = false;
  await ctx.platformAs('linux', () => options.open('main-one'));
  assert.equal(win.state.visible, true);
  assert.deepEqual(win.webContents.sent.at(-1), ['open-session-alert', 'main-one']);
  assert.equal(ctx.app.focused, 0);
  await ctx.platformAs('darwin', () => options.open('main-two'));
  assert.deepEqual([ctx.app.focused, ctx.app.focusOptions], [1, { steal: true }]);
  const windows = ctx.windows.length;
  win.emit('closed');
  options.open('nobody');
  assert.equal(ctx.windows.length, windows + 1);
  ctx.electron.app.emit('browser-window-focus');
});

test('a theme change applies the theme, and what another part routes away never reaches the window', async () => {
  const ctx = await fresh();
  let applied = 0;
  Object.assign(ctx.first('createWindowTheme').result, {
    apply: () => {
      applied += 1;
    },
  });
  /** @type {typeof import('../../src/main/broadcast')} */
  const { emit } = require(h.src('broadcast.ts'));
  emit('global-settings-changed');
  emit('global-settings-changed', { changed: ['other'] });
  emit('global-settings-changed', {});
  assert.equal(applied, 0);
  emit('global-settings-changed', { changed: ['appTheme'] });
  assert.equal(applied, 1);
  const win = mainOf(ctx);
  win.webContents.sent.length = 0;
  emit('some-event', 1);
  assert.deepEqual(win.webContents.sent, [['some-event', 1]]);
  Object.assign(ctx.first('createSessionWindows').result, { routesAway: () => true });
  emit('some-event', 2);
  assert.equal(win.webContents.sent.length, 1);
});

test('without global settings the window saves its place, the quit dialog and the switches use their defaults', async () => {
  const ctx = await fresh();
  const win = mainOf(ctx);
  win.bounds = { x: 3, y: 4, width: 900, height: 700 };
  noGlobal();
  win.emit('move');
  await ctx.fire(500);
  assert.deepEqual(db().getSetting('global')?.windowBounds, { x: 3, y: 4, width: 900, height: 700 });
  noGlobal();
  win.emit('close', { preventDefault() {} });
  assert.equal(db().getSetting('global')?.windowBounds?.width, 900);
  noGlobal();
  assert.equal(h.having(ctx.first('createLspManager').args[0], 'isOn').isOn(), true);
  assert.equal(ctx.first('register', 'ipc/app').args[1].harnessEnabled('codex'), true);
  assert.equal(h.record(ctx.first('register', 'ipc/settings').args[1].effectiveSettings('/x')).agentSessions, true);
  assert.ok(ctx.first('register', 'app/open-terminal').args[1]().effectiveShellProfileId('/x'));
  const hcOff = await fresh({}, { before: noGlobal });
  assert.equal(h.record(hcOff.first('register', 'ipc/terminals').args[1].terminalEngineStatus).reason, 'herdr-core is not installed');
});

test('a destroyed window is left alone when the others close, and the quit dialog has no parent for it', async () => {
  const ctx = await fresh();
  const win = mainOf(ctx);
  /** @type {{ toolWindows: Map<string, unknown> }} */
  const { toolWindows } = ctx.first('createPageWindows').result;
  const live = new ctx.electron.BrowserWindow({ width: 1, height: 1 });
  const dead = new ctx.electron.BrowserWindow({ width: 1, height: 1 });
  dead.state.destroyed = true;
  toolWindows.set('live', live);
  toolWindows.set('dead', dead);
  sessionsOf(ctx).set('s', { exited: false, pty: { kill() {} } });
  win.state.destroyed = true;
  h.having(h.need(h.need(h.need(ctx.menu.built)[0].submenu).find((entry) => entry.label === 'Quit and Stop All Sessions…')), 'click').click();
  await ctx.flush();
  assert.equal(h.last(ctx.dialog.calls)[1], undefined);
  win.state.destroyed = false;
  win.emit('closed');
  assert.equal(live.state.destroyed, true);
  assert.equal(dead.state.destroyed, true);
  toolWindows.clear();
  sessionsOf(ctx).clear();
});

test('a plan move or a brief sync that fails is logged with its message, or with what it threw', async () => {
  const withMessage = await fresh({ 'projects.migrateAllPlans': () => failWith(new Error('plan broke')), 'projects.syncAllProjectBriefs': () => Promise.reject(new Error('brief broke')) });
  assert.ok(withMessage.logCalls.some(([, tag, text]) => tag === '[projects] plan move failed:' && text === 'plan broke'));
  await withMessage.until(() => withMessage.logCalls.some(([, tag, text]) => tag === '[projects] brief sync failed:' && text === 'brief broke'), 'the brief error');
  const plain = await fresh({ 'projects.migrateAllPlans': () => failWith('plain string'), 'projects.syncAllProjectBriefs': () => Promise.reject(new Error('')) });
  assert.ok(plain.logCalls.some(([, tag, text]) => tag === '[projects] plan move failed:' && text === 'plain string'));
  await plain.until(() => plain.logCalls.some(([, tag, text]) => tag === '[projects] brief sync failed:' && text === 'Error'), 'the brief error');
});

test('the trust of folders is recorded in the config of every Claude account that has one', async () => {
  /** @type {string[]} */
  const files = [];
  const ctx = await fresh({
    'claude-trust.recordTrust': async (/** @type {string[]} */ folders, /** @type {{ file: string }} */ options) => {
      files.push(options.file);
      return { ok: true, keys: [] };
    },
  });
  const withConfig = h.tmp('acct-with');
  const without = h.tmp('acct-without');
  fs.writeFileSync(path.join(withConfig, '.claude.json'), '{}');
  const accounts = ctx.first('createClaudeAccounts').result;
  accounts.remember(withConfig);
  accounts.remember(without);
  try {
    ctx.first('register', 'ipc/projects').args[1].trustFolders(['/some/folder']);
    await ctx.flush();
    assert.deepEqual(files, [path.join(os.homedir(), '.claude.json'), path.join(withConfig, '.claude.json')]);
  } finally {
    accounts.forget(withConfig);
    accounts.forget(without);
  }
});

test('the sidebar window opens where it was saved, or over the main window, and is named after the app', async () => {
  const ctx = await fresh();
  /** @type {{ title(): string; savedBounds(kind: string, spec: object, place: unknown): object; saveSettings(kind: string, patch: object): void; isQuitting(): boolean; openExternal(url: string): void }} */
  const options = h.having(ctx.first('createSidebarWindow').args[0], 'title', 'savedBounds', 'saveSettings', 'isQuitting', 'openExternal');
  assert.equal(options.title(), 'Axiboard · Sidebar');
  ctx.app.name = 'Axiboard-Test';
  assert.equal(options.title(), 'Axiboard-Test · Sidebar');
  const spec = { title: 'Sidebar', width: 380, height: 820 };
  const fallback = { x: 11, y: 12, height: 800 };
  const boundsNow = () => h.record(h.record(options.savedBounds('sidebar', spec, fallback)).bounds);
  const first = boundsNow();
  assert.deepEqual([first.x, first.y], [11, 12]);
  options.saveSettings('sidebar', { x: 30, y: 40, width: 400, height: 700 });
  const saved = boundsNow();
  assert.deepEqual([saved.width, saved.height], [400, 700]);
  assert.equal(options.isQuitting(), false);
  options.openExternal('https://example.test/side');
  assert.ok(ctx.electron.shell.opened.includes('https://example.test/side'));
});

test('the files of agents a phone sees are read when first asked, and an answer without files is empty', async () => {
  const ctx = await fresh();
  const listed = h.having(ctx.first('createListedFiles').args[0], 'pinnable');
  const entry = ctx.handler('get-memories');
  let reads = 0;
  entry.fn = () => {
    reads += 1;
    return {};
  };
  assert.deepEqual(listed.pinnable(), []);
  assert.deepEqual(listed.pinnable(), []);
  assert.equal(reads, 1);
  entry.fn = () => ({ global: { files: [{ filePath: '/g.md' }] }, projects: [{ files: [{ filePath: '/p.md' }] }, {}] });
  const methods = h.need(ctx.first('createRemoteApi').args[0].localMethods);
  assert.deepEqual(h.record(h.record(h.need(methods['get-memories'])()).global).files, [{ filePath: '/g.md' }]);
  assert.deepEqual(listed.pinnable(), ['/g.md', '/p.md']);
  assert.deepEqual(listed.listed(), ['/g.md', '/p.md']);
});

test('the stored text of an OpenCode session is known, written and cleared through the database', async () => {
  const ctx = await fresh();
  const { texts } = h.need(ctx.fakes.opencode.options);
  assert.equal(texts.has('oc-text'), false);
  texts.set('oc-text', true);
  assert.equal(texts.has('oc-text'), true);
  texts.set('oc-text', false);
  assert.equal(texts.has('oc-text'), false);
});

test('a start that is quit before the sessions of herdr-core are known never starts the MCP server', async () => {
  /** @type {((value?: unknown) => void) | undefined} */
  let release;
  /** @type {Promise<unknown>} */
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const ctx = await fresh(
    {},
    {
      before: (c) => {
        c.fakes.hc.found = { path: '/opt/hc', version: '1', source: 'path' };
        c.fakes.hc.gate = gate;
      },
    },
  );
  ctx.electron.app.emit('before-quit', { preventDefault() {} });
  h.need(release)();
  await ctx.flush();
  assert.deepEqual(ctx.fakes.control.starts, []);
  assert.ok(ctx.fakes.control.stops >= 1);
});

test('a switch of remote access with no error to read does not retry, and a watcher that cannot close is skipped', async () => {
  const ctx = await fresh();
  const remote = ctx.first('register', 'ipc/remote').args[1]();
  db().setSetting('remoteAccess', { enabled: true, port: 47210 });
  ctx.fakes.remote.results.push({ running: false });
  ctx.timers.forEach((t) => {
    t.cleared = true;
  });
  await remote.setRemoteAccessEnabled(true);
  assert.equal(
    ctx.timers.some((t) => !t.cleared && t.ms === 5000),
    false,
  );
  /** @type {{ setProjectsWatcher(watcher: object): void }} */
  const watchers = ctx.first('createProjectsWatcher').args[0]();
  let closed = 0;
  watchers.setProjectsWatcher({
    close() {
      closed += 1;
      throw new Error('already closed');
    },
  });
  watchers.setProjectsWatcher({
    close() {
      closed += 1;
    },
  });
  h.need(ctx.first('createSettingsPatcher').args[0].onHarnessesChanged)();
  assert.equal(closed, 2);
});

test('the disks and the shell wrappers a session needs are read from the app folders', async () => {
  const ctx = await fresh();
  /** @type {typeof import('../../src/main/projects')} */
  const projectsModule = require(h.src('projects.ts'));
  const created = h.record(await projectsModule.createProject({ name: 'Disk project' }));
  assert.ok(!created.error, String(created.error));
  const listed = ctx.first('createDiskUsage').args[0].listProjects();
  const mine = h.need(listed.find((p) => p.name === 'Disk project'));
  assert.deepEqual(mine.folders, []);
  const folder = h.tmp('disk');
  db().upsertProjectFolder({ projectId: String(mine.id), path: folder });
  assert.deepEqual(
    h.need(
      ctx
        .first('createDiskUsage')
        .args[0].listProjects()
        .find((p) => p.id === mine.id),
    ).folders,
    [folder],
  );
  const { shellEnvWrapperDir } = ctx.first('register', 'app/open-terminal').args[1]();
  const wrappers = shellEnvWrapperDir();
  assert.equal(shellEnvWrapperDir(), wrappers);
  assert.ok(JSON.stringify(wrappers).includes(path.join(db().DATA_DIR, 'shell-env')));
});

test('the small callbacks main writes forward to the module that does the work', async () => {
  const ctx = await fresh({ 'git-graph-service.ensureRepoWatch': (/** @type {string} */ dir) => `watching ${dir}`, 'projects.resolveScheduleLaunch': (/** @type {string} */ id) => ({ schedule: { id } }) });
  assert.equal(ctx.first('createFormatter').args[0].folderOf('/nowhere/file.ts'), null);
  assert.equal(h.having(ctx.first('createGitWindows', 'app/git-windows').args[1](), 'watchRepo').watchRepo('/repo'), 'watching /repo');
  const windowDeps = ctx.first('createSessionWindows').args[0];
  assert.equal(windowDeps.getMainWindow(), mainOf(ctx));
  assert.equal(windowDeps.quitting(), false);
  db().setSetting('global', {});
  windowDeps.changed();
  assert.equal(db().getSetting('global').openWindows, undefined, 'nothing is noted until the windows of the last run are open again');
  assert.equal(ctx.first('createWireSessionPty').args[0].sessions(), sessionsOf(ctx));
  assert.deepEqual(await ctx.first('createLicenseDocuments').args[0].openPath('/licenses/x.txt'), '');
  assert.ok(ctx.electron.shell.opened.includes('/licenses/x.txt'));
  /** @type {{ resolveScheduleLaunch(id: string): unknown; openTerminal(...args: unknown[]): unknown; onLaunched(...args: unknown[]): void }} */
  const launcher = h.having(ctx.first('createSessionLauncher').args[0], 'resolveScheduleLaunch', 'openTerminal', 'onLaunched');
  assert.deepEqual(launcher.resolveScheduleLaunch('sched'), { schedule: { id: 'sched' } });
  /** @type {unknown[][]} */
  const opened = [];
  ctx.handler('open-terminal').fn = (event, ...args) => {
    opened.push([event, ...args]);
    return { ok: true };
  };
  assert.deepEqual(launcher.openTerminal('a', 'b'), { ok: true });
  assert.deepEqual(opened, [[null, 'a', 'b']]);
  const win = mainOf(ctx);
  win.webContents.sent.length = 0;
  launcher.onLaunched();
  assert.ok(win.webContents.sent.some(([channel]) => channel === 'projects-changed' || channel === 'sessions-changed'));
});

test('a wake line and the caller check of OpenCode go to the squad delivery and the control core', async () => {
  const ctx = await fresh();
  const delivery = ctx.first('createSquadDelivery').result;
  const core = ctx.first('createSessionControl').result;
  /** @type {unknown[][]} */
  const seen = [];
  Object.assign(delivery, { enqueue: (/** @type {unknown[]} */ ...args) => seen.push(['enqueue', ...args]) });
  Object.assign(core, {
    checkCaller: (/** @type {string} */ id) => {
      seen.push(['check', id]);
      return 'caller-ok';
    },
  });
  h.need(ctx.first('createSessionControl').args[0].wake)('s1', 'read your messages');
  assert.equal(h.need(ctx.fakes.opencode.options).checkCaller('s2'), 'caller-ok');
  assert.deepEqual(seen, [
    ['enqueue', 's1', 'read your messages'],
    ['check', 's2'],
  ]);
});

test('the session cache looks in the projects folder of every Claude account, and a project folder opens in the file manager', async () => {
  const ctx = await fresh();
  const account = h.tmp('roots-account');
  const accounts = ctx.first('createClaudeAccounts').result;
  accounts.remember(account);
  try {
    const roots = h.having(ctx.first('init', 'session-cache').args[0], 'claudeRoots').claudeRoots();
    assert.deepEqual(roots, [path.join(os.homedir(), '.claude', 'projects'), path.join(account, 'projects')]);
  } finally {
    accounts.forget(account);
  }
  const deps = ctx.first('register', 'ipc/project-files').args[2]();
  assert.equal(await deps.openPath('/opened/folder'), '');
  assert.ok(ctx.electron.shell.opened.includes('/opened/folder'));
});

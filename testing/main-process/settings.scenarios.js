// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's language servers, harness switches, command catalog and prompt
// improver wiring, and the settings the sessions start with.
// Run by test/main-process-settings.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = require('./boot');

const db = () => require(h.src('db.ts'));
const state = { rows: new Map(), meta: new Map(), wsl: false, scanned: [], located: [], loginPath: '/usr/local/bin:/usr/bin' };
const stubs = {
  'db.getCachedSessionInfo': (id) => state.rows.get(id) ?? h.real('db').getCachedSessionInfo(id),
  'db.getMeta': (id) => state.meta.get(id) ?? h.real('db').getMeta(id),
  'shell-profiles.isWslShell': () => state.wsl,
  'claude-local-commands.scanClaudeLocal': (options) => { state.scanned.push(options); return []; },
  'session-version.versionsFor': ({ cli }) => ({ installed: `${cli}-installed`, session: `${cli}-session` }),
  'lsp/locate.locateServer': (server, context) => { state.located.push([server, context]); return null; },
  'lsp/locate.loginPath': async () => state.loginPath,
  'lsp/locate.serverPath': ({ login }) => `/servers:${login}`,
};
const fresh = (extra = {}) => h.bootMain({ before: () => db().setSetting('global', {}), stubs: { ...stubs, ...extra } });
const setGlobal = (value) => db().setSetting('global', value);

test('the language servers follow the switch, the data folder and the window that owns them', async () => {
  const ctx = await fresh();
  const projectServers = ctx.first('createProjectServers').args[0];
  const dataDir = path.join(ctx.electron.app.getPath('userData'), 'lsp');
  projectServers.locate({ id: 'ts' });
  assert.deepEqual(state.located.at(-1), [{ id: 'ts' }, { root: '', dataDir }]);
  assert.equal(fs.statSync(dataDir).isDirectory(), true);
  fs.rmSync(dataDir, { recursive: true });
  fs.writeFileSync(dataDir, 'in the way');
  projectServers.locate({ id: 'py' });
  assert.equal(state.located.at(-1)[1].dataDir, dataDir);
  fs.rmSync(dataDir);
  const manager = ctx.first('createLspManager').args[0];
  assert.equal(manager.isOn(), true);
  setGlobal({ languageServers: false });
  assert.equal(manager.isOn(), false);
  setGlobal({});
  manager.locate({ id: 'go' }, { root: '/p', dataDir: '/d' });
  assert.deepEqual(state.located.at(-1), [{ id: 'go' }, { root: '/p', dataDir: '/d' }]);
  const env = await manager.env();
  assert.equal(env.PATH, `/servers:${state.loginPath}`);
  assert.equal(manager.dataDir, dataDir);
});

test('a language server message goes to the window that owns the server, if it is still there', async () => {
  const ctx = await fresh();
  const manager = ctx.first('createLspManager').args[0];
  const sent = [];
  const target = { id: 41, destroyed: false, isDestroyed() { return this.destroyed; }, send: (...args) => sent.push(args) };
  ctx.allContents.push(target);
  manager.send(41, 'lsp-message', { a: 1 });
  target.destroyed = true;
  manager.send(41, 'lsp-message', { a: 2 });
  manager.send(99, 'lsp-message', { a: 3 });
  assert.deepEqual(sent, [['lsp-message', { a: 1 }]]);
  ctx.allContents.length = 0;
});

test('a window that asked for a language server is watched once, and its servers close with it', async () => {
  const ctx = await fresh();
  const { watchLspOwner, lspManager } = ctx.first('register', 'ipc/lsp').args[2]();
  const closed = [];
  lspManager.closeOwner = async (id) => { closed.push(id); };
  watchLspOwner(null);
  watchLspOwner(undefined);
  const { EventEmitter } = require('events');
  const sender = Object.assign(new EventEmitter(), { id: 7 });
  watchLspOwner(sender);
  watchLspOwner(sender);
  assert.equal(sender.listenerCount('destroyed'), 1);
  sender.emit('destroyed');
  assert.deepEqual(closed, [7]);
  watchLspOwner(sender);
  assert.equal(sender.listenerCount('destroyed'), 1);
});

test('a folder that joins a project turns its language servers on, unless they are off', async () => {
  const ctx = await fresh({ 'knowledge.folderChanged': () => {} });
  const handlers = ctx.recorded('onFolderChange', 'projects').map((call) => call.args[0]);
  assert.equal(handlers.length, 2);
  const lsp = handlers[1];
  const detected = [];
  const servers = ctx.first('createProjectServers').result;
  servers.ensureDetected = async (id, folders) => { detected.push([id, folders]); };
  lsp({ change: 'detached', projectId: 'p', folder: { path: '/a' } });
  lsp({ change: 'attached', projectId: 'p', folder: {} });
  lsp({ change: 'attached', projectId: 'p' });
  assert.deepEqual(detected, []);
  lsp({ change: 'attached', projectId: 'p', folder: { path: '/a' } });
  assert.deepEqual(detected, [['p', ['/a']]]);
  setGlobal({ languageServers: false });
  lsp({ change: 'attached', projectId: 'p', folder: { path: '/b' } });
  assert.equal(detected.length, 1);
  setGlobal({});
  servers.ensureDetected = async () => { throw new Error('no server'); };
  lsp({ change: 'attached', projectId: 'p', folder: { path: '/c' } });
  await ctx.flush();
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'warn' && text === '[lsp] detection failed: no server'));
});

test('the code graph is refreshed when the git graph says a repository changed', async () => {
  const refreshed = [];
  const ctx = await fresh({ 'knowledge.scheduleRefresh': (dir) => { refreshed.push(dir); } });
  const { emit } = require(h.src('broadcast.ts'));
  emit('git-graph-repo-changed', '/repo');
  emit('git-graph-repo-changed', 42);
  emit('something-else', '/repo');
  assert.deepEqual(refreshed, ['/repo']);
  assert.ok(ctx);
});

test('switching the language servers off stops them and tells every open window', async () => {
  const ctx = await fresh();
  const { onLanguageServers } = ctx.first('createSettingsPatcher').args[0];
  const stopped = [];
  ctx.first('createLspManager').result.stopAll = async () => { stopped.push(true); };
  const live = { id: 1, isDestroyed: () => false, sent: [], send(...args) { this.sent.push(args); } };
  const dead = { id: 2, isDestroyed: () => true, sent: [], send(...args) { this.sent.push(args); } };
  ctx.allContents.push(live, dead);
  await onLanguageServers(false);
  await onLanguageServers(1);
  assert.equal(stopped.length, 1);
  assert.deepEqual(live.sent, [['language-servers-changed', false], ['language-servers-changed', true]]);
  assert.deepEqual(dead.sent, []);
  ctx.allContents.length = 0;
});

test('the settings patch saves through main, tells OpenCode, and rewrites the guard rules for the global one', async () => {
  const ctx = await fresh();
  const options = ctx.first('createSettingsPatcher').args[0];
  options.setSetting('project:/p', { shellProfile: 'zsh' });
  assert.deepEqual(db().getSetting('project:/p'), { shellProfile: 'zsh' });
  const settingsChanged = ctx.fakes.opencode.calls.filter(([name]) => name === 'settingsChanged').length;
  assert.equal(settingsChanged, 1);
  options.setSetting('global', { permissionMode: 'default' });
  assert.equal(ctx.fakes.opencode.calls.filter(([name]) => name === 'settingsChanged').length, 2);
  assert.deepEqual(db().getSetting('global'), { permissionMode: 'default' });
  assert.deepEqual(options.harnessIds(), options.launchableHarnessIds());
  assert.ok(options.launchableHarnessIds().includes('claude'));
  assert.ok((await options.shellProfileIds()).length > 0);
  // The global settings are read and written in one transaction of the database: a write that fails in it is rolled back.
  assert.equal(options.withTransaction(() => 'inside'), 'inside');
  assert.throws(() => options.withTransaction(() => {
    options.setSetting('global', { permissionMode: 'bypass' });
    throw new Error('the write did not finish');
  }), /did not finish/);
  assert.deepEqual(db().getSetting('global'), { permissionMode: 'default' });
  setGlobal({});
});

test('a harness switched on or off restarts the watchers and tells the windows', async () => {
  const ctx = await fresh();
  const options = ctx.first('createSettingsPatcher').args[0];
  const events = ctx.fakes.remote.events;
  events.length = 0;
  options.onHarnessesChanged();
  assert.ok(events.some(([channel]) => channel === 'harnesses-changed'));
  assert.ok(!ctx.logCalls.some(([level, tag]) => level === 'error' && tag === '[harness-toggle]'));
  const failing = await fresh({ 'session-cache.reconcileCacheFromFilesystem': () => { throw new Error('disk gone'); } });
  failing.first('createSettingsPatcher').args[0].onHarnessesChanged();
  assert.deepEqual(failing.logCalls.find(([, tag]) => tag === '[harness-toggle]').slice(0, 3), ['error', '[harness-toggle]', 'disk gone']);
});

test('a harness is enabled unless the global settings disable it', async () => {
  const ctx = await fresh();
  const settings = { ...ctx.first('register', 'ipc/settings').args[1] };
  const { harnessEnabled } = ctx.first('register', 'ipc/app').args[1];
  settings.harnessEnabled = harnessEnabled;
  assert.equal(settings.disabledHarnessIds().size, 0);
  assert.equal(settings.harnessEnabled('codex'), true);
  setGlobal({ disabledHarnesses: ['codex', 'claude'] });
  assert.deepEqual([...settings.disabledHarnessIds()], ['codex', 'claude']);
  assert.equal(settings.harnessEnabled('codex'), false);
  assert.equal(settings.harnessEnabled(null), false);
  assert.equal(settings.harnessEnabled(undefined), false);
  assert.equal(settings.harnessEnabled('opencode'), true);
  setGlobal({});
  assert.equal(settings.harnessEnabled(null), true);
  const launcher = ctx.first('createSessionControl').args[0];
  setGlobal({ disabledHarnesses: ['codex'] });
  assert.equal(launcher.isCliEnabled('codex'), false);
  assert.equal(launcher.isCliEnabled('claude'), true);
  setGlobal({});
});

test('the settings in force for a folder are the defaults, the global ones and the project ones', async () => {
  const ctx = await fresh();
  const { effectiveSettings } = ctx.first('register', 'ipc/settings').args[1];
  const defaults = effectiveSettings(null);
  setGlobal({ shellProfile: 'bash' });
  db().setSetting('project:/work/a', { shellProfile: 'fish' });
  assert.equal(effectiveSettings('/work/other').shellProfile, 'bash');
  assert.equal(effectiveSettings('/work/a').shellProfile, 'fish');
  assert.notEqual(defaults.shellProfile, undefined);
  const profileOf = ctx.first('register', 'app/open-terminal').args[1]().effectiveShellProfileId;
  assert.equal(profileOf('/work/a'), 'fish');
  assert.equal(profileOf('/work/other'), 'bash');
  assert.equal(profileOf(null), 'bash');
  setGlobal({ shellProfile: null });
  assert.equal(profileOf('/work/other'), ctx.first('register', 'app/open-terminal').args[1]().effectiveShellProfileId(null));
  db().setSetting('project:/work/a', { shellProfile: null });
  assert.equal(profileOf('/work/a'), profileOf(null));
  db().deleteSetting('project:/work/a');
  const tasks = ctx.first('createTaskManager').args[0];
  setGlobal({ shellProfile: 'bash' });
  assert.equal(tasks.getShellProfile('/work/other').id, 'bash');
  assert.deepEqual(tasks.resolveWorktreeParent('/not/a/worktree'), null);
  assert.equal(tasks.baseEnv, ctx.first('register', 'ipc/app').args[1].cleanPtyEnv);
  setGlobal({});
});

test('the command catalog reads the user commands of the right Claude account, and the docs of the CLI installed', async () => {
  const ctx = await fresh();
  const catalog = ctx.first('createCommandCatalog').args[0];
  catalog.localScanners.claude({ cwd: '/w', addDirs: ['/x'] });
  assert.deepEqual(state.scanned.at(-1), { cwd: '/w', addDirs: ['/x'] });
  catalog.localScanners.claude({ cwd: '/w', configDir: '/cfg' });
  assert.equal(state.scanned.at(-1).env.CLAUDE_CONFIG_DIR, '/cfg');
  catalog.localScanners.claude({ cwd: '/w', configDir: null });
  assert.equal(state.scanned.at(-1).env.CLAUDE_CONFIG_DIR, undefined);
  assert.equal('CLAUDE_CONFIG_DIR' in state.scanned.at(-1).env, true);
  assert.equal(catalog.versionsFor, stubs['session-version.versionsFor']);
  assert.equal(catalog.refreshed('claude'), null);
  const docs = ctx.first('createDocsRefresher').args[0];
  assert.equal(docs.versionOf('codex'), 'codex-installed');
  assert.equal((await docs.fetchImpl('https://example.test/x', { method: 'GET' })).url, 'https://example.test/x');
  assert.equal(docs.packed('claude'), ctx.first('createCommandCatalog').result.packed('claude'));
  ctx.stubs['session-version.versionsFor'] = () => ({});
  assert.equal(docs.versionOf('codex'), null);
  delete ctx.stubs['session-version.versionsFor'];
});

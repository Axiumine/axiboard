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

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
/** @type {{ rows: Map<string, object>, meta: Map<string, object>, wsl: boolean, scanned: { env?: NodeJS.ProcessEnv }[], located: unknown[][], loginPath: string }} */
const state = { rows: new Map(), meta: new Map(), wsl: false, scanned: [], located: [], loginPath: '/usr/local/bin:/usr/bin' };
const stubs = {
  'db.getCachedSessionInfo': (/** @type {string} */ id) => state.rows.get(id) ?? h.real('db').getCachedSessionInfo(id),
  'db.getMeta': (/** @type {string} */ id) => state.meta.get(id) ?? h.real('db').getMeta(id),
  'shell-profiles.isWslShell': () => state.wsl,
  'claude-local-commands.scanClaudeLocal': (/** @type {{ env?: NodeJS.ProcessEnv }} */ options) => {
    state.scanned.push(options);
    return [];
  },
  'session-version.versionsFor': (/** @type {{ cli: string }} */ { cli }) => ({ installed: `${cli}-installed`, session: `${cli}-session` }),
  'lsp/locate.locateServer': (/** @type {unknown} */ server, /** @type {unknown} */ context) => {
    state.located.push([server, context]);
    return null;
  },
  'lsp/locate.loginPath': async () => state.loginPath,
  'lsp/locate.serverPath': (/** @type {{ login: string }} */ { login }) => `/servers:${login}`,
};
const fresh = (/** @type {Record<string, unknown>} */ extra = {}) => h.bootMain({ before: () => db().setSetting('global', {}), stubs: { ...stubs, ...extra } });
const setGlobal = (/** @type {object} */ value) => db().setSetting('global', value);

test('the language servers follow the switch, the data folder and the window that owns them', async () => {
  const ctx = await fresh();
  /** @type {{ locate(server: { id: string }): unknown }} */
  const projectServers = h.having(ctx.first('createProjectServers').args[0], 'locate');
  const dataDir = path.join(ctx.electron.app.getPath('userData'), 'lsp');
  projectServers.locate({ id: 'ts' });
  assert.deepEqual(state.located.at(-1), [{ id: 'ts' }, { root: '', dataDir }]);
  assert.equal(fs.statSync(dataDir).isDirectory(), true);
  fs.rmSync(dataDir, { recursive: true });
  fs.writeFileSync(dataDir, 'in the way');
  projectServers.locate({ id: 'py' });
  assert.equal(h.record(h.last(state.located)[1]).dataDir, dataDir);
  fs.rmSync(dataDir);
  /** @type {{ isOn(): boolean; locate(server: { id: string }, context: { root: string; dataDir: string }): unknown; env(): unknown; dataDir: string }} */
  const manager = h.having(ctx.first('createLspManager').args[0], 'isOn', 'locate', 'env', 'dataDir');
  assert.equal(manager.isOn(), true);
  setGlobal({ languageServers: false });
  assert.equal(manager.isOn(), false);
  setGlobal({});
  manager.locate({ id: 'go' }, { root: '/p', dataDir: '/d' });
  assert.deepEqual(state.located.at(-1), [{ id: 'go' }, { root: '/p', dataDir: '/d' }]);
  const env = await manager.env();
  assert.equal(h.record(env).PATH, `/servers:${state.loginPath}`);
  assert.equal(manager.dataDir, dataDir);
});

test('a language server message goes to the window that owns the server, if it is still there', async () => {
  const ctx = await fresh();
  const manager = h.having(ctx.first('createLspManager').args[0], 'send');
  /** @type {unknown[][]} */
  const sent = [];
  const target = {
    id: 41,
    destroyed: false,
    isDestroyed() {
      return this.destroyed;
    },
    send: (/** @type {unknown[]} */ ...args) => sent.push(args),
  };
  ctx.allContents.push(target);
  manager.send(41, 'lsp-message', { a: 1 });
  target.destroyed = true;
  manager.send(41, 'lsp-message', { a: 2 });
  manager.send(99, 'lsp-message', { a: 3 });
  assert.deepEqual(sent, [['lsp-message', { a: 1 }]]);
  ctx.allContents.length = 0;
});

test("what a server says for a paired device reaches no window, and a device's graph question goes to the project", async () => {
  /** @type {unknown[][]} */
  const asked = [];
  const ctx = await fresh({
    'knowledge.query': (/** @type {unknown[]} */ ...args) => {
      asked.push(args);
      return 'rows';
    },
  });
  const manager = h.having(ctx.first('createLspManager').args[0], 'send');
  /** @type {typeof import('../../src/main/lsp/headless')} */
  const { DEVICE_OWNER } = require(h.src('lsp/headless.ts'));
  /** @type {unknown[]} */
  const sent = [];
  ctx.allContents.push({ id: DEVICE_OWNER, isDestroyed: () => false, send: (/** @type {unknown[]} */ ...args) => sent.push(args) });
  manager.send(DEVICE_OWNER, 'lsp-state', 's1', { state: 'ready' });
  assert.deepEqual(sent, []);
  ctx.allContents.length = 0;
  /** @type {import('../../src/main/lsp/device-code').CodeHost['graph']} */
  const graph = ctx.first('createLspWiring').result.codeHost.graph;
  assert.equal(graph.folderOf('/no/project/holds/this.ts'), null);
  assert.equal(await graph.query('p', '/p', 'search_graph', { limit: 1 }), 'rows');
  assert.deepEqual(asked, [['p', '/p', 'search_graph', { limit: 1 }]]);
});

test('what a server says for a window of Axiboard Server goes to every listener, not to a window of the app', async () => {
  const ctx = await fresh();
  const manager = h.having(ctx.first('createLspManager').args[0], 'send');
  /** @type {typeof import('../../src/main/broadcast')} */
  const { addSink } = require(h.src('broadcast.ts'));
  /** @type {unknown[][]} */
  const heard = [];
  const stop = addSink((channel, args) => {
    if (channel === 'lsp-state') heard.push(args);
  });
  /** @type {typeof import('../../src/main/lsp/headless')} */
  const { SERVER_OWNERS } = require(h.src('lsp/headless.ts'));
  manager.send(SERVER_OWNERS - 1, 'lsp-state', 's1', { state: 'ready' });
  stop();
  assert.deepEqual(heard, [['s1', { state: 'ready' }]]);
});

test('a window that asked for a language server is watched once, and its servers close with it', async () => {
  const ctx = await fresh();
  /** @type {{ watchLspOwner(sender: { id: number } | null | undefined): void; lspManager: object }} */
  const { watchLspOwner, lspManager } = ctx.first('register', 'ipc/lsp').args[2]();
  /** @type {number[]} */
  const closed = [];
  Object.assign(lspManager, {
    closeOwner: async (/** @type {number} */ id) => {
      closed.push(id);
    },
  });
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
  /** @type {import('./types').Loose<[{ change: string; projectId: string; folder?: { path?: string } }]>} */
  const lsp = handlers[1];
  /** @type {unknown[][]} */
  const detected = [];
  /** @type {{ ensureDetected(id: string, folders?: string[]): Promise<unknown> }} */
  const servers = ctx.first('createProjectServers').result;
  servers.ensureDetected = async (id, folders) => {
    detected.push([id, folders]);
  };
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
  servers.ensureDetected = async () => {
    throw new Error('no server');
  };
  lsp({ change: 'attached', projectId: 'p', folder: { path: '/c' } });
  await ctx.flush();
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'warn' && text === '[lsp] detection failed: no server'));
});

test('the code graph is refreshed when the git graph says a repository changed', async () => {
  /** @type {string[]} */
  const refreshed = [];
  const ctx = await fresh({
    'knowledge.scheduleRefresh': (/** @type {string} */ dir) => {
      refreshed.push(dir);
    },
  });
  /** @type {typeof import('../../src/main/broadcast')} */
  const { emit } = require(h.src('broadcast.ts'));
  emit('git-graph-repo-changed', '/repo');
  emit('git-graph-repo-changed', 42);
  emit('something-else', '/repo');
  assert.deepEqual(refreshed, ['/repo']);
  assert.ok(ctx);
});

test('a code graph that cannot be dropped with its deleted project is logged', async () => {
  const ctx = await fresh({
    'knowledge.projectDeleted': async () => {
      throw new Error('graph busy');
    },
  });
  // The first listener added while knowledge is put together is the one of app/knowledge-wiring.ts.
  const at = ctx.calls.indexOf(ctx.first('createKnowledge'));
  const listener = h.need(ctx.recorded('onProjectDeleted', 'projects').find((call) => ctx.calls.indexOf(call) > at));
  listener.args[0]({ projectId: 'p', root: '/p' });
  await ctx.flush();
  assert.ok(ctx.logCalls.some(([level, text, why]) => level === 'warn' && text === '[knowledge] project deleted' && why === 'graph busy'));
});

test('switching the language servers off stops them and tells every open window', async () => {
  const ctx = await fresh();
  /** @type {{ onLanguageServers(enabled: unknown): unknown }} */
  const { onLanguageServers } = h.having(ctx.first('createSettingsPatcher').args[0], 'onLanguageServers');
  /** @type {boolean[]} */
  const stopped = [];
  ctx.first('createLspManager').result.stopAll = async () => {
    stopped.push(true);
  };
  const contents = (/** @type {number} */ id, /** @type {boolean} */ destroyed) => {
    /** @type {unknown[][]} */
    const sent = [];
    return {
      id,
      isDestroyed: () => destroyed,
      sent,
      send: (/** @type {unknown[]} */ ...args) => {
        sent.push(args);
      },
    };
  };
  const live = contents(1, false);
  const dead = contents(2, true);
  ctx.allContents.push(live, dead);
  await onLanguageServers(false);
  await onLanguageServers(1);
  assert.equal(stopped.length, 1);
  assert.deepEqual(live.sent, [
    ['language-servers-changed', false],
    ['language-servers-changed', true],
  ]);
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
  assert.equal(
    options.withTransaction(() => 'inside'),
    'inside',
  );
  assert.throws(
    () =>
      options.withTransaction(() => {
        options.setSetting('global', { permissionMode: 'bypass' });
        throw new Error('the write did not finish');
      }),
    /did not finish/,
  );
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
  const failing = await fresh({
    'session-cache.reconcileCacheFromFilesystem': () => {
      throw new Error('disk gone');
    },
  });
  failing.first('createSettingsPatcher').args[0].onHarnessesChanged();
  assert.deepEqual(h.need(failing.logCalls.find(([, tag]) => tag === '[harness-toggle]')).slice(0, 3), ['error', '[harness-toggle]', 'disk gone']);
});

test('a CLI the user adds is kept apart from the global settings, told to the windows, and found by the launch', async () => {
  const ctx = await fresh();
  const events = ctx.fakes.remote.events;
  events.length = 0;
  const { id } = h.record(ctx.invoke('save-other-cli', null, { name: 'Mine', command: 'mine --fast' }));
  assert.deepEqual(db().getSetting('otherClis'), [{ id, name: 'Mine', command: 'mine --fast' }]);
  assert.deepEqual(db().getSetting('global'), {});
  assert.ok(events.some(([channel]) => channel === 'other-clis-changed'));
  const launchDeps = ctx.first('register', 'app/open-terminal').args[1]();
  assert.deepEqual(launchDeps.otherCli(id), { id, name: 'Mine', command: 'mine --fast' });
  ctx.invoke('remove-other-cli', id);
  assert.equal(launchDeps.otherCli(id), undefined);
});

test('a harness is enabled unless the global settings disable it', async () => {
  const ctx = await fresh();
  const { harnessEnabled } = ctx.first('register', 'ipc/app').args[1];
  /** @type {{ disabledHarnessIds(): Set<string>; harnessEnabled(harness: string | null | undefined): boolean }} */
  const settings = { ...ctx.first('register', 'ipc/settings').args[1], harnessEnabled };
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
  assert.equal(h.record(effectiveSettings('/work/other')).shellProfile, 'bash');
  assert.equal(h.record(effectiveSettings('/work/a')).shellProfile, 'fish');
  assert.notEqual(h.record(defaults).shellProfile, undefined);
  /** @type {import('./types').Loose<[string | null], string | null>} */
  const profileOf = ctx.first('register', 'app/open-terminal').args[1]().effectiveShellProfileId;
  assert.equal(profileOf('/work/a'), 'fish');
  assert.equal(profileOf('/work/other'), 'bash');
  assert.equal(profileOf(null), 'bash');
  setGlobal({ shellProfile: null });
  /** @type {{ effectiveShellProfileId(projectPath: string | null): string | null }} */
  const again = ctx.first('register', 'app/open-terminal').args[1]();
  assert.equal(profileOf('/work/other'), again.effectiveShellProfileId(null));
  db().setSetting('project:/work/a', { shellProfile: null });
  assert.equal(profileOf('/work/a'), profileOf(null));
  db().deleteSetting('project:/work/a');
  const tasks = h.having(ctx.first('createTaskManager').args[0], 'getShellProfile', 'resolveWorktreeParent', 'envFiles');
  setGlobal({ shellProfile: 'bash' });
  assert.equal(h.record(tasks.getShellProfile('/work/other')).id, 'bash');
  assert.deepEqual(tasks.resolveWorktreeParent('/not/a/worktree'), null);
  assert.deepEqual(tasks.envFiles('/not/a/project'), []);
  assert.equal(tasks.baseEnv, ctx.first('register', 'ipc/app').args[1].cleanPtyEnv);
  setGlobal({});
});

test('the command catalog reads the user commands of the right Claude account, and the docs of the CLI installed', async () => {
  const ctx = await fresh();
  /** @type {{ localScanners: { claude?(context: { cwd: string; addDirs?: string[]; configDir?: string | null }): unknown }; versionsFor?: unknown; refreshed?(harness: string): unknown }} */
  const catalog = h.having(h.need(ctx.first('createCommandCatalog').args[0]), 'localScanners');
  const scanners = h.having(catalog.localScanners, 'claude');
  scanners.claude({ cwd: '/w', addDirs: ['/x'] });
  assert.deepEqual(state.scanned.at(-1), { cwd: '/w', addDirs: ['/x'] });
  scanners.claude({ cwd: '/w', configDir: '/cfg' });
  const scannedEnv = () => h.need(h.last(state.scanned).env);
  assert.equal(scannedEnv().CLAUDE_CONFIG_DIR, '/cfg');
  scanners.claude({ cwd: '/w', configDir: null });
  assert.equal(scannedEnv().CLAUDE_CONFIG_DIR, undefined);
  assert.equal('CLAUDE_CONFIG_DIR' in scannedEnv(), true);
  assert.equal(catalog.versionsFor, stubs['session-version.versionsFor']);
  assert.equal(h.need(catalog.refreshed)('claude'), null);
  /** @type {{ versionOf(harness: string): string | null | undefined; fetchImpl(url: string, init: object): Promise<unknown>; packed(harness: string): unknown }} */
  const docs = h.having(h.need(ctx.first('createDocsRefresher').args[0]), 'versionOf', 'fetchImpl', 'packed');
  assert.equal(docs.versionOf('codex'), 'codex-installed');
  assert.equal(h.record(await docs.fetchImpl('https://example.test/x', { method: 'GET' })).url, 'https://example.test/x');
  assert.equal(docs.packed('claude'), ctx.first('createCommandCatalog').result.packed('claude'));
  ctx.stubs['session-version.versionsFor'] = () => ({});
  assert.equal(docs.versionOf('codex'), null);
  delete ctx.stubs['session-version.versionsFor'];
});

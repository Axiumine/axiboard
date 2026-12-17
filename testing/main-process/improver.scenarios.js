// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's prompt improver wiring: what it tells the improver about a session,
// its project, its shell and its Claude account. Run by test/main-process-improver.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const h = require('./boot');

const db = () => require(h.src('db.ts'));
const state = { rows: new Map(), meta: new Map(), wsl: false, envError: false, launch: null, launchError: false, account: null, entries: [] };
const failWith = (message) => { throw new Error(message); };
const stubs = {
  'db.getCachedSessionInfo': (id) => state.rows.get(id) ?? h.real('db').getCachedSessionInfo(id),
  'db.getMeta': (id) => state.meta.get(id) ?? h.real('db').getMeta(id),
  'shell-profiles.isWslShell': () => state.wsl,
  // The transcript worker is not started: what it would read at the end of the transcript is `state.entries`.
  'transcript-reads.createTranscriptReads': () => ({ recent: async () => ({ entries: state.entries, complete: true }) }),
  'projects.envFilesFor': async (projectId, projectPath) => (state.envError ? failWith('env broke') : [{ projectId, projectPath }]),
  'projects.launchContext': () => (state.launchError ? failWith('launch broke') : state.launch),
  'projects.claudeAccountOf': () => state.account,
};
const fresh = (extra = {}) => h.bootMain({ before: () => db().setSetting('global', {}), stubs: { ...stubs, ...extra } });
const improverOf = (ctx) => ctx.first('createPromptImprover').args[0];
const sessionsOf = (ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const reset = () => Object.assign(state, { wsl: false, envError: false, launch: null, launchError: false, account: null, entries: [] });

test('the improver reads its settings from the global ones and hides the session it makes', async () => {
  const ctx = await fresh();
  const options = improverOf(ctx);
  assert.equal(options.getSettings(), undefined);
  db().setSetting('global', { promptImprover: { cli: 'codex' } });
  assert.deepEqual(options.getSettings(), { cli: 'codex' });
  db().deleteSetting('global');
  assert.equal(options.getSettings(), undefined);
  assert.equal(options.tmpDir, ctx.electron.app.getPath('temp'));
  assert.match(options.newOpencodeId(), /^ses_/);
  db().setSetting('global', {});
  options.hideSession('hidden-1');
  assert.equal(db().getMeta('hidden-1').archived, 1);
});

test('a plain terminal gives the improver nothing but that it is one', async () => {
  const ctx = await fresh();
  const context = await improverOf(ctx).getContext('anything', 'terminal');
  assert.equal(context.isPlainTerminal, true);
  assert.deepEqual([context.version, context.entries, context.readEntries], ['', [], undefined]);
});

test('a session with no project is improved from its folder, its catalog and its transcript', async () => {
  reset();
  const ctx = await fresh();
  const options = improverOf(ctx);
  const catalog = ctx.first('createCommandCatalog').result;
  catalog.forSession = () => ({ version: { session: '1.2.3', installed: '1.0.0' }, entries: [{ name: '/x' }] });
  sessionsOf(ctx).set('s1', { runtime: 'claude', projectPath: '/work/app', realSessionId: 'real-1' });
  state.rows.set('real-1', { sessionId: 'real-1', folder: '-work-app', runtime: 'claude', projectPath: '/work/app' });
  state.entries = [{ type: 'user' }];
  const context = await options.getContext('s1', null);
  assert.deepEqual([context.runtime, context.isPlainTerminal, context.projectPath, context.project, context.version], ['claude', false, '/work/app', 'app', '1.2.3']);
  assert.deepEqual(context.entries, [{ name: '/x' }]);
  assert.deepEqual(await context.readEntries(), [{ type: 'user' }]);
  assert.deepEqual(context.launch.envFiles, []);
  assert.equal(context.launch.accountPrefix, '');
  assert.deepEqual(context.launch.extraArgs, [...(context.launch.extraArgs)]);
  assert.equal(typeof context.launch.shell, 'string');
  assert.deepEqual(Object.keys(context.env).filter((name) => name.startsWith('AXIBOARD_MCP_TOKEN')), []);
  catalog.forSession = () => ({ version: { installed: '1.0.0' }, entries: [] });
  assert.equal((await options.getContext('s1', null)).version, '1.0.0');
  catalog.forSession = () => ({ version: null, entries: null });
  const bare = await options.getContext('s1', null);
  assert.deepEqual([bare.version, bare.entries], ['', []]);
  catalog.forSession = () => null;
  assert.equal((await options.getContext('s1', null)).version, '');
  sessionsOf(ctx).clear();
});

test('a session without a row or a folder gets the home folder and no transcript reader', async () => {
  reset();
  const ctx = await fresh();
  const catalog = ctx.first('createCommandCatalog').result;
  catalog.forSession = () => failWith('no catalog');
  const context = await improverOf(ctx).getContext('unknown-session', 'codex');
  assert.deepEqual([context.runtime, context.projectPath, context.project, context.readEntries], ['codex', os.homedir(), path.basename(os.homedir()), undefined]);
  assert.ok(ctx.logCalls.some(([level, text, why]) => level === 'warn' && text === '[cli-run] catalog' && why === 'no catalog'));
});

test('a session of a project gets the project environment, its files and no token from it', async () => {
  reset();
  const ctx = await fresh();
  const options = improverOf(ctx);
  state.meta.set('proj-session', { projectId: 'proj-1' });
  state.meta.set('real-proj', { projectId: 'proj-2' });
  state.meta.set('real-without-project', {});
  state.launch = { addDirs: ['/more'], env: { KEPT: '1', AXIBOARD_MCP_TOKEN_abc: 'secret', axiboard_mcp_token_x: 'secret' } };
  const context = await options.getContext('proj-session', 'claude');
  assert.deepEqual(context.launch.envFiles, [{ projectId: 'proj-1', projectPath: os.homedir() }]);
  assert.equal(context.env.KEPT, '1');
  assert.deepEqual(Object.keys(context.env).filter((name) => name.toUpperCase().startsWith('AXIBOARD_MCP_TOKEN')), []);
  sessionsOf(ctx).set('temp-id', { runtime: 'claude', realSessionId: 'real-proj', projectPath: '/p' });
  assert.deepEqual((await options.getContext('temp-id', null)).launch.envFiles, [{ projectId: 'proj-2', projectPath: '/p' }]);
  sessionsOf(ctx).set('temp-without', { runtime: 'claude', realSessionId: 'real-without-project', projectPath: '/q' });
  state.meta.set('temp-without', { projectId: 'proj-3' });
  assert.deepEqual((await options.getContext('temp-without', null)).launch.envFiles, [{ projectId: 'proj-3', projectPath: '/q' }]);
  state.launch = { addDirs: [], env: { NOT_USED: '1' } };
  assert.equal(Object.hasOwn((await options.getContext('proj-session', null)).env, 'NOT_USED'), false);
  state.launch = null;
  await options.getContext('proj-session', null);
  state.launch = { addDirs: ['/x'] };
  assert.ok(await options.getContext('proj-session', null));
  state.envError = true;
  state.launchError = true;
  const failing = await options.getContext('proj-session', null);
  assert.deepEqual(failing.launch.envFiles, []);
  assert.ok(ctx.logCalls.some(([, text, why]) => text === '[cli-run] env files' && why === 'env broke'));
  assert.ok(ctx.logCalls.some(([, text, why]) => text === '[cli-run] launch context' && why === 'launch broke'));
  sessionsOf(ctx).clear();
});

test('a WSL shell is replaced by the automatic one, and the improver runs in the session account', async () => {
  reset();
  const ctx = await fresh();
  const options = improverOf(ctx);
  state.wsl = true;
  const wsl = await options.getContext('x', 'claude');
  state.wsl = false;
  const plain = await options.getContext('x', 'claude');
  assert.equal(wsl.launch.shell, require(h.src('shell-profiles.ts')).resolveShell('auto').path);
  assert.equal(typeof plain.launch.shell, 'string');
  const other = h.tmp('account');
  const accounts = ctx.first('createClaudeAccounts').result;
  assert.equal((await options.getContext('x', 'claude')).launch.accountPrefix, '');
  accounts.remember(other);
  try {
    sessionsOf(ctx).set('with-account', { runtime: 'claude', claudeAccount: other, projectPath: '/p' });
    const own = await options.getContext('with-account', null);
    assert.ok(own.launch.accountPrefix.includes(other));
    state.meta.set('with-project', { projectId: 'pa' });
    state.account = other;
    const fromProject = await options.getContext('with-project', 'claude');
    assert.ok(fromProject.launch.accountPrefix.includes(other));
    state.account = '/not/an/account';
    assert.equal((await options.getContext('with-project', 'claude')).launch.accountPrefix, '');
    state.account = null;
    assert.equal((await options.getContext('with-project', 'claude')).launch.accountPrefix, '');
    assert.equal((await options.getContext('x', 'claude')).launch.accountPrefix, '');
  } finally {
    accounts.forget(other);
    sessionsOf(ctx).clear();
  }
});

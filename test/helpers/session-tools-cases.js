// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Parts of the cases of session-tools.test.js.

const assert = require('node:assert/strict');

/** Refused before anything is made: nothing waits, starts or changes. The old token was not replaced. */
async function refusedBeforeAnything({ world, app, traces, nothing: NOTHING }) {
  const { db } = world;
  const refusals = [
    [{ customArgs: '--a\n--b' }, 'customArgs must not contain newlines'],
    [{ customArgs: '--a\r--b', preLaunchCmd: 'a\nb' }, 'customArgs must not contain newlines'],
    [{ preLaunchCmd: 'env A=1\r\nrm x' }, 'preLaunchCmd must not contain newlines'],
    [{ folder: world.at('missing') }, `project directory no longer exists: ${world.at('missing')}`],
  ];
  app.hooks = Object.fromEntries(
    ['envFiles', 'trust', 'ide', 'graph', 'ideFails'].map((name) => [
      name,
      () => {
        throw new Error(`${name} came first`);
      },
    ]),
  );
  for (const [options, error] of refusals) {
    for (const runtime of ['claude', 'codex', 'opencode']) {
      assert.deepEqual(world.plain(await app.open('refused', { runtime, projectId: 'p1', ...options })), { ok: false, error });
      assert.deepEqual(await traces('refused'), NOTHING);
    }
  }
  world.index('archived');
  db.setArchived('archived', 1);
  assert.match((await app.open('archived', { isNew: false })).error, /archived/);
  assert.deepEqual(await traces('archived'), NOTHING);
  const { getHarness } = app.context;
  for (const [change, options, error] of [
    [{ buildLaunchArgs: undefined }, {}, 'Claude sessions cannot be launched yet'],
    [{ canFork: false }, { forkFrom: 'x' }, 'Claude sessions cannot be forked yet'],
  ]) {
    app.context.getHarness = (id) => ({ ...getHarness(id), ...change });
    // Of several reasons, the first is still the same.
    assert.deepEqual(world.plain(await app.open('refused', { projectId: 'p1', customArgs: 'a\nb', ...options })), { ok: false, error });
    assert.deepEqual(await traces('refused'), NOTHING);
  }
  app.context.getHarness = getHarness;
  const { mainWindow } = app.context;
  app.context.mainWindow = null;
  assert.equal((await app.open('refused')).error, 'no window');
  app.context.mainWindow = mainWindow;
  assert.deepEqual(await traces('refused'), NOTHING);
  app.hooks = {};
  // A plain terminal has neither.
  assert.equal((await app.open('terminal', { type: 'terminal', customArgs: 'a\nb', preLaunchCmd: 'a\nb' })).ok, true);
}

/** The check for a session started by another one, after the IDE server started. */
async function childRefusedWhileReconnecting({ world, app }) {
  const { folders } = world;
  for (const runtime of ['claude', 'codex']) {
    const id = `child-${runtime}`;
    const old = app.tokens.issue(id);
    let ide = 0;
    app.hooks = {
      ide: () => {
        ide = world.locks().length;
      },
    };
    app.context.hcEngine = { isConnected: () => false, reconnectIfLost() {} };
    const result = await app.handlers['open-terminal'](null, id, folders.app, true, { runtime, launch: { launchedBy: 'lead', squadId: 'sq', squadName: 'one' } });
    app.context.hcEngine = null;
    assert.match(result.error, /reconnecting to herdr-core/);
    assert.equal(ide, runtime === 'claude' ? 1 : 0);
    assert.deepEqual([world.files(), await world.settledLocks([]), app.activeSessions.has(id)], [['lead.json'], [], false]);
    assert.equal(app.tokens.resolve(old), id, 'nothing was made, so nothing was replaced');
  }
  app.hooks = {};
}

/** Waits that fail: the session starts, as it always did. */
async function startsWhenWaitsFail({ world, app, traces, nothing: NOTHING, fail }) {
  const { bridge } = world;
  for (const [hooks, logged] of [
    [{ envFiles: fail }, /environment files failed/],
    [{ ide: fail }, /Failed to start MCP server/],
    [{ ideFails: fail }, /Failed to start MCP server/],
    [{ graph: fail }, null],
  ]) {
    app.hooks = hooks;
    const id = `waited-${Object.keys(hooks)[0]}`;
    app.errors.length = 0;
    assert.equal(Object.keys(world.serversOf(await app.cli(id, { projectId: 'p1' }))).at(-1), 'axiboard', id);
    assert.equal(app.errors.length, logged ? 1 : 0, id);
    if (logged) assert.match(app.errors[0], logged);
    app.hooks = {};
    await app.exit(id);
    if (hooks.ide) bridge.shutdownMcpServer(id); // the test's own failure came after the server had started
    assert.deepEqual(await traces(id), NOTHING, id);
  }
}

/** An id that cannot be a file name, then an undoing that fails: the session still starts. */
async function unusableIdsAndFailedUndo({ world, app, replace, broken }) {
  const { db, fs, folders, at } = world;
  // An id that cannot be a file name, which is nothing to Codex.
  world.setGraph(true);
  for (const id of ['a.b', '../escape', 'two words', 'à']) {
    const claude = await app.cli(id, { projectId: 'p1', mcpEmulation: false });
    assert.deepEqual(Object.keys(world.serversOf(claude)), ['codebase-memory-mcp'], id);
    assert.deepEqual([world.files(), world.hashOf(id), app.errors.length], [[], null, 1], id);
    app.errors.length = 0;
    await app.exit(id);
    const codex = await app.cli(id, { runtime: 'codex' });
    assert.equal((await world.use(codex, 'list_projects')).length, 1, id);
    await app.exit(id);
  }
  assert.equal(fs.readdirSync(at('user data')).filter((name) => name.includes('escape')).length, 0);

  // When even the undoing fails, the session still starts.
  const undoAll = ['setControlTokenHash', 'clearControlTokenHash'].map((key) => replace(db, key, () => () => broken('database is locked')));
  assert.equal((await app.open('unlucky', { folder: folders.other })).ok, true);
  for (const undo of undoAll) undo();
  assert.deepEqual([world.files(), world.hashOf('unlucky')], [[], null]);
  assert.ok(app.errors.length >= 1);
}

module.exports = { refusedBeforeAnything, childRefusedWhileReconnecting, startsWhenWaitsFail, unusableIdsAndFailedUndo };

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
async function unusableIdsAndFailedUndo({ world, app }) {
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

/** A launch that fails as `hooks` make it, of a session that is new or had a token: nothing of it stays, and then it starts. */
async function failedLaunch({ world, app, traces, nothing: NOTHING }, { runtime, hooks, error, had, label }) {
  const { path } = world;
  const id = label.replace(/\W+/g, '-');
  let old = null;
  if (had) {
    world.index(id, runtime);
    old = app.tokens.issue(id);
  }
  let idePort = null;
  app.hooks = {
    ...hooks,
    ide: () => {
      [idePort] = world.locks().map((name) => Number(path.basename(name, '.lock')));
    },
  };
  const result = await app.open(id, { runtime, isNew: !had });
  app.hooks = {};
  if (runtime === 'claude') {
    await world.settledLocks([]);
    assert.deepEqual([idePort > 0, await world.knock(idePort)], [true, 'ECONNREFUSED'], label);
  }
  assert.equal(result.ok, false, label);
  assert.equal(result.error, error ?? 'Error spawning PTY: no [token], and [token]', label);
  assert.deepEqual(await traces(id), NOTHING, label);
  assert.equal(app.tokens.resolve(old), null, label);
  // It starts as usual once what failed works.
  assert.equal(world.serversOf(await app.cli(id, { runtime, isNew: !had })).axiboard.url, app.server.url(), label);
  await app.exit(id);
  assert.deepEqual(await traces(id), NOTHING, label);
}

// --- A launch that gets no tools ---

/** Replace a function until the returned call. */
function replace(owner, key, make) {
  const real = owner[key];
  owner[key] = make(real);
  return () => {
    owner[key] = real;
  };
}

function broken(text = 'it broke') {
  throw new Error(text);
}

// The steps of writing the file of the tools, which is Claude's alone.
const FILE_STEPS = ['mkdirSync', 'chmodSync', 'openSync', 'fchmodSync', 'writeFileSync', 'closeSync', 'renameSync'];

/** `fs[key]` failing on the files of the tools' folder; a close closes all the same. */
function failingFileStep({ fs, mcpDir }, key) {
  const isOurs = (file) => typeof file === 'number' || String(file).startsWith(mcpDir);
  return () =>
    replace(fs, key, (real) => (...args) => {
      if (!isOurs(args[0])) return real(...args);
      if (key === 'closeSync') real(...args);
      return broken(`${key} failed`);
    });
}

function serverFailures(app) {
  return {
    'the settings': () => replace(app.read('sessionTools.server.deps'), 'settingsFor', () => () => broken()),
    'the address': () => replace(app.server, 'url', () => () => broken()),
    'the random bytes': () => replace(app.tokens, 'issue', () => () => broken()),
  };
}

function databaseFailures(db, tokens) {
  return {
    'the database, before the token is stored': () => replace(db, 'setControlTokenHash', (real) => (id, hash) => (hash ? broken('database is locked') : real(id, hash))),
    'the database, after the token is stored': () =>
      replace(db, 'setControlTokenHash', (real) => (id, hash) => {
        real(id, hash);
        if (hash) broken('database is locked');
      }),
    'the row, once the token is stored': () =>
      replace(db, 'getMeta', (real) => (id) => {
        const row = real(id);
        return tokens.length ? broken(`no row for ${tokens}`) : row;
      }),
  };
}

/** Each way a launch can fail before it has its tools, as a call that breaks it and returns the undoing: any CLI's, and Claude's. */
function launchFailures({ world, app, tokens }) {
  const any = {
    ...serverFailures(app),
    ...databaseFailures(world.db, tokens),
    'the options': () =>
      replace(
        app.read('sessionTools.server'),
        'optionsFor',
        () =>
          (_id, { token }) =>
            broken(`no options for ${token}`),
      ),
  };
  return { any, claudeOnly: Object.fromEntries(FILE_STEPS.map((key) => [key, failingFileStep(world, key)])) };
}

function launchName({ runtime, what, graph, had }) {
  return [runtime, what, graph ? 'graph' : 'no graph', had ? 'resumed with a token' : 'new'].join(', ');
}

/** Every failing launch: a CLI, what fails, with a graph or not, new or resumed. */
function brokenLaunches({ any, claudeOnly }) {
  const cases = [];
  for (const runtime of ['claude', 'codex']) {
    for (const [what, breakIt] of Object.entries({ ...any, ...(runtime === 'claude' && claudeOnly) })) {
      for (const graph of [false, true]) {
        for (const had of [false, true]) cases.push({ runtime, what, breakIt, graph, had, label: launchName({ runtime, what, graph, had }) });
      }
    }
  }
  return cases;
}

/** What the CLI of a launch without the tools got: the graph, if there is one, and no token. */
function checkStartWithoutTools(world, app, { runtime, graph, label }) {
  const graphFile = world.at('user data', 'cbm', 'mcp-scout.json');
  const { env, labels } = app.started.at(-1);
  const cli = world.runCli(app.started.at(-1));
  assert.deepEqual(Object.keys(world.serversOf(cli)), graph ? ['codebase-memory-mcp'] : [], label);
  if (graph && runtime === 'claude') assert.equal(cli.args[cli.args.indexOf('--mcp-config') + 1], graphFile, label);
  assert.deepEqual([cli.token, world.tokenVars(env).length > 0, 'launchId' in labels && labels.launchId !== undefined], ['unset', false, false], label);
  assert.deepEqual(world.files(), [], label);
}

/** One launch with a step that fails: the session starts all the same, without the tools, and keeps the graph. */
async function launchWithoutTools({ world, app, tokens }, { runtime, what, breakIt, graph, had, label }) {
  const id = label.replace(/\W+/g, '-');
  world.setGraph(graph);
  if (had) world.index(id, runtime);
  const old = had ? app.tokens.issue(id) : null;
  const options = { runtime, projectId: 'p1', isNew: !had, mcpEmulation: false };
  tokens.length = 0;
  const spied = replace(app.tokens, 'issue', (real) => (sessionId) => {
    const token = real(sessionId);
    tokens.push(token);
    return token;
  });
  const undo = breakIt();
  const result = await app.open(id, options);
  undo();
  spied();
  const hasToken = FILE_STEPS.includes(what) || ['the row, once the token is stored', 'the options'].includes(what);
  assert.equal(tokens.length, hasToken ? 1 : 0, `${label}: it fails where it should`);
  assert.equal(result.ok, true, `${label}: ${result.error}`);
  checkStartWithoutTools(world, app, { runtime, graph, label });
  const beforeToken = ['the settings', 'the address'].includes(what);
  assert.equal(world.hashOf(id) !== null, had && beforeToken, label);
  assert.equal(app.tokens.resolve(old), had && beforeToken ? id : null, label);
  assert.equal(app.errors.length, 1, `${label}: ${app.errors}`);
  assert.match(app.errors[0], /starts without Axiboard's tools/, label);
  for (const secret of [...tokens, old].filter(Boolean)) assert.equal(app.shown().includes(secret), false, label);
  app.errors.length = 0;
  await app.exit(id);
}

module.exports = {
  refusedBeforeAnything,
  childRefusedWhileReconnecting,
  startsWhenWaitsFail,
  unusableIdsAndFailedUndo,
  failedLaunch,
  brokenLaunches,
  launchFailures,
  launchWithoutTools,
};

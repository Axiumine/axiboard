// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools in the sessions it starts, from the launch to the end of the session, over restarts of the
// app: what a launch that fails leaves, the exits, and where a token is. The app is test/helpers/session-tools-world.js;
// session-mcp-config.test.js has the details of the files.
const assert = require('node:assert/strict');
const { inApp } = require('./helpers/session-tools-world');

// --- When something fails ---

inApp('a launch that does not start leaves nothing, also one that had a token', async (world) => {
  const { db, folders, path, bridge } = world;
  const app = await world.start();
  const lead = await app.cli('lead', { mcpEmulation: false });
  const fail = () => { throw new Error('it broke'); };

  /** What there is of a session that is not running. */
  // The IDE bridge closes a server when it is told: its lock file goes a moment later.
  const traces = async id => [
    world.files().filter(name => name !== 'lead.json'), world.hashOf(id), await world.settledLocks([]), app.activeSessions.has(id), bridge.listPendingDiffs(),
  ];
  const NOTHING = [[], null, [], false, []];
  // What fails: where, and the launch's error.
  const failures = {
    'the arguments': [{ args: fail }, 'Error spawning PTY: it broke'],
    'the command': [{ command: fail }, 'Error spawning PTY: it broke'],
    'the process': [{ spawn: fail }, 'Error spawning PTY: it broke'],
    'an error that quotes the environment and the file': [{
      spawn(_file, _args, { env }) {
        const own = [...world.tokenVars(env).map(name => env[name]), ...world.files().filter(name => name !== 'lead.json').map(world.fileToken)].filter(Boolean);
        assert.equal(own.length, 1);
        throw new Error(`no ${own[0]}, and ${own[0]}`);
      },
    }, null],
  };
  for (const runtime of ['claude', 'codex']) {
    for (const [what, [hooks, error]] of Object.entries(failures)) {
      for (const had of [false, true]) {
        const label = `${runtime}, ${what}, ${had ? 'resumed with a token' : 'new'}`;
        const id = label.replace(/\W+/g, '-');
        let old = null;
        if (had) {
          world.index(id, runtime);
          old = app.tokens.issue(id);
        }
        let idePort = null;
        app.hooks = { ...hooks, ide: () => { [idePort] = world.locks().map(name => Number(path.basename(name, '.lock'))); } };
        const result = await app.open(id, { runtime, isNew: !had });
        app.hooks = {};
        if (runtime === 'claude') {
          await world.settledLocks([]);
          assert.deepEqual([idePort > 0, await world.knock(idePort)], [true, 'ECONNREFUSED'], label);
        }
        assert.equal(result.ok, false, label);
        if (error) assert.equal(result.error, error, label);
        else assert.equal(result.error, 'Error spawning PTY: no [token], and [token]', label);
        assert.deepEqual(await traces(id), NOTHING, label);
        assert.equal(app.tokens.resolve(old), null, label);
        // It starts as usual once what failed works.
        assert.equal(world.serversOf(await app.cli(id, { runtime, isNew: !had })).axiboard.url, app.server.url(), label);
        await app.exit(id);
        assert.deepEqual(await traces(id), NOTHING, label);
      }
    }
  }

  // Refused before anything is made: nothing waits, starts or changes. The old token was not replaced.
  const refusals = [
    [{ customArgs: '--a\n--b' }, 'customArgs must not contain newlines'],
    [{ customArgs: '--a\r--b', preLaunchCmd: 'a\nb' }, 'customArgs must not contain newlines'],
    [{ preLaunchCmd: 'env A=1\r\nrm x' }, 'preLaunchCmd must not contain newlines'],
    [{ folder: world.at('missing') }, `project directory no longer exists: ${world.at('missing')}`],
  ];
  app.hooks = Object.fromEntries(['envFiles', 'trust', 'ide', 'graph', 'ideFails'].map(name => [name, () => { throw new Error(`${name} came first`); }]));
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
    app.context.getHarness = id => ({ ...getHarness(id), ...change });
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

  // The check for a session started by another one, after the IDE server started.
  for (const runtime of ['claude', 'codex']) {
    const id = `child-${runtime}`;
    const old = app.tokens.issue(id);
    let ide = 0;
    app.hooks = { ide: () => { ide = world.locks().length; } };
    app.context.hcEngine = { isConnected: () => false, reconnectIfLost() {} };
    const result = await app.handlers['open-terminal'](null, id, folders.app, true,
      { runtime, launch: { launchedBy: 'lead', squadId: 'sq', squadName: 'one' } });
    app.context.hcEngine = null;
    assert.match(result.error, /reconnecting to herdr-core/);
    assert.equal(ide, runtime === 'claude' ? 1 : 0);
    assert.deepEqual([world.files(), await world.settledLocks([]), app.activeSessions.has(id)], [['lead.json'], [], false]);
    assert.equal(app.tokens.resolve(old), id, 'nothing was made, so nothing was replaced');
  }
  app.hooks = {};

  // Waits that fail: the session starts, as it always did.
  for (const [hooks, logged] of [
    [{ envFiles: fail }, /environment files failed/], [{ ide: fail }, /Failed to start MCP server/],
    [{ ideFails: fail }, /Failed to start MCP server/], [{ graph: fail }, null],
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
  // Even if the wait for the server fails.
  app.errors.length = 0;
  app.read('sessionControlReady = Promise.reject(new Error("broken"))');
  assert.equal(Object.keys(world.serversOf(await app.cli('waited'))).at(-1), 'axiboard');
  assert.equal(app.errors.length, 1);
  app.read('sessionControlReady = Promise.resolve()');
  assert.equal((await world.use(lead, 'list_projects')).length, 1, 'the session that runs was never touched');
});

inApp('when the token or the file cannot be made, the session starts without the tools, and keeps the graph', async (world) => {
  const { db, fs, folders, mcpDir, at } = world;
  const app = await world.start();
  const graphFile = at('user data', 'cbm', 'mcp-scout.json');
  const broken = (text = 'it broke') => { throw new Error(text); };

  /** Replace a function until `undo`. With `only`, just for that folder's files. */
  const replace = (owner, key, make) => {
    const real = owner[key];
    owner[key] = make(real);
    return () => { owner[key] = real; };
  };
  let tokens = []; // the ones made for the launch being tested
  const isOurs = file => typeof file === 'number' || String(file).startsWith(mcpDir);
  const fileStep = key => () => replace(fs, key, real => (...args) => {
    if (!isOurs(args[0])) return real(...args);
    if (key === 'closeSync') real(...args);
    return broken(`${key} failed`);
  });
  const failures = {
    'the settings': () => replace(app.read('sessionTools.server.deps'), 'settingsFor', () => () => broken()),
    'the address': () => replace(app.server, 'url', () => () => broken()),
    'the random bytes': () => replace(app.tokens, 'issue', () => () => broken()),
    'the database, before the token is stored': () => replace(db, 'setControlTokenHash',
      real => (id, hash) => (hash ? broken('database is locked') : real(id, hash))),
    'the database, after the token is stored': () => replace(db, 'setControlTokenHash', real => (id, hash) => {
      real(id, hash);
      if (hash) broken('database is locked');
    }),
    'the row, once the token is stored': () => replace(db, 'getMeta', real => (id) => {
      const row = real(id);
      return tokens.length ? broken(`no row for ${tokens}`) : row;
    }),
    'the options': () => replace(app.read('sessionTools.server'), 'optionsFor', () => (_id, { token }) => broken(`no options for ${token}`)),
  };
  const claudeOnly = Object.fromEntries(
    ['mkdirSync', 'chmodSync', 'openSync', 'fchmodSync', 'writeFileSync', 'closeSync', 'renameSync'].map(key => [key, fileStep(key)]),
  );
  for (const runtime of ['claude', 'codex']) {
    for (const [what, breakIt] of Object.entries({ ...failures, ...(runtime === 'claude' && claudeOnly) })) {
      for (const graph of [false, true]) {
        for (const had of [false, true]) {
          const label = [runtime, what, graph ? 'graph' : 'no graph', had ? 'resumed with a token' : 'new'].join(', ');
          const id = label.replace(/\W+/g, '-');
          world.setGraph(graph);
          if (had) world.index(id, runtime);
          const old = had ? app.tokens.issue(id) : null;
          const options = { runtime, projectId: 'p1', isNew: !had, mcpEmulation: false };
          tokens = [];
          const spied = replace(app.tokens, 'issue', real => (sessionId) => { const token = real(sessionId); tokens.push(token); return token; });
          const undo = breakIt();
          const result = await app.open(id, options);
          undo();
          spied();
          const hasToken = what in claudeOnly || ['the row, once the token is stored', 'the options'].includes(what);
          assert.equal(tokens.length, hasToken ? 1 : 0, `${label}: it fails where it should`);
          assert.equal(result.ok, true, `${label}: ${result.error}`);
          const { env, labels } = app.started.at(-1);
          const cli = world.runCli(app.started.at(-1));
          assert.deepEqual(Object.keys(world.serversOf(cli)), graph ? ['codebase-memory-mcp'] : [], label);
          if (graph && runtime === 'claude') assert.equal(cli.args[cli.args.indexOf('--mcp-config') + 1], graphFile, label);
          assert.deepEqual([cli.token, world.tokenVars(env).length > 0, 'launchId' in labels && labels.launchId !== undefined], ['unset', false, false], label);
          assert.deepEqual(world.files(), [], label);
          const beforeToken = ['the settings', 'the address'].includes(what);
          assert.equal(world.hashOf(id) !== null, had && beforeToken, label);
          assert.equal(app.tokens.resolve(old), had && beforeToken ? id : null, label);
          assert.equal(app.errors.length, 1, `${label}: ${app.errors}`);
          assert.match(app.errors[0], /starts without Axiboard's tools/, label);
          for (const secret of [...tokens, old].filter(Boolean)) assert.equal(app.shown().includes(secret), false, label);
          app.errors.length = 0;
          await app.exit(id);
        }
      }
    }
  }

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
  assert.equal(fs.readdirSync(at('user data')).filter(name => name.includes('escape')).length, 0);

  // When even the undoing fails, the session still starts.
  const undoAll = ['setControlTokenHash', 'clearControlTokenHash'].map(key => replace(db, key, () => () => broken('database is locked')));
  assert.equal((await app.open('unlucky', { folder: folders.other })).ok, true);
  for (const undo of undoAll) undo();
  assert.deepEqual([world.files(), world.hashOf('unlucky')], [[], null]);
  assert.ok(app.errors.length >= 1);
}, { limit: 100_000 });

// --- herdr-core ---

inApp('a start that fails later, in herdr-core, leaves nothing, and shows no token', async (world) => {
  const fails = { run: false, attach: null };
  const app = await world.start({
    engine: 'hc',
    onCall(msg, { fail }) {
      if (msg.method === 'terminal.run' && fails.run) { fail('spawn_failed', `cannot run ${JSON.stringify(msg.params)}`); return true; }
      if (msg.method === 'terminal.attach' && fails.attach) { fail(fails.attach, 'cannot attach'); return true; }
      return false;
    },
  });
  for (const runtime of ['claude', 'codex']) {
    for (const had of [false, true]) {
      const id = `${runtime}-${had ? 'resumed' : 'new'}`;
      if (had) world.index(id, runtime);
      const tokens = [...(had ? [app.tokens.issue(id)] : [])];
      const { issue } = app.tokens;
      app.tokens.issue = (sessionId) => { const token = issue(sessionId); tokens.push(token); return token; };
      fails.run = true;
      assert.equal((await app.open(id, { runtime, isNew: !had })).ok, true, 'the launch does not know yet');
      fails.run = false;
      app.tokens.issue = issue;
      await world.until(() => !app.activeSessions.has(id), 'it ends');
      assert.equal(tokens.length, had ? 2 : 1);
      assert.deepEqual([world.files(), world.hashOf(id), await world.settledLocks([]), world.hashes()], [[], null, [], 0], id);
      for (const token of tokens) assert.equal(app.tokens.resolve(token), null, id);
      const said = app.events.filter(([channel]) => channel === 'terminal-data').flatMap(([, args]) => args).join('');
      assert.match(said, /could not start this terminal in herdr-core: cannot run/);
      for (const token of tokens) assert.equal(app.shown().includes(token), false, id);
      assert.ok(app.events.some(([channel, args]) => channel === 'process-exited' && args[0] === id));
    }
  }

  // It ended at once, or it runs where this app cannot reach it: then its file and its token stay.
  for (const [kind, stays] of [['not_found', false], ['busy', true]]) {
    for (const runtime of ['claude', 'codex']) {
      const id = `${runtime}-${kind}`;
      const locksBefore = world.locks().length;
      fails.attach = kind;
      await app.open(id, { runtime });
      fails.attach = null;
      await world.until(() => !app.activeSessions.has(id), 'it ends');
      assert.deepEqual(world.files().filter(name => name.startsWith(id)), stays && runtime === 'claude' ? [`${id}.json`] : [], id);
      assert.equal(world.hashOf(id) !== null, stays, id);
      // So does its IDE server in the bridge: the next start picks it up, or closes it.
      const ideServers = locksBefore + (stays && runtime === 'claude' ? 1 : 0);
      await world.until(() => world.locks().length === ideServers, 'the lock files').catch(() => {});
      assert.equal(world.locks().length, ideServers, id);
    }
  }
});

for (const engine of ['inside', 'hc']) {
  inApp(`a session opened under an id that a running one left has its own file and token (${engine})`, (async (world) => {
    const engine = 'ENGINE';
    for (const first of ['the old one', 'the new one']) {
      for (const restart of engine === 'hc' ? [false, true] : [false]) {
        const id = `${first}-${restart}`.replace(/\W+/g, '-');
        const label = `${first} ends first${restart ? ', after a restart' : ''}`;
        let app = await world.start({ engine });
        const old = await app.cli(id);
        const oldFile = old.args[old.args.indexOf('--mcp-config') + 1];
        app.changeId(id, `${id}-branch`);
        const content = world.fs.readFileSync(oldFile, 'utf8');
        world.index(id);
        // One that does not start takes nothing from the old one.
        app.hooks = { spawn() { throw new Error('it broke'); } };
        assert.equal((await app.open(id, { isNew: false })).ok, false);
        app.hooks = {};
        assert.deepEqual([world.fs.readFileSync(oldFile, 'utf8'), world.files().length, world.hashes()], [content, 1, 1], label);
        assert.equal((await world.use(old, 'list_sessions'))[0].sessionId, `${id}-branch`, label);

        const renewed = await app.cli(id, { isNew: false });
        const newFile = renewed.args[renewed.args.indexOf('--mcp-config') + 1];
        assert.notEqual(newFile, oldFile, label);
        assert.equal(world.fs.readFileSync(oldFile, 'utf8'), content, `${label}: the old one's file is as it was`);
        assert.deepEqual(world.files(), [oldFile, newFile].map(file => world.path.basename(file)).sort());
        if (engine === 'hc') await world.until(() => world.terminals.some(({ labels }) => labels.sid === `${id}-branch`), 'the label changes');
        if (restart) {
          await app.quit();
          app = await world.start({ engine });
        }
        const callsAs = async cli => (await world.use(cli, 'list_sessions'))[0]?.sessionId;
        assert.deepEqual([await callsAs(old), await callsAs(renewed)], [`${id}-branch`, id], label);

        const [ends, stays, endsFile, staysFile] = first === 'the old one'
          ? [`${id}-branch`, renewed, oldFile, newFile] : [id, old, newFile, oldFile];
        await app.exit(ends);
        assert.deepEqual([world.fs.existsSync(endsFile), world.fs.existsSync(staysFile), world.hashes()], [false, true, 1], label);
        assert.equal(await callsAs(stays), first === 'the old one' ? id : `${id}-branch`, label);
        assert.deepEqual(app.errors, [], label);
        const rest = [...world.terminals];
        for (const { address } of rest) await app.endTerminal(address);
        await app.crash();
        world.fs.rmSync(world.mcpDir, { recursive: true });
        world.db.clearControlTokenHashes();
      }
    }
  }).toString().replace('ENGINE', engine));
}

inApp('what was stopped with the last window is cleaned up by the quit, whenever its exit comes', async (world) => {
  const { db } = world;
  const kinds = [{}, { runtime: 'codex' }, { mcpEmulation: false }];
  const left = async () => [world.files(), world.hashes(), await world.settledLocks([])];
  for (const platform of ['darwin', 'linux', 'win32']) {
    for (const count of [1, 3]) {
      for (const when of ['before the quit', 'during the quit', 'after the quit', 'never']) {
        // Without herdr-core, no later start would remove what stays.
        for (const round of [1, 2, 3]) {
          const label = `${platform}, ${count}, its exit ${when}, round ${round}`;
          const app = await world.start({ engine: 'missing', platform });
          const ids = Array.from({ length: count }, (_, i) => `s${i}`);
          for (const [i, id] of ids.entries()) assert.equal((await app.open(id, kinds[i])).ok, true, label);
          const tokens = ids.map((id, i) => app.started[i].env[world.tokenVars(app.started[i].env)[0]] ?? world.fileToken(`${id}.json`));
          assert.deepEqual(tokens.map(token => app.tokens.resolve(token)), ids, label);
          const ptys = ids.map(id => app.ptyOf(id));
          const exit = () => { for (const pty of ptys) pty.exit({ exitCode: 0, signal: 1 }); };

          if (when === 'during the quit') app.hooks = { quitting: exit };
          app.closeLastWindow(when === 'before the quit' ? exit : undefined);
          assert.deepEqual(ptys.map(pty => pty.kills), ids.map(() => 1), label);
          assert.equal(app.quits, platform === 'darwin' ? 0 : 1, label);
          // On macOS the app stays. The user quits it, or an update closes the window and then quits.
          if (platform === 'darwin') app.beginQuit();
          assert.deepEqual(await left(), [[], 0, []], label);
          assert.deepEqual(tokens.map(token => app.tokens.resolve(token)), ids.map(() => null), label);

          // By now the database is closed, and another program may have put a file there.
          if (when === 'after the quit') {
            const { clearControlTokenHash } = db;
            let clears = 0;
            db.clearControlTokenHash = () => { clears += 1; throw new TypeError('The database connection is not open'); };
            world.fs.writeFileSync(world.path.join(world.mcpDir, 's0.json'), 'a newer one');
            exit();
            db.clearControlTokenHash = clearControlTokenHash;
            assert.deepEqual([clears, world.files()], [0, ['s0.json']], `${label}: nothing is cleaned up twice`);
            world.fs.rmSync(world.path.join(world.mcpDir, 's0.json'));
          }
          assert.deepEqual(app.errors, [], label);
          await app.crash();
          assert.deepEqual(await left(), [[], 0, []], label);
        }
      }
    }
  }
});

inApp('a session started again before its first exit, and then a quit: both are cleaned up, each once', async (world) => {
  const { db, fs, path, mcpDir } = world;
  for (const runtime of ['claude', 'codex']) {
    const id = `one-${runtime}`; // the index keeps the CLI of each
    for (const when of ['before the quit', 'during the quit', 'after the quit', 'never']) {
      for (const closedAgain of [false, true]) {
        const label = [runtime, when, closedAgain ? 'the window closed again' : 'the window open'].join(', ');
        const app = await world.start({ engine: 'missing', platform: 'darwin' });
        const first = await app.cli(id, { runtime });
        const firstPty = app.ptyOf(id);
        const waiting = () => app.read('stoppedSessions.size');
        app.activeSessions.set('ended', { exited: true, pty: {} });
        app.closeLastWindow();
        assert.deepEqual([waiting(), app.activeSessions.size], [1, 0], `${label}: the one whose exit is still to come`);
        app.reopenWindow();
        world.index(id, runtime);
        const again = await app.cli(id, { isNew: false });
        const againPty = app.ptyOf(id);
        assert.equal(await world.ask(first, 'tools/list'), 401, label);
        assert.equal((await world.use(again, 'list_projects')).length, 1, label);
        assert.equal(world.files().length, runtime === 'claude' ? 2 : 0, label);

        const exit = () => firstPty.exit({ exitCode: 0, signal: 1 });
        if (when === 'before the quit') {
          exit();
          assert.equal(waiting(), 0, label);
          // The exit is the first one's: the other still works.
          assert.equal((await world.use(again, 'list_projects')).length, 1, label);
          assert.deepEqual([world.files().length, world.hashes()], [runtime === 'claude' ? 1 : 0, 1], label);
        }
        if (when === 'during the quit') app.hooks = { quitting: exit };
        if (closedAgain) app.closeLastWindow();
        app.beginQuit();
        assert.deepEqual([world.files(), world.hashes(), await world.settledLocks([]), waiting()], [[], 0, [], 0], label);

        // Later exits find nothing to do, also where another process has their names and tokens by now.
        if (runtime === 'claude') for (const name of [`${id}.json`, 'other.json']) fs.writeFileSync(path.join(mcpDir, name), name);
        db.setControlTokenHash(id, 'a newer one');
        if (when === 'after the quit') exit();
        againPty.exit({ exitCode: 0, signal: 1 });
        assert.deepEqual([world.files(), world.hashOf(id)], [runtime === 'claude' ? [`${id}.json`, 'other.json'] : [], 'a newer one'], label);
        db.setControlTokenHash(id, null);
        fs.rmSync(mcpDir, { recursive: true, force: true });
        assert.deepEqual(app.errors, [], label);
        await app.crash();
      }
    }
  }
});

// --- Nothing leaks ---

inApp('a token is only where its CLI finds it', async (world) => {
  for (const engine of ['inside', 'hc']) {
    const app = await world.start({ engine });
    world.setGraph(true);
    const tokens = new Map();
    const { issue } = app.tokens;
    app.tokens.issue = (id) => { const token = issue(id); tokens.set(token, id); return token; };
    const lead = await app.cli(`${engine}-claude`, { projectId: 'p1' });
    await app.cli(`${engine}-codex`, { projectId: 'p1', runtime: 'codex' });
    for (const cli of ['claude', 'codex']) assert.equal((await world.use(lead, 'start_session', { prompt: 'Do it', cli })).error, undefined);
    await app.phone({ mode: 'new', runtime: 'codex' });
    for (const id of [...app.activeSessions.keys()]) {
      // A terminal that is open again is told nothing more.
      await app.open(id, { isNew: false });
      if (id.includes('claude')) app.changeId(id, `${id}-new`);
    }
    for (const tool of ['list_projects', 'list_sessions']) await world.use(lead, tool);
    app.hooks = { spawn(_file, _args, options) { throw new Error(JSON.stringify(options)); } };
    for (const runtime of ['claude', 'codex']) assert.equal((await app.open(`${engine}-failed-${runtime}`, { runtime })).ok, false);
    app.hooks = {};

    assert.equal(tokens.size, 7);
    const shown = app.shown();
    assert.ok(shown.includes('mcp_servers.axiboard.url'), 'the command lines are searched too');
    for (const [token, id] of tokens) {
      const failed = id.includes('failed');
      const started = app.started.find(({ labels }) => [labels.sid, labels.launchId].includes(id));
      assert.equal(!started, failed, id);
      const runtime = started?.labels.runtime;
      assert.equal(shown.includes(token), false, id);
      assert.deepEqual(world.filesWith(token), runtime === 'claude' ? [`${id}.json`] : [], id);
      assert.deepEqual(app.started.filter(one => JSON.stringify(one).includes(token)).map(one => one.labels.sid), runtime === 'codex' ? [id] : [], id);
      if (runtime === 'codex') assert.deepEqual(Object.entries(started.env).filter(([, value]) => value.includes(token)), [[world.tokenVars(started.env)[0], token]]);
    }
    // herdr-core gets the environment in its request to start a terminal, and nowhere else.
    if (engine === 'hc') {
      for (const token of tokens.keys()) {
        assert.ok(app.core.calls.filter(call => JSON.stringify(call).includes(token)).every(call => call.method === 'terminal.run'));
      }
    }
    for (const id of [...app.activeSessions.keys()]) await app.exit(id);
    assert.deepEqual([world.files(), world.hashes(), await world.settledLocks([])], [[], 0, []]);
    await app.crash();
    world.terminals.length = 0;
  }
});

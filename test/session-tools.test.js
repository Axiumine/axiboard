// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools in the sessions it starts, from the launch to the end of the session, over restarts of the
// app: what a launch that fails leaves, the exits, and where a token is. The app is test/helpers/session-tools-world.js,
// the parts of the cases are session-tools-cases.js and session-tools-steps.js;
// session-mcp-config.test.js has the details of the files.
const assert = require('node:assert/strict');
const { inApp } = require('./helpers/session-tools-world');
const { refusedBeforeAnything, childRefusedWhileReconnecting, startsWhenWaitsFail, unusableIdsAndFailedUndo, failedLaunch, brokenLaunches, launchFailures, launchWithoutTools } = require('./helpers/session-tools-cases');
const { failsLaterInHerdr, failedAttach, callsAs, oneOfTwoEnds, stoppedWithLastWindow, startedAgainThenQuit, openEachAgain, failToSpawn, onlyItsCliHasIt, onlyTheStartHasTokens } = require('./helpers/session-tools-steps');

// --- When something fails ---

inApp('a launch that does not start leaves nothing, also one that had a token', async (world) => {
  const { bridge } = world;
  const app = await world.start();
  const lead = await app.cli('lead', { mcpEmulation: false });
  const fail = () => {
    throw new Error('it broke');
  };

  /** What there is of a session that is not running. */
  // The IDE bridge closes a server when it is told: its lock file goes a moment later.
  const traces = async (id) => [world.files().filter((name) => name !== 'lead.json'), world.hashOf(id), await world.settledLocks([]), app.activeSessions.has(id), bridge.listPendingDiffs()];
  const NOTHING = [[], null, [], false, []];
  // What fails: where, and the launch's error.
  const failures = {
    'the arguments': [{ args: fail }, 'Error spawning PTY: it broke'],
    'the command': [{ command: fail }, 'Error spawning PTY: it broke'],
    'the process': [{ spawn: fail }, 'Error spawning PTY: it broke'],
    'an error that quotes the environment and the file': [
      {
        spawn(_file, _args, { env }) {
          const own = [
            ...world.tokenVars(env).map((name) => env[name]),
            ...world
              .files()
              .filter((name) => name !== 'lead.json')
              .map(world.fileToken),
          ].filter(Boolean);
          assert.equal(own.length, 1);
          throw new Error(`no ${own[0]}, and ${own[0]}`);
        },
      },
      null,
    ],
  };
  for (const runtime of ['claude', 'codex']) {
    for (const [what, [hooks, error]] of Object.entries(failures)) {
      for (const had of [false, true]) {
        const label = `${runtime}, ${what}, ${had ? 'resumed with a token' : 'new'}`;
        await failedLaunch({ world, app, traces, nothing: NOTHING }, { runtime, hooks, error, had, label });
      }
    }
  }

  await refusedBeforeAnything({ world, app, traces, nothing: NOTHING });
  await childRefusedWhileReconnecting({ world, app });
  await startsWhenWaitsFail({ world, app, traces, nothing: NOTHING, fail });
  // Even if the wait for the server fails.
  app.errors.length = 0;
  app.read('sessionControlReady = Promise.reject(new Error("broken"))');
  assert.equal(Object.keys(world.serversOf(await app.cli('waited'))).at(-1), 'axiboard');
  assert.equal(app.errors.length, 1);
  app.read('sessionControlReady = Promise.resolve()');
  assert.equal((await world.use(lead, 'list_projects')).length, 1, 'the session that runs was never touched');
});

inApp(
  'when the token or the file cannot be made, the session starts without the tools, and keeps the graph',
  async (world) => {
    const app = await world.start();
    const tokens = []; // the ones made for the launch being tested
    for (const one of brokenLaunches(launchFailures({ world, app, tokens }))) await launchWithoutTools({ world, app, tokens }, one);

    await unusableIdsAndFailedUndo({ world, app });
  },
  { limit: 100_000 },
);

// --- herdr-core ---

inApp('a start that fails later, in herdr-core, leaves nothing, and shows no token', async (world) => {
  const fails = { run: false, attach: null };
  const app = await world.start({
    engine: 'hc',
    onCall(msg, { fail }) {
      if (msg.method === 'terminal.run' && fails.run) {
        fail('spawn_failed', `cannot run ${JSON.stringify(msg.params)}`);
        return true;
      }
      if (msg.method === 'terminal.attach' && fails.attach) {
        fail(fails.attach, 'cannot attach');
        return true;
      }
      return false;
    },
  });
  for (const runtime of ['claude', 'codex']) {
    for (const had of [false, true]) await failsLaterInHerdr({ world, app, fails }, runtime, had);
  }

  // It ended at once, or it runs where this app cannot reach it: then its file and its token stay.
  for (const [kind, stays] of [
    ['not_found', false],
    ['busy', true],
  ]) {
    for (const runtime of ['claude', 'codex']) await failedAttach({ world, app, fails }, { runtime, kind, stays });
  }
});

for (const engine of ['inside', 'hc']) {
  inApp(
    `a session opened under an id that a running one left has its own file and token (${engine})`,
    (async (world) => {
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
          app.hooks = {
            spawn() {
              throw new Error('it broke');
            },
          };
          assert.equal((await app.open(id, { isNew: false })).ok, false);
          app.hooks = {};
          assert.deepEqual([world.fs.readFileSync(oldFile, 'utf8'), world.files().length, world.hashes()], [content, 1, 1], label);
          assert.equal((await world.use(old, 'list_sessions'))[0].sessionId, `${id}-branch`, label);

          const renewed = await app.cli(id, { isNew: false });
          const newFile = renewed.args[renewed.args.indexOf('--mcp-config') + 1];
          assert.notEqual(newFile, oldFile, label);
          assert.equal(world.fs.readFileSync(oldFile, 'utf8'), content, `${label}: the old one's file is as it was`);
          assert.deepEqual(world.files(), [oldFile, newFile].map((file) => world.path.basename(file)).sort());
          if (engine === 'hc') await world.until(() => world.terminals.some(({ labels }) => labels.sid === `${id}-branch`), 'the label changes');
          if (restart) {
            await app.quit();
            app = await world.start({ engine });
          }
          assert.deepEqual([await callsAs(world, old), await callsAs(world, renewed)], [`${id}-branch`, id], label);

          await oneOfTwoEnds(world, app, { oldFirst: first === 'the old one', id, old, renewed, oldFile, newFile, label });
        }
      }
    })
      .toString()
      .replace('ENGINE', engine),
  );
}

inApp('what was stopped with the last window is cleaned up by the quit, whenever its exit comes', async (world) => {
  for (const platform of ['darwin', 'linux', 'win32']) {
    for (const count of [1, 3]) {
      for (const when of ['before the quit', 'during the quit', 'after the quit', 'never']) {
        // Without herdr-core, no later start would remove what stays.
        for (const round of [1, 2, 3]) await stoppedWithLastWindow(world, { platform, count, when, label: `${platform}, ${count}, its exit ${when}, round ${round}` });
      }
    }
  }
});

inApp('a session started again before its first exit, and then a quit: both are cleaned up, each once', async (world) => {
  for (const runtime of ['claude', 'codex']) {
    const id = `one-${runtime}`; // the index keeps the CLI of each
    for (const when of ['before the quit', 'during the quit', 'after the quit', 'never']) {
      for (const closedAgain of [false, true]) {
        const label = [runtime, when, closedAgain ? 'the window closed again' : 'the window open'].join(', ');
        await startedAgainThenQuit(world, { runtime, id, when, closedAgain, label });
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
    app.tokens.issue = (id) => {
      const token = issue(id);
      tokens.set(token, id);
      return token;
    };
    const lead = await app.cli(`${engine}-claude`, { projectId: 'p1' });
    await app.cli(`${engine}-codex`, { projectId: 'p1', runtime: 'codex' });
    for (const cli of ['claude', 'codex']) assert.equal((await world.use(lead, 'start_session', { prompt: 'Do it', cli })).error, undefined);
    await app.phone({ mode: 'new', runtime: 'codex' });
    await openEachAgain(app);
    for (const tool of ['list_projects', 'list_sessions']) await world.use(lead, tool);
    await failToSpawn(app, engine);

    assert.equal(tokens.size, 7);
    const shown = app.shown();
    assert.ok(shown.includes('mcp_servers.axiboard.url'), 'the command lines are searched too');
    for (const entry of tokens) onlyItsCliHasIt(world, app, entry, shown);
    // herdr-core gets the environment in its request to start a terminal, and nowhere else.
    if (engine === 'hc') onlyTheStartHasTokens(app, tokens);
    for (const id of [...app.activeSessions.keys()]) await app.exit(id);
    assert.deepEqual([world.files(), world.hashes(), await world.settledLocks([])], [[], 0, []]);
    await app.crash();
    world.terminals.length = 0;
  }
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-transitions.ts: the changes of id of new, forked and branched sessions, and the ids of the other CLIs.
const srcPaths = require('../testing/paths');
const { appFork, branchOf, startApp, DESKTOP, CHANGES_OF_ID } = require('./helpers/session-transitions-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const writeAll = (app, files) => {
  for (const [id, rows] of Object.entries(files)) app.write(id, ...rows);
};

/** In the next pass S changes its id to N, and nothing else happens. */
function assertChangesToN(app) {
  const session = app.activeSessions.get('S');
  app.pass();
  assert.deepEqual(app.rekeyed, [['S', 'N']]);
  assert.deepEqual(app.changes, [['session-forked', 'S', 'N']]);
  assert.equal(session.realSessionId, 'N');
  assert.equal(app.activeSessions.get('N'), session);
  assert.equal(app.activeSessions.has('S'), false);
}

for (const [how, start] of Object.entries({
  new: (app) => app.open('S'),
  forked: (app) => app.open('S', { forkFrom: 'Z' }),
  resumed: (app) => app.resume('S'),
  adopted: (app) => app.adopt({ sid: 'S', runtime: 'claude' }),
})) {
  for (const [what, files] of Object.entries(CHANGES_OF_ID)) {
    test(`${what} still changes the id of a Claude session: ${how}`, async () => {
      const app = startApp(DESKTOP);
      try {
        await start(app);
        writeAll(app, files);
        assertChangesToN(app);
      } finally {
        app.close();
      }
    });
  }
}

test('a Claude session can start again under an id that is already claimed, and still changes id', async () => {
  for (const [what, files] of Object.entries(CHANGES_OF_ID)) {
    for (const [why, before] of Object.entries({
      'its PTY did not start': async (app) => {
        app.failToSpawn(true);
        assert.equal((await app.open('S')).ok, false);
        assert.equal(app.activeSessions.has('S'), false);
        app.failToSpawn(false);
        return app.open('S');
      },
      // As when herdr-core cannot start a terminal: the session ends once it is in the list.
      'it ended at once': async (app) => {
        await app.open('S');
        app.exit('S');
        return app.open('S');
      },
      'it is resumed': async (app) => {
        await app.open('S');
        app.write('S', ...appFork('S'));
        app.pass();
        app.exit('S');
        return app.resume('S');
      },
      'it got the id from /branch': async (app) => {
        await app.open('first');
        app.write('S', ...branchOf('S', 'first'));
        app.pass();
        app.exit('S');
        assert.deepEqual(app.rekeyed.splice(0), [['first', 'S']]);
        app.changes.length = 0;
        return app.resume('S');
      },
    })) {
      const app = startApp(DESKTOP);
      try {
        const result = await before(app);
        assert.deepEqual([result.ok, result.reattached], [true, false], `${what}, ${why}`);
        writeAll(app, files);
        assertChangesToN(app);
      } finally {
        app.close();
      }
    }
  }
});

// S came from a session that runs again as O (/branch, a plan, or a fork), and
// both are kept. N is S's new transcript, written while the second one waits to
// be adopted: S's id and O's are claimed by then, but N's is not.
for (const [what, labels, files] of [...Object.entries(CHANGES_OF_ID).map(([change, rows]) => [change, {}, rows]), ['a waiting fork from an older build', { forkFrom: 'O', pendingSpawnedAt: '4000' }, { N: appFork('N') }]]) {
  for (const order of [
    ['S', 'O'],
    ['O', 'S'],
  ]) {
    test(`a kept session still changes id while the others are being adopted: ${what} (${order})`, async () => {
      const app = startApp(DESKTOP);
      try {
        if (!labels.pendingSpawnedAt) app.write('S', ...branchOf('S', 'O'));
        const kept = { S: { sid: 'S', runtime: 'claude', ...labels }, O: { sid: 'O', runtime: 'claude' } };
        let s = null;
        await app.adoptRecords(
          order.map((id) => app.record(kept[id])),
          {
            [order[1]]: () => {
              s = app.activeSessions.get('S');
              writeAll(app, files);
              app.pass();
            },
          },
        );
        s = s || app.activeSessions.get('S');
        app.pass();
        assert.deepEqual(app.rekeyed, [['S', 'N']]);
        assert.deepEqual(app.changes, [['session-forked', 'S', 'N']]);
        assert.equal(s.realSessionId, 'N');
        assert.equal(app.activeSessions.get('N'), s);
        assert.deepEqual([...app.activeSessions.keys()].sort(), ['N', 'O']);
        assert.equal(app.activeSessions.get('O').realSessionId, undefined);
      } finally {
        app.close();
      }
    });
  }
}

test('a fork from an older build that is waiting still gets its id, beside its source', async () => {
  for (const order of [
    ['A', 'temp-w'],
    ['temp-w', 'A'],
  ]) {
    const app = startApp(DESKTOP);
    try {
      await app.adopt(...order.map((id) => ({ sid: id, runtime: 'claude', ...(id === 'temp-w' && { forkFrom: 'A', pendingSpawnedAt: '4000' }) })));
      const source = app.activeSessions.get('A');
      const fork = app.activeSessions.get('temp-w');
      app.write('W', ...appFork('W'));
      app.pass();
      assert.equal(app.activeSessions.get('W'), fork, String(order));
      assert.equal(fork.pendingLaunch, null);
      assert.equal(app.activeSessions.get('A'), source);
      assert.equal(source.realSessionId, undefined);
      assert.deepEqual(app.rekeyed, [['temp-w', 'W']]);
      assert.deepEqual(app.changes, [['session-forked', 'temp-w', 'W']]);
      assert.equal(app.claimed('W'), true);
    } finally {
      app.close();
    }
  }
});

test('an id is claimed in the same step that adds its session to the list, and the claims are reset only when the app loads', () => {
  const main = require('../testing/main-startup').startupCode(srcPaths);
  // The launch is in app/open-terminal.ts, and the adoption in app/hc-adopt.ts, which the startup's parts import.
  const openTerminal = srcPaths.read('src/main/app/open-terminal.ts');
  const inLaunch = (from, to) => openTerminal.slice(openTerminal.indexOf(from), openTerminal.indexOf(to, openTerminal.indexOf(from)));
  const hcAdopt = srcPaths.read('src/main/app/hc-adopt.ts');
  const inAdopt = (from, to) => hcAdopt.slice(hcAdopt.indexOf(from), hcAdopt.indexOf(to));
  for (const [where, body, start, call] of [
    ['launch', inLaunch('async function startSession(', '\n/** One call of open-terminal'), 'startCli(launch, prepared, made)', 'deps.claimKnownClaudeId(sessionId, session, { resumed: !launch.startFresh });'],
    ['adoption', inAdopt('async function pickUp(', 'async function adoptHcSessions('), 'await hcEngine.adopt(', 'claimKnownClaudeId(get, sessionId, session);'],
  ]) {
    const claim = body.indexOf(call);
    assert.match(body.slice(0, claim), /\n *activeSessions\.set\(sessionId, session\);\n *$/, where);
    assert.equal(body.split('claimKnownClaudeId(').length, 2, `${where}: claimed only there`);
    const started = body.lastIndexOf(start);
    assert.ok(started > 0 && started < claim, where);
    assert.doesNotMatch(body.slice(started + start.length, claim), /\bawait\b/, `${where}: nothing can run in between`);
  }
  assert.equal((main + openTerminal + hcAdopt).split('activeSessions.set(sessionId, session);').length, 3, 'a session is added only there');
  const adoption = inAdopt('async function adoptHcSessions(', '\nexport function createHcAdopt(');
  assert.match(adoption, /\n {2}const records = await hcEngine\.list\(\);\n {2}claimKeptClaudeIds\(get, records\);\n {2}for \(const record of records\) \{\n/, 'the known ids are claimed from the same list, before anything else is waited for');
  assert.equal((main + hcAdopt).split('hcEngine.list()').length, 2, 'the list is asked for once');
  assert.match(hcAdopt, /\nfunction claimKeptClaudeIds\(.*\): void \{\n/, 'it waits for nothing: not async');
  assert.equal(main.split('sessionTransitions.init(').length, 2);
  assert.ok(srcPaths.code('main.ts').includes('\nconst watching = bootWatching('), 'while main.ts loads, before any session is added');
});

test("an OpenCode session gets the code graph's server that knowledge.js gives its project, at its launch and when herdr-core kept it", async () => {
  const app = startApp(DESKTOP);
  try {
    const server = { name: 'codebase-memory-mcp', config: { type: 'local', command: ['/opt/cbm/codebase-memory-mcp'] } };
    const graphs = [];
    const kept = [];
    app.context.knowledge = {
      sessionLaunch: (projectId, harnessId) => (harnessId === 'opencode' && projectId === 'p1' ? { opencodeServer: server } : {}),
      sessionEnded() {},
    };
    // A launch in a project reads its context and records where it is filed (projects.test.js has those).
    app.context.projects = { ...app.context.projects, launchContext: () => null, envFilesFor: async () => [], recordLaunchAssignment: () => null };
    app.context.opencodeTools = {
      plan(input) {
        graphs.push(input.graph);
        return { tools: false, script: null };
      },
      started: () => null,
      discard() {},
      adopted: (id, _session, _labels, extra) => kept.push([id, extra === undefined ? 'nothing given' : extra.graph]),
    };
    await app.open('opencode-p1', { runtime: 'opencode', projectId: 'p1' });
    await app.open('opencode-alone', { runtime: 'opencode' });
    await app.adopt({ sid: 'ses_kept', runtime: 'opencode', projectId: 'p1' }, { sid: 'ses_alone', runtime: 'opencode' });
    assert.deepEqual(graphs, [server, null]);
    assert.deepEqual(kept, [
      ['ses_kept', server],
      ['ses_alone', null],
    ]);
  } finally {
    app.close();
  }
});

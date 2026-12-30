// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of a session's process is only that session's. Its ids may be another
// session's by then: one opened again under the id that a /branch left, or
// started again before the exit of the old process arrived.
// The app is the one of test/helpers/session-tools-world.js, with all its real parts: the
// code cut from main.js, session-transitions.js, the IDE servers, the server for
// the tools and the database.
const assert = require('node:assert/strict');
const { withEachEngine, inExitApp } = require('./helpers/session-exit-reopened-world');

// --- A session opened again under an id that a running one left ---

withEachEngine('/branch or an accepted plan, the original opened again, and then the first one ends', async (world, checks) => {
  const engine = 'ENGINE';
  for (const how of ['branch', 'acceptPlan']) {
    for (const restart of engine === 'hc' ? [false, true] : [false]) {
      const label = `${how}${restart ? ', after a restart' : ''}`;
      const id = `one-${how}-${restart}`;
      let app = await world.start({ engine });
      let first = await checks.open(app, id);
      if (restart) {
        await app.quit();
        app = await world.start({ engine });
        first = { ...first, session: app.sessionOf(id), pty: app.ptyOf(id), ide: null };
      }
      app.changeId(id, `${id}-next`, world[how]);
      world.index(id);
      const again = await checks.open(app, id, { isNew: false });
      app.events.length = 0;

      await checks.end(app, first);
      assert.deepEqual(
        checks.exits(app).map(([exited]) => exited),
        [`${id}-next`],
        `${label}: only its own id`,
      );
      await checks.isOver(app, first, label);
      await checks.isOpen(app, again, label);
      assert.deepEqual([[...app.activeSessions.keys()], world.hashes(), world.locks().length], [[id], 1, 1], label);
      await checks.endsOnce(app, again, label);
      await checks.nothingLeft(app, label);
      await app.crash();
    }
  }
});

withEachEngine('the same when the one opened again ends first', async (world, checks) => {
  const app = await world.start({ engine: 'ENGINE' });
  const first = await checks.open(app, 'one');
  app.changeId('one', 'two');
  world.index('one');
  const again = await checks.open(app, 'one', { isNew: false });
  await checks.endsOnce(app, again, 'the original');
  await checks.isOpen(app, { ...first, id: 'two' }, 'the branch');
  await checks.endsOnce(app, { ...first, id: 'two' }, 'the branch');
  await checks.nothingLeft(app, 'both ended');
});

withEachEngine('Codex and OpenCode: the first id used again after the real one is known, and then the first one ends', async (world, checks) => {
  const app = await world.start({ engine: 'ENGINE' });
  for (const runtime of ['codex', 'opencode']) {
    const first = await checks.open(app, `temporary-${runtime}`, { runtime });
    const realId = runtime === 'codex' ? checks.detectCodex(app, first.id, '01234567-89ab-4def-8123-456789abcdef') : checks.detectOpencode(app, first.id);
    // There is no transcript under that id, so it starts as a new session.
    const again = await checks.open(app, first.id, { runtime, isNew: false });
    app.events.length = 0;
    await checks.end(app, first);
    assert.deepEqual(
      checks.exits(app).map(([exited]) => exited),
      [realId],
      runtime,
    );
    await checks.isOver(app, first, runtime);
    await checks.isOpen(app, again, runtime);
    await checks.endsOnce(app, again, runtime);
    await checks.nothingLeft(app, runtime);
  }
});

inExitApp("an older build's fork that found its id, its first id used again, and then the fork ends", async (world, checks) => {
  const { folders, terminals } = world;
  terminals.push({
    address: 'old',
    state: 'live',
    cwd: folders.app,
    labels: {
      app: 'axiboard',
      kind: 'cli',
      runtime: 'claude',
      projectPath: folders.app,
      sid: 'waiting',
      forkFrom: 'source',
      pendingSpawnedAt: '1000',
    },
  });
  const app = await world.start({ engine: 'hc' });
  const first = { session: app.sessionOf('waiting'), pty: app.ptyOf('waiting') };
  app.look(world.branch('found', 'source'));
  assert.equal(app.sessionOf('found'), first.session);
  const again = await checks.open(app, 'waiting');
  app.events.length = 0;
  await checks.end(app, first);
  assert.deepEqual(
    checks.exits(app).map(([id]) => id),
    ['found'],
  );
  await checks.isOver(app, first, 'the fork');
  await checks.isOpen(app, again, 'the new one');
  await checks.endsOnce(app, again, 'the new one');
  await checks.nothingLeft(app, 'both ended');
});

// --- A session started again before the exit of its old process ---

inExitApp('the last window closes, the same session starts again, and then the old exit arrives', async (world, checks) => {
  const app = await world.start();
  const cases = {
    claude: ['claude', (id) => id],
    'claude, after /branch': [
      'claude',
      (id) => {
        app.changeId(id, `${id}-next`);
        return `${id}-next`;
      },
    ],
    codex: ['codex', (id) => id],
    'codex, with its real id': ['codex', (id) => checks.detectCodex(app, id, '11234567-89ab-4def-8123-456789abcdef')],
    opencode: ['opencode', (id) => id],
    'opencode, with its real id': ['opencode', (id) => checks.detectOpencode(app, id)],
  };
  for (const [label, [runtime, detect]] of Object.entries(cases)) {
    const started = await checks.open(app, label.replace(/\W+/g, '-'), { runtime });
    const id = detect(started.id);
    app.closeWindow();
    assert.deepEqual([started.pty.kills, app.activeSessions.size], [1, 0], label);
    app.reopenWindow();
    // With a transcript it is resumed, and without one it starts as a new session.
    if (id !== started.id || label === 'claude') world.index(id, runtime);
    const again = await checks.open(app, id, { runtime, isNew: false });
    if (runtime === 'claude') assert.deepEqual([...world.locks()].sort(), [started.ide, again.ide].map((ide) => `${ide.port}.lock`).sort(), label);
    app.events.length = 0;

    await checks.end(app, started);
    assert.deepEqual(checks.exits(app), [], label);
    await checks.isOver(app, started, label);
    await checks.isOpen(app, again, label);
    if (runtime === 'claude') assert.deepEqual(world.locks(), [checks.lockOf(again.session)], label);
    await checks.endsOnce(app, again, label);
    await checks.nothingLeft(app, label);
  }
});

// A session that has left the list before its old process ends, as when the last
// window closes. That never happens with herdr-core, so the test takes it out of
// the list. Two launches at the same time are one session (session-launch-once.test.js).
withEachEngine('a session started again beside its first process: the end of the first is not the end of the second', async (world, checks) => {
  const engine = 'ENGINE';
  for (const failedStart of engine === 'hc' ? [false, true] : [false]) {
    const label = failedStart ? 'a start that fails late' : 'an exit';
    const held = [];
    const app = await world.start({
      engine,
      onCall: (msg, { fail }) => failedStart && msg.method === 'terminal.run' && !held.length && held.push(fail) > 0,
    });
    const sessions = [];
    const { wireSessionPty } = app.context;
    app.context.wireSessionPty = (id, session, harness) => {
      sessions.push(session);
      wireSessionPty(id, session, harness);
    };
    // With a start that is held, the app does not wait for its terminal.
    await world.within(app.handlers['open-terminal']({ sender: null }, 'twice', world.folders.app, true, {}), 'the first launch');
    app.activeSessions.delete('twice');
    if (failedStart) await world.until(() => held.length === 1, 'the first start is held');
    await app.open('twice');
    const [first, second] = sessions.map((session) => ({
      id: 'twice',
      session,
      pty: session.pty,
      ide: session.mcpServer,
      tools: session.tools,
    }));
    assert.ok(first.tools.launchId && second.tools.launchId);
    assert.equal(sessions.length === 2 && app.sessionOf('twice') === second.session && first.ide.port !== second.ide.port, true);
    second.cli = world.runCli(app.started.at(-1));
    if (!failedStart && engine === 'hc') await world.until(() => first.pty.channel !== null, 'the first one is attached');
    app.events.length = 0;

    if (failedStart) {
      held[0]('spawn_failed', 'no such shell');
    } else if (engine === 'hc') {
      // Half a character: _finish sends it, replaced, once the program has ended.
      app.core.stream(first.pty.address, Buffer.from([0xe2]));
      await checks.end(app, first);
    } else {
      await checks.end(app, first);
    }
    await world.until(() => first.session.exited, 'the first one is over');
    assert.deepEqual(checks.events(app, ['terminal-data', 'process-exited']), [], `${label}: nothing of it reaches the second`);
    await checks.isOver(app, first, label);
    await checks.isOpen(app, second, label);
    await checks.endsOnce(app, second, label);
    world.terminals.length = 0;
    assert.deepEqual([world.files(), world.hashes(), await world.settledLocks([])], [[], 0, []], label);
    // One error for the start that fails, none for an exit.
    assert.equal(app.errors.length, Number(failedStart), label);
    await app.crash();
  }
});

inExitApp('what the old process still prints does not reach the session that started again', async (world, checks) => {
  const app = await world.start();
  const CHANNELS = ['terminal-data', 'cli-busy-state', 'terminal-notification', 'process-exited'];
  const old = await checks.open(app, 'two');
  old.pty.data('before');
  assert.deepEqual(checks.events(app, CHANNELS), [['terminal-data', 'two', 'before']]);
  app.closeWindow();
  app.reopenWindow();
  world.index('two');
  const again = await checks.open(app, 'two', { isNew: false });
  app.events.length = 0;

  old.pty.data('\x1b]0;⠂ Working\x07\x1b]9;Claude needs your permission\x07\x1b[?1049lbye');
  await checks.end(app, old);
  assert.deepEqual(checks.events(app, CHANNELS), []);
  assert.deepEqual([again.session.outputBuffer.length, !!again.session._cliBusy, !!again.session._needsAttention], [0, false, false]);

  // Its own output goes on as ever.
  again.pty.data('\x1b]0;⠂ Working\x07');
  assert.deepEqual(checks.events(app, CHANNELS), [
    ['cli-busy-state', 'two', true],
    ['terminal-data', 'two', '\x1b]0;⠂ Working\x07'],
  ]);
  await checks.endsOnce(app, again, 'the new one');
  await checks.nothingLeft(app, 'both ended');
});

inExitApp('a session that has the id only as its real one keeps it too, and one that has ended does not', async (world, checks) => {
  for (const [label, other, isSent] of [
    ['the real id of a live session', { realSessionId: 'two', exited: false }, false],
    ['the real id of one that has ended', { realSessionId: 'two', exited: true }, true],
    ['the key of one that has ended', { key: 'two', exited: true }, true],
  ]) {
    const app = await world.start();
    const old = await checks.open(app, 'two');
    app.closeWindow();
    const { key = 'temporary', ...session } = other;
    app.activeSessions.set(key, session);
    app.events.length = 0;
    await checks.end(app, old);
    assert.deepEqual(
      checks.exits(app).map(([id]) => id),
      isSent ? ['two'] : [],
      label,
    );
    assert.deepEqual([...app.activeSessions], [[key, session]], `${label}: it stays in the list`);
    await checks.isOver(app, old, label);
    await app.crash();
  }
});

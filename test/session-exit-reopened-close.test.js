// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of session-exit-reopened.test.js.

const assert = require('node:assert/strict');
const { inExitApp, withEachEngine } = require('./helpers/session-exit-reopened-world');

inExitApp('a failed launch closes only its own IDE server, and the quit closes every one', async (world, checks) => {
  const app = await world.start();
  const old = await checks.open(app, 'two');
  app.closeWindow();
  app.reopenWindow();
  world.index('two');
  app.hooks = {
    spawn() {
      throw new Error('it broke');
    },
  };
  assert.equal((await app.open('two', { isNew: false })).ok, false);
  app.hooks = {};
  assert.deepEqual([await world.settledLocks([`${old.ide.port}.lock`]), await world.knock(old.ide.port)], [[`${old.ide.port}.lock`], 'open'], "the old one's is its own until its exit");

  const again = await checks.open(app, 'two', { isNew: false });
  assert.equal(world.locks().length, 2);
  await app.quit();
  assert.deepEqual(await world.settledLocks([]), []);
  for (const { ide } of [old, again]) assert.equal(await world.knock(ide.port), 'ECONNREFUSED');
  old.pty.exit();
  again.pty.exit();
  assert.deepEqual(app.errors, []);
});

// --- Every other exit is as it was ---

withEachEngine('every other exit sends the same events, in the same order', async (world, checks) => {
  const engine = 'ENGINE';
  const { plain } = world;
  let app = null;
  let steps = null;
  const CHANNELS = ['session-forked', 'session-detected', 'process-exited', 'cli-busy-state', 'terminal-notification', 'cli-subagent-state'];
  /** What happens from now on: events, the list when each exit is sent, and the end of the project's session. */
  const record = () => {
    steps = [];
    app.hooks = { ended: (projectId) => steps.push(['project', projectId, [...app.activeSessions.keys()]]) };
    app.onEvent = (channel, args) => {
      if (CHANNELS.includes(channel)) steps.push(plain([channel, ...args, ...(channel === 'process-exited' ? [[...app.activeSessions.keys()]] : [])]));
    };
  };
  const start = async () => {
    app = await world.start({ engine });
    record();
  };
  const stop = async (id) => {
    const { pty, session } = { pty: app.ptyOf(id), session: app.sessionOf(id) };
    assert.deepEqual(plain(await app.handlers['stop-session'](null, id)), { ok: true });
    if (engine === 'inside') pty.exit({ exitCode: 0, signal: 1 });
    await world.until(() => session.exited, 'it stops');
  };
  await start();
  const cases = {
    'a plain exit': [
      async () => {
        await app.open('a', { projectId: 'p1' });
        await app.exit('a');
      },
      [
        ['process-exited', 'a', 0, null, false, ['a']],
        ['project', 'p1', []],
      ],
    ],
    Stop: [
      async () => {
        await app.open('b', { projectId: 'p1', runtime: 'codex' });
        await stop('b');
      },
      [
        ['process-exited', 'b', 0, 1, true, ['b']],
        ['project', 'p1', []],
      ],
    ],
    '/branch': [
      async () => {
        await app.open('c', { projectId: 'p1' });
        app.changeId('c', 'c2');
        await app.exit('c2');
      },
      [
        ['session-forked', 'c', 'c2'],
        ['process-exited', 'c2', 0, null, false, ['c2']],
        ['project', 'p1', []],
      ],
    ],
    'a plan that was accepted': [
      async () => {
        await app.open('d');
        app.changeId('d', 'd2', world.acceptPlan);
        await stop('d2');
      },
      [
        ['session-forked', 'd', 'd2'],
        ['process-exited', 'd2', 0, 1, true, ['d2']],
      ],
    ],
    'a new id that was not seen yet': [
      async () => {
        await app.open('e');
        world.branch('e2', 'e');
        await app.exit('e');
      },
      [['process-exited', 'e', 0, null, false, ['e']]],
    ],
    'Codex, under its first id': [
      async () => {
        await app.open('f', { runtime: 'codex' });
        await app.exit('f');
      },
      [['process-exited', 'f', 0, null, false, ['f']]],
    ],
    'Codex, with its real id': [
      async () => {
        await app.open('g', { runtime: 'codex' });
        await app.exit(checks.detectCodex(app, 'g', '21234567-89ab-4def-8123-456789abcdef'));
      },
      [
        ['session-detected', 'g', '21234567-89ab-4def-8123-456789abcdef'],
        ['process-exited', '21234567-89ab-4def-8123-456789abcdef', 0, null, false, ['21234567-89ab-4def-8123-456789abcdef']],
      ],
    ],
    'a plain terminal': [
      async () => {
        await app.open('h', { type: 'terminal', projectId: 'p1' });
        await app.exit('h');
      },
      [
        ['process-exited', 'h', 0, null, false, ['h']],
        ['project', 'p1', []],
      ],
    ],
    'the new id is known and the list still has the first one': [
      async () => {
        await app.open('i', { mcpEmulation: false });
        app.sessionOf('i').realSessionId = 'i2';
        await app.exit('i');
      },
      [
        ['process-exited', 'i2', 0, null, false, ['i']],
        ['process-exited', 'i', 0, null, false, ['i']],
      ],
    ],
    'two sessions open': [
      async () => {
        await app.open('j');
        await app.open('k');
        await app.exit('j');
        await app.exit('k');
      },
      [
        ['process-exited', 'j', 0, null, false, ['j', 'k']],
        ['process-exited', 'k', 0, null, false, ['k']],
      ],
    ],
    ...(engine === 'hc' && {
      'after it was picked up': [
        async () => {
          await app.open('l', { projectId: 'p1' });
          await app.quit();
          await start();
          await app.exit('l');
        },
        [
          ['process-exited', 'l', 0, null, false, ['l']],
          ['project', 'p1', []],
        ],
      ],
      'after it was picked up, and /branch': [
        async () => {
          await app.open('m');
          await app.quit();
          await start();
          app.changeId('m', 'm2');
          await stop('m2');
        },
        [
          ['session-forked', 'm', 'm2'],
          ['process-exited', 'm2', 0, 1, true, ['m2']],
        ],
      ],
      'the window is closed, and it goes on': [
        async () => {
          // Started anew: the fake core would give a new terminal the address of one that ended.
          await app.quit();
          await start();
          await app.open('n');
          app.closeWindow();
          await app.exit('n');
          app.reopenWindow();
        },
        [['process-exited', 'n', 0, null, false, ['n']]],
      ],
    }),
    ...(engine === 'inside' && {
      'no window is open': [
        async () => {
          await app.open('o', { projectId: 'p1' });
          const terminal = app.ptyOf('o');
          app.closeWindow();
          terminal.exit({ exitCode: 0, signal: 1 });
          app.reopenWindow();
        },
        [
          ['process-exited', 'o', 0, 1, false, []],
          ['project', 'p1', []],
        ],
      ],
      'the app quits': [
        async () => {
          await app.open('p', { projectId: 'p1' });
          const terminal = app.ptyOf('p');
          app.context.appIsQuitting = true;
          terminal.exit({ exitCode: 0, signal: 1 });
          app.context.appIsQuitting = false;
        },
        [],
      ],
    }),
  };
  for (const [label, [run, expected]] of Object.entries(cases)) {
    record();
    await run();
    assert.deepEqual(steps, expected, label);
    await checks.nothingLeft(app, label);
  }

  if (engine !== 'hc') return;
  await app.crash();
  app = await world.start({
    engine,
    onCall(msg, { fail }) {
      if (msg.method !== 'terminal.run') return false;
      fail('spawn_failed', 'no such shell');
      return true;
    },
  });
  record();
  CHANNELS.push('terminal-data');
  await app.open('q');
  await world.until(() => !app.activeSessions.has('q'), 'the start fails');
  assert.deepEqual(steps, [
    ['terminal-data', 'q', '\r\n\x1b[31mAxiboard could not start this terminal in herdr-core: no such shell\x1b[0m\r\n'],
    ['process-exited', 'q', 1, null, false, ['q']],
  ]);
  assert.equal(app.errors.splice(0).length, 1);
  await checks.nothingLeft(app, 'a failed start');
});

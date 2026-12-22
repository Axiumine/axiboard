// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A squad's wake and a session whose CLI still waits for the post-create command of its worktree (app/session-control-wiring.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { SessionControlWiring } = require(srcPaths.file('app/session-control-wiring'));
const { createSquadDelivery, IDLE_DELAY_MS, ENTER_AFTER_MS } = require(srcPaths.file('squad-delivery'));
const { sessionStates } = require(srcPaths.file('session-states'));
const { withSetup, postCreatePrefix } = require(srcPaths.file('worktree-setup'));

const LINE = 'axiboard: message 0001 from lead. Run the read_messages tool.';

/** The app's wiring over one Claude session: what is typed into it, and the events it sends. */
function wiringOf(id) {
  const typed = [];
  const sinks = [];
  const session = { runtime: 'claude', exited: false, _cliBusy: false, pty: { write: data => typed.push(data) } };
  const nothing = () => {};
  const wiring = new SessionControlWiring({
    make: {
      createSquadStore: () => ({}), createSquadDelivery, createSessionControl: () => ({ onLiveEvent: nothing }),
      createControlTokens: () => ({}), createMcpHttpServer: () => ({}), createRpcHandler: () => nothing, createOpencodeTools: () => ({}),
    },
    db: { DATA_DIR: '/data' }, log: {}, app: { getVersion: () => '1.0.0' }, getSetting: () => null,
    ipcMain: { handle: nothing },
    projects: { planTools: () => ({}) }, launcher: {}, addSink: sink => sinks.push(sink), activeSessions: new Map([[id, session]]), sessionStates,
  });
  const send = (isBusy) => {
    session._cliBusy = isBusy;
    for (const sink of sinks) sink('cli-busy-state', [id, isBusy]);
  };
  return { wiring, typed, send };
}

test("a wake is not typed while a session's CLI waits for its command, which would leave it unsent", async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { wiring, typed, send } = wiringOf('waiting');
  const setup = { command: 'true', mainPath: '/repo', worktreePath: '/repo.worktrees/x', branch: 'x' };
  await withSetup('waiting', setup, async () => postCreatePrefix('waiting', '/bin/sh', undefined, 'linux'));
  wiring.delivery.enqueue('waiting', LINE);
  t.mock.timers.tick(IDLE_DELAY_MS * 10);
  assert.deepEqual(typed, [], 'the command may still run');
  send(true); // the CLI is at work: the command has ended
  send(false);
  t.mock.timers.tick(IDLE_DELAY_MS);
  t.mock.timers.tick(ENTER_AFTER_MS);
  assert.deepEqual(typed, [LINE, '\r']);
});

test('a session with no command takes a wake as before', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { wiring, typed } = wiringOf('plain');
  wiring.delivery.enqueue('plain', LINE);
  t.mock.timers.tick(IDLE_DELAY_MS);
  assert.deepEqual(typed.slice(0, 1), [LINE]);
});

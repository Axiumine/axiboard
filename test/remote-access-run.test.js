// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Remote access running (src/main/remote-access-run.ts): the tunnels follow the server only while it listens, a busy
// port is tried again while access is on, and a change of port gets the same.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createRemoteAccessRun } = require(srcPaths.file('remote-access-run'));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (condition) => {
  for (const end = performance.now() + 60_000; !condition() && performance.now() < end;) await wait(10);
  assert.equal(condition(), true, 'the condition came true');
};
const BUSY = (port) => ({ running: false, port, error: `Port ${port} is already in use` });
const LISTENING = (port) => ({ running: true, port, error: null });

/** A server that answers the `answers` in order, then listens; tunnels that record what they are told. */
function rig({ answers = [], settings = { enabled: true, port: 47000 }, retryMs = 5 } = {}) {
  const log = [];
  const state = { running: false, settings: { ...settings } };
  const server = {
    start: async (port) => {
      log.push(['start', port]);
      const answer = answers.length ? answers.shift() : LISTENING(port);
      state.running = answer.running;
      return answer;
    },
    stop: async () => {
      log.push('stop');
      state.running = false;
    },
    status: () => ({ running: state.running }),
  };
  const tunnels = { start: () => log.push('tunnels start'), stop: () => log.push('tunnels stop'), portChanged: () => log.push('tunnels portChanged') };
  const run = createRemoteAccessRun({ server, tunnels, settings: () => state.settings, retryMs });
  return { run, log, state };
}

test('start listens on the port of the settings, and starts the tunnels once it does', async () => {
  const { run, log } = rig();
  assert.deepEqual(await run.start(), LISTENING(47000));
  assert.deepEqual(log, [['start', 47000], 'tunnels start']);
});

test('a busy port is tried again while access is on, and the tunnels start when a try succeeds', async () => {
  const { run, log } = rig({ answers: [BUSY(47000), BUSY(47000)] });
  assert.equal((await run.start()).running, false);
  assert.deepEqual(log, [['start', 47000]]);
  await until(() => log.includes('tunnels start'));
  assert.deepEqual(log, [['start', 47000], ['start', 47000], ['start', 47000], 'tunnels start']);
});

test('a port that is not busy, access that is off, a server that runs by then, and a cancel, are not tried again', async () => {
  const other = rig({ answers: [{ running: false, port: 47000, error: 'listen EACCES: permission denied' }] });
  await other.run.start();
  await wait(30);
  assert.deepEqual(other.log, [['start', 47000]]);

  const off = rig({ answers: [BUSY(47000)], settings: { enabled: false, port: 47000 } });
  await off.run.start();
  await wait(30);
  assert.deepEqual(off.log, [['start', 47000]]);

  const turnedOff = rig({ answers: [BUSY(47000)] });
  await turnedOff.run.start();
  turnedOff.state.settings.enabled = false;
  await wait(30);
  assert.deepEqual(turnedOff.log, [['start', 47000]], 'switched off while it waited');

  const running = rig({ answers: [BUSY(47000)] });
  await running.run.start();
  running.state.running = true;
  await wait(30);
  assert.deepEqual(running.log, [['start', 47000]], 'something else started it');

  const cancelled = rig({ answers: [BUSY(47000)] });
  await cancelled.run.start();
  cancelled.run.cancel();
  await wait(30);
  assert.deepEqual(cancelled.log, [['start', 47000]]);
});

test('a try that is waiting is dropped when another start comes', async () => {
  const { run, log } = rig({ answers: [BUSY(47000)], retryMs: 40 });
  await run.start();
  assert.equal((await run.start()).running, true);
  await wait(80);
  assert.deepEqual(log, [['start', 47000], ['start', 47000], 'tunnels start']);
});

test('a move stops the server, listens on the new port, and the tunnels follow when it listens', async () => {
  const { run, log } = rig();
  assert.deepEqual(await run.moveTo(48000), LISTENING(48000));
  assert.deepEqual(log, ['stop', ['start', 48000], 'tunnels portChanged']);
});

test('a move to a port that is busy stops the tunnels, which would point at a port nothing listens on, and they start when a try succeeds', async () => {
  const { run, log, state } = rig({ answers: [BUSY(48000)] });
  state.settings.port = 48000;
  assert.deepEqual(await run.moveTo(48000), BUSY(48000));
  assert.deepEqual(log, ['stop', ['start', 48000], 'tunnels stop']);
  await until(() => log.includes('tunnels start'));
  assert.deepEqual(log.slice(3), [['start', 48000], 'tunnels start']);
});

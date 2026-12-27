// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of opencode-launch-first-turn.test.js.

const srcPaths = require('../testing/paths');
const { prepareOpencodeLaunch, onPosix, setUp, runScript } = require('./helpers/opencode-launch-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fakeTimers, prepare, STATE, fakeLink } = require('./helpers/opencode-launch-first-turn-world');

const launch = require(srcPaths.file('opencode-launch'));

test('after the deadline no session is created and ready is not written; the wait for the service is bounded', async () => {
  const timers = fakeTimers();
  const run = prepare({ timers, link: { slow: { ready: () => new Promise(() => {}) } } });
  await timers.advance(2500);
  assert.deepEqual(await run.result, { ok: false, error: 'the tools were not ready in time' });
  assert.equal(
    run.steps.some((step) => step[0] === 'POST'),
    false,
  );

  const late = fakeTimers();
  const slowText = prepare({
    timers: late,
    link: {
      slow: {
        put: () =>
          new Promise((resolve) => {
            late.setTimeout(resolve, 3000);
          }),
      },
    },
  });
  await late.advance(5000);
  assert.deepEqual(await slowText.result, { ok: false, error: 'it was too late to start OpenCode' });
  assert.deepEqual(slowText.fs.writes, [], 'no ready after the deadline');

  const missing = fakeTimers();
  const gone = prepare({ timers: missing, link: { discovered: false } });
  await missing.advance(2400);
  const tries = gone.steps.filter((step) => step === 'discover').length;
  assert.ok(tries >= 20 && tries <= 26, `${tries} tries, every 100 ms`);
  await missing.advance(200);
  assert.deepEqual(await gone.result, { ok: false, error: 'the service was not found in time' });
});

test('the app waits for the script to say where the service is, and gives up when the session ends', async () => {
  const timers = fakeTimers();
  const files = {};
  const controller = new AbortController();
  const run = prepare({ files, timers, input: { signal: controller.signal } });
  await timers.advance(5000);
  assert.deepEqual(run.steps, []);
  files[STATE] = '/Users/demo/state\nrecent\n';
  await timers.advance(50);
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.connected, ['/Users/demo/state']);

  const ended = fakeTimers();
  const stopped = new AbortController();
  const never = prepare({ files: {}, timers: ended, input: { signal: stopped.signal } });
  await ended.advance(1000);
  stopped.abort();
  await ended.advance(50);
  assert.deepEqual(await never.result, { ok: false, error: 'the launch script did not say where the service is' });

  const forever = fakeTimers();
  const limited = prepare({ files: {}, timers: forever });
  await forever.advance(60_000);
  assert.equal((await limited.result).ok, false, 'not forever either');
});

test('once the session has ended, nothing is created for it', async () => {
  const timers = fakeTimers();
  const ended = new AbortController();
  let finishReady = null;
  const run = prepare({
    timers,
    input: { signal: ended.signal },
    link: {
      slow: {
        ready: () =>
          new Promise((resolve) => {
            finishReady = resolve;
          }),
      },
    },
  });
  await timers.advance(10);
  ended.abort();
  finishReady();
  assert.deepEqual(await run.result, { ok: false, error: 'the session ended' });
  assert.equal(
    run.steps.some((step) => step[0] === 'POST' || step[0] === 'PUT'),
    false,
  );
  assert.deepEqual(run.fs.writes, []);
});

test('a state file that is not a folder and a word is not used', async () => {
  for (const text of ['relative/state\nrecent\n', '\nrecent\n', `/Users/demo/\0x\nrecent\n`, `/${'x'.repeat(5000)}\nrecent\n`, '/Users/demo/state\nmaybe\n', '/Users/demo/state\nconstructor\n', '/Users/demo/state\ntoString\n', '/Users/demo/state\n__proto__\n', '/Users/demo/state\nhasOwnProperty\n']) {
    const timers = fakeTimers();
    const run = prepare({ files: { [STATE]: text }, timers });
    await timers.advance(60_000);
    assert.equal((await run.result).ok, false, JSON.stringify(text.slice(0, 30)));
    assert.deepEqual(run.connected, []);
  }
});

// --- Both together ---

test('a first turn with the real script: the service starts, the app creates the session and its text, then OpenCode starts', onPosix, async (t) => {
  const setup = setUp(t, { env: { XDG_STATE_HOME: '/Users/demo/state' } });
  const steps = [];
  // Required: OpenCode can then only start at the app's signal, however slow the computer is.
  const done = runScript('/bin/sh', setup, { mode: 'required', args: ['--session', 'ses_a', '--prompt', 'Task:\nHi'] });
  const prepared = prepareOpencodeLaunch(
    {
      launchFolder: setup.folder,
      openCodeId: 'ses_a',
      directory: setup.dir,
      isNew: true,
      tools: true,
      deadlineMs: launch.REQUIRED_DEADLINE_MS,
    },
    {
      fs,
      realpath: fs.realpathSync,
      timers: { setTimeout, clearTimeout, now: Date.now },
      connect(stateHome) {
        steps.push(['connect', stateHome, setup.log().length]);
        return fakeLink(steps);
      },
    },
  );
  const result = await done;
  assert.deepEqual(await prepared, { ok: true });
  assert.equal(result.code, 0);
  const log = setup.log();
  assert.deepEqual(
    log.map((entry) => (entry.service ? entry.service[0] : 'tui')),
    ['get', 'start', 'tui'],
  );
  assert.deepEqual(steps[0], ['connect', '/Users/demo/state', 2], 'the app connects once the service has started');
  assert.deepEqual(
    steps.slice(-2).map((step) => step[0]),
    ['POST', 'PUT'],
  );
  assert.deepEqual(log.at(-1).tui, ['--session', 'ses_a', '--prompt', 'Task:\nHi'], "OpenCode started at the app's signal");
});

test('names checked with another service than the one the script names are checked again', async () => {
  // The app asked the service of its own state folder before the start; the session's shell has another one.
  const run = prepare({ input: { tools: false, model: 'p/m', variant: 'high', isChecked: true, checkedIn: '/Users/demo/other-state', deadlineMs: 9500 } });
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.steps, ['connect', 'discover', ['choose', { id: 'ses_a', directory: '/Users/demo/app-real', isNew: true, model: 'p/m', variant: 'high' }], ['POST', { id: 'ses_a', directory: '/Users/demo/app-real', model: 'p/m', variant: 'high' }]]);
});

test("a resumed session's model is not set once the deadline has passed", async () => {
  const timers = fakeTimers();
  const run = prepare({
    timers,
    input: { isNew: false, tools: false, model: 'p/m', isChecked: true, checkedIn: '/Users/demo/.local/state', deadlineMs: 9500 },
    link: {
      slow: {
        state: () =>
          new Promise((resolve) => {
            timers.setTimeout(resolve, 10_000);
          }),
      },
    },
  });
  await timers.advance(11_000);
  assert.deepEqual(await run.result, { ok: false, error: 'it was too late to set the model' });
  assert.equal(
    run.steps.some((step) => step[0] === 'model'),
    false,
  );
  assert.deepEqual(run.fs.writes, []);
});

test('checked again with another service, an effort chosen alone takes its model from that service, not from the first one', async () => {
  // The app's own service gave its folder's model (p/default) before the start; the script names another service.
  const run = prepare({
    input: {
      tools: false,
      model: 'p/default',
      variant: 'high',
      asked: { model: undefined, variant: 'high' },
      isChecked: true,
      checkedIn: '/Users/demo/other-state',
      deadlineMs: 9500,
    },
    link: { chosen: ({ model, variant }) => ({ ok: true, model: model ?? 'q/theirs', variant }) },
  });
  assert.deepEqual(await run.result, { ok: true });
  assert.deepEqual(run.steps.find((step) => step[0] === 'choose')[1], { id: 'ses_a', directory: '/Users/demo/app-real', isNew: true, model: undefined, variant: 'high' });
  assert.deepEqual(run.steps.find((step) => step[0] === 'POST')[1], { id: 'ses_a', directory: '/Users/demo/app-real', model: 'q/theirs', variant: 'high' });
});

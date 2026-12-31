// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/squad-delivery.ts that test/squad-delivery.test.js leaves out: a session that is not open any more
// when its wait ends, an OpenCode service that fails while the line is given, and the real timers.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createSquadDelivery, IDLE_DELAY_MS, ENTER_AFTER_MS, CHECK_AFTER_MS } = require(srcPaths.file('squad-delivery'));

const LINE = 'axiboard: message 0007 from reviewer. Run the read_messages tool.';
const turn = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** A delivery whose clock a test moves, over sessions whose state a test sets. */
function makeDelivery({ confirmIdle = async () => true, sends = ['sent'], found = ['found'] } = {}) {
  const next = (list) => (list.length > 1 ? list.shift() : list[0]);
  let clock = 0;
  const timers = new Set();
  const app = { states: new Map(), written: [], prompts: [] };
  app.delivery = createSquadDelivery({
    stateOf: (id) => app.states.get(id) ?? null,
    write: (id, data) => {
      app.written.push([id, data]);
    },
    confirmIdle,
    sendPrompt: async (id, line, messageId) => {
      app.prompts.push([id, line, messageId]);
      return next(sends);
    },
    findPrompt: async () => next(found),
    newMessageId: () => 'msg_1',
    setTimer: (fn, ms) => {
      const timer = { at: clock + ms, fn };
      timers.add(timer);
      return timer;
    },
    clearTimer: (timer) => {
      timers.delete(timer);
    },
  });
  app.set = (id, state) => {
    app.states.set(id, { live: true, busy: false, attention: false, exited: false, channel: 'terminal', ...state });
    app.delivery.onStateChange(id);
  };
  app.become = app.set;
  app.wait = async (ms) => {
    const end = clock + ms;
    for (;;) {
      const due = [...timers].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.delete(due);
      clock = due.at;
      due.fn();
      for (let i = 0; i < 10; i++) await turn();
    }
    clock = end;
    for (let i = 0; i < 10; i++) await turn();
  };
  return app;
}

test('a session that is not open any more when its wait ends gets nothing, and its line is forgotten', async () => {
  const app = makeDelivery();
  app.set('s1', {});
  app.delivery.enqueue('s1', LINE);
  app.states.set('s1', { live: false, busy: false, attention: false, exited: false, channel: 'terminal' });
  await app.wait(20_000);
  assert.deepEqual(app.written, []);
  app.set('s1', {});
  await app.wait(20_000);
  assert.deepEqual(app.written, [], 'the line was dropped, not kept for the next idle');
});

test('an OpenCode service that fails while the line is given leaves it waiting for the next idle', async () => {
  let fails = true;
  const app = makeDelivery({
    confirmIdle: async () => {
      if (fails) throw new Error('the service is gone');
      return true;
    },
  });
  app.set('oc', { channel: 'api' });
  app.delivery.enqueue('oc', LINE);
  await app.wait(IDLE_DELAY_MS);
  assert.deepEqual(app.prompts, []);
  fails = false;
  app.set('oc', { channel: 'api', busy: true, attention: false });
  await app.wait(10);
  app.set('oc', { channel: 'api', busy: false });
  await app.wait(IDLE_DELAY_MS + 10);
  assert.deepEqual(app.prompts, [['oc', LINE, 'msg_1']]);
});

test('the waits of the delivery', () => {
  assert.equal(IDLE_DELAY_MS, 1500);
  assert.equal(ENTER_AFTER_MS, 80);
  assert.equal(CHECK_AFTER_MS, 8000);
});

test('without timers of a test the delivery uses the real ones', async () => {
  const states = new Map([['s1', { live: true, busy: false, attention: false, exited: false, channel: 'terminal' }]]);
  const written = [];
  const delivery = createSquadDelivery({
    stateOf: (id) => states.get(id) ?? null,
    write: (id, data) => written.push([id, data]),
    confirmIdle: async () => true,
    sendPrompt: async () => 'sent',
    findPrompt: async () => 'found',
    newMessageId: () => 'm',
  });
  delivery.enqueue('s1', LINE);
  states.set('s1', { live: false });
  delivery.onStateChange('s1');
  assert.deepEqual(written, []);
});

test('a line typed for a session that comes back to idle before it was taken is not typed again until the check is over', async () => {
  const app = makeDelivery();
  app.become('s1', {});
  app.delivery.enqueue('s1', LINE);
  await app.wait(IDLE_DELAY_MS + ENTER_AFTER_MS);
  assert.deepEqual(app.written, [
    ['s1', LINE],
    ['s1', '\r'],
  ]);
  app.become('s1', { attention: true });
  app.become('s1', { attention: false });
  await app.wait(IDLE_DELAY_MS + 10);
  assert.equal(app.written.length, 2, 'the check of the first line is still waiting');
});

test('a line waiting for OpenCode to confirm that the session is idle is not given again by another idle', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const app = makeDelivery({ confirmIdle: () => gate });
  app.become('oc', { channel: 'api' });
  app.delivery.enqueue('oc', LINE);
  await app.wait(IDLE_DELAY_MS);
  app.become('oc', { channel: 'api', busy: true });
  app.become('oc', { channel: 'api', busy: false });
  await app.wait(IDLE_DELAY_MS + 10);
  release(true);
  await app.wait(10);
  assert.equal(app.prompts.length, 1, 'one line, given once');
});

test('a session that is no longer ready when its timer fires, without any event, is left for the next one', async () => {
  const app = makeDelivery();
  app.become('s1', {});
  app.delivery.enqueue('s1', LINE);
  app.states.set('s1', { live: true, busy: true, attention: false, exited: false, channel: 'terminal' });
  await app.wait(IDLE_DELAY_MS * 2);
  assert.deepEqual(app.written, []);
});

test('an event that does not change whether the session is ready changes nothing', async () => {
  const app = makeDelivery();
  app.become('s1', {});
  app.delivery.enqueue('s1', LINE);
  app.become('s1', { model: 'x' });
  await app.wait(IDLE_DELAY_MS - 1);
  assert.deepEqual(app.written, [], 'the line is still due 1500 ms after the first idle');
  await app.wait(2);
  assert.equal(app.written[0][1], LINE);
});

test('a prompt that was lost is looked for again at the next idle, and found there it is not sent a second time', async () => {
  const app = makeDelivery({ sends: ['unknown'], found: ['unknown', 'found'] });
  app.become('oc', { channel: 'api' });
  app.delivery.enqueue('oc', LINE);
  await app.wait(IDLE_DELAY_MS);
  assert.equal(app.prompts.length, 1);
  app.become('oc', { channel: 'api', busy: true });
  app.become('oc', { channel: 'api', busy: false });
  await app.wait(IDLE_DELAY_MS + 10);
  assert.equal(app.prompts.length, 1, 'it was found, not sent again');
  app.become('oc', { channel: 'api', busy: true });
  app.become('oc', { channel: 'api', busy: false });
  await app.wait(IDLE_DELAY_MS + 10);
  assert.equal(app.prompts.length, 1, 'and it was forgotten');
});

test('a session that is renamed to nothing, to itself or from nothing keeps its line', async () => {
  const app = makeDelivery();
  app.become('s1', {});
  app.delivery.enqueue('s1', LINE);
  for (const [from, to] of [
    ['', 's2'],
    ['s1', ''],
    ['s1', 's1'],
  ])
    app.delivery.rekey(from, to);
  await app.wait(IDLE_DELAY_MS);
  assert.deepEqual(app.written, [['s1', LINE]]);
});

test('a line that must still be said stays in front of the next ones, and is said once', async () => {
  const app = makeDelivery();
  app.become('s1', { busy: true });
  app.delivery.enqueue('s1', 'keep me.', { keep: true });
  app.delivery.enqueue('s1', 'keep me.', { keep: true });
  app.delivery.enqueue('s1', 'and this.');
  app.delivery.enqueue('s1', 'last.');
  app.become('s1', {});
  await app.wait(IDLE_DELAY_MS);
  assert.deepEqual(app.written, [['s1', 'keep me. last.']]);
});

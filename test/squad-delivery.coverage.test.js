// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/squad-delivery.ts that test/squad-delivery.test.js leaves out: a session that is not open any more
// when its wait ends, an OpenCode service that fails while the line is given, and the real timers.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createSquadDelivery, IDLE_DELAY_MS, ENTER_AFTER_MS, CHECK_AFTER_MS } = require(srcPaths.file('squad-delivery'));

const LINE = 'axiboard: message 0007 from reviewer. Run the read_messages tool.';
const turn = () => new Promise((resolve) => { setImmediate(resolve); });

/** A delivery whose clock a test moves, over sessions whose state a test sets. */
function makeDelivery({ confirmIdle = async () => true } = {}) {
  let clock = 0;
  const timers = new Set();
  const app = { states: new Map(), written: [], prompts: [] };
  app.delivery = createSquadDelivery({
    stateOf: (id) => app.states.get(id) ?? null,
    write: (id, data) => { app.written.push([id, data]); },
    confirmIdle,
    sendPrompt: async (id, line, messageId) => { app.prompts.push([id, line, messageId]); return 'sent'; },
    findPrompt: async () => 'found',
    newMessageId: () => 'msg_1',
    setTimer: (fn, ms) => { const timer = { at: clock + ms, fn }; timers.add(timer); return timer; },
    clearTimer: (timer) => { timers.delete(timer); },
  });
  app.set = (id, state) => {
    app.states.set(id, { live: true, busy: false, attention: false, exited: false, channel: 'terminal', ...state });
    app.delivery.onStateChange(id);
  };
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
    confirmIdle: async () => true, sendPrompt: async () => 'sent', findPrompt: async () => 'found', newMessageId: () => 'm',
  });
  delivery.enqueue('s1', LINE);
  states.set('s1', { live: false });
  delivery.onStateChange('s1');
  assert.deepEqual(written, []);
});

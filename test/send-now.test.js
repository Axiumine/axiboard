// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A message of the user's own, sent to a session at once or not at all (src/main/send-now.ts): what must be so of the
// session when it is sent, and nothing left half done where it is not.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { withSendNow } = require(srcPaths.file('src/main/send-now'));
const { createSquadDelivery } = require(srcPaths.file('src/main/squad-delivery'));

const READY = { live: true, exited: false, busy: false, attention: false, channel: 'terminal' };

function setUp({ state = READY, isIdle = true, answer = 'sent' } = {}) {
  const now = { state };
  const wrote = [];
  const prompts = [];
  const options = {
    stateOf: () => now.state,
    write: (id, data) => {
      wrote.push([id, data]);
    },
    newMessageId: () => 'm1',
    confirmIdle: async () => {
      now.asked?.();
      return isIdle;
    },
    sendPrompt: async (...args) => {
      prompts.push(args);
      return answer;
    },
    findPrompt: async () => null,
  };
  return { delivery: withSendNow(createSquadDelivery(options), options), now, wrote, prompts };
}

test('it is the delivery itself, with two more things it can do', () => {
  const options = { stateOf: () => READY, write: () => {}, newMessageId: () => 'm1', confirmIdle: async () => true, sendPrompt: async () => 'sent', findPrompt: async () => null };
  const delivery = createSquadDelivery(options);
  assert.equal(withSendNow(delivery, options), delivery);
  assert.equal(typeof delivery.sendNow, 'function');
});

test('an idle session gets the message in its terminal, then Enter', async () => {
  const { delivery, wrote } = setUp();
  assert.equal(await delivery.sendNow('a', 'Go on'), 'sent');
  assert.ok(wrote.length >= 2);
  assert.ok(wrote.every(([id]) => id === 'a'));
  assert.match(wrote.map(([, data]) => data).join(''), /Go on/);
  assert.equal(wrote.at(-1)[1], '\r');
});

test('nothing is written to one that is at work, waits for the user, has ended or is not there', async () => {
  for (const state of [{ ...READY, busy: true }, { ...READY, attention: true }, { ...READY, exited: true }, { ...READY, live: false }, null]) {
    const { delivery, wrote } = setUp({ state });
    assert.deepEqual([delivery.canSendNow('a'), await delivery.sendNow('a', 'Go on'), wrote], ['not-ready', 'not-ready', []]);
  }
});

test('nor to one with a draft in its terminal, which the message would join', async () => {
  const { delivery, wrote } = setUp();
  delivery.onUserInput('a', 'my own words');
  assert.deepEqual([delivery.canSendNow('a'), await delivery.sendNow('a', 'Go on'), delivery.canSendNow('b'), wrote], ['has-draft', 'has-draft', null, []]);
});

test('a question that comes before Enter is not answered by it', async () => {
  const { delivery, now, wrote } = setUp();
  const sending = delivery.sendNow('a', 'Go on');
  now.state = { ...READY, attention: true };
  assert.equal(await sending, 'left-there');
  assert.ok(!wrote.some(([, data]) => data === '\r'));
  now.state = READY;
  assert.deepEqual([delivery.canSendNow('a'), await delivery.sendNow('a', 'And then')], ['has-draft', 'has-draft'], 'the next one does not join it');
  delivery.onUserInput('a', '\r');
  assert.equal(delivery.canSendNow('a'), null);
});

test('OpenCode gets it through its service, a draft or not, if the service too says that it is idle', async () => {
  const state = { ...READY, channel: 'api' };
  const sent = setUp({ state });
  sent.delivery.onUserInput('a', 'my own words');
  assert.equal(await sent.delivery.sendNow('a', 'Go on'), 'sent');
  assert.deepEqual([sent.prompts, sent.wrote], [[['a', 'Go on', 'm1']], []]);
  assert.equal(await setUp({ state, answer: 'unknown' }).delivery.sendNow('a', 'Go on'), 'failed');
  const busy = setUp({ state, isIdle: false });
  assert.deepEqual([await busy.delivery.sendNow('a', 'Go on'), busy.prompts], ['not-ready', []]);
  const since = setUp({ state });
  since.now.asked = () => {
    since.now.state = { ...state, busy: true };
  };
  assert.deepEqual([await since.delivery.sendNow('a', 'Go on'), since.prompts], ['not-ready', []]);
});

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A message into a session whose prompt holds text that was not sent: it is shown, and goes with the message, is taken
// out first, or nothing is typed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sendMessage } from '../../src/ui/prompt-waiting';
import { messageLine } from '../../src/ui/session-input';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import { fakeDialogs } from '../views/support/fakes';

const wait = (): Promise<void> => Promise.resolve();

/** A session with `texts` in its prompt: one answer of the engine for each, then the message has its turn. */
function session(canDrop: boolean, ...texts: string[]): FakeLink {
  const left = [...texts];
  const claim = (): unknown => {
    const text = left.shift();
    return { waiting: text === undefined ? null : { text, canDrop } };
  };
  return createFakeLink({ 'get-session-states': [{ sessionId: 's' }], 'terminal-input': null }, { computer: { 'claim-prompt': claim } });
}

async function send(link: FakeLink, ...answers: boolean[]) {
  const dialogs = fakeDialogs(...answers);
  const sent = await sendMessage({ link, dialogs }, { current: 's' }, messageLine('hi'), wait);
  return { sent, claims: link.callsOf('claim-prompt'), typed: link.callsOf('terminal-input').length, dialogs };
}

test('with nothing waiting the message is typed, and nothing is asked', async () => {
  const done = await send(session(true));
  assert.deepEqual([done.sent, done.typed, done.claims, done.dialogs.asked.length], [true, 2, [['s', null, false]], 0]);
});

test('what waits is shown whole, and on yes goes with the message; more put meanwhile is asked about again', async () => {
  const done = await send(session(true, 'the review', 'the review and more'), true, true);
  assert.deepEqual(done.claims, [
    ['s', null, false],
    ['s', 'the review', false],
    ['s', 'the review and more', false],
  ]);
  assert.match(String(done.dialogs.asked[0]?.asked['text']), /not sent:\n\nthe review\n\nSend it with your message\?/);
  assert.deepEqual([done.sent, done.typed], [true, 2]);
});

test('on no, the message can go alone where the prompt holds nothing else', async () => {
  const alone = await send(session(true, 'the review'), false, true);
  assert.deepEqual(alone.claims.at(-1), ['s', 'the review', true]);
  assert.deepEqual([alone.sent, alone.typed, alone.dialogs.asked.map((one) => one.title)], [true, 2, ['Send what waits in the prompt too?', 'Send only your message?']]);
});

test('on no to both, and with text of the user there, nothing is typed', async () => {
  for (const [link, answers, asked] of [
    [session(true, 'the review'), [false, false], 2],
    [session(false, 'the review'), [false], 1],
  ] as const) {
    const done = await send(link, ...answers);
    assert.deepEqual([done.sent, done.typed, done.claims.length, done.dialogs.asked.length], [false, 0, 1, asked]);
  }
});

test('a session that took another id while it was asked is claimed by the one it has now', async () => {
  const states = [{ sessionId: 'old' }, { sessionId: 's' }];
  const link = createFakeLink({ 'get-session-states': states, 'terminal-input': null }, { computer: { 'claim-prompt': (id: unknown) => ({ waiting: id === 'old' ? { text: 'the review', canDrop: true } : null }) } });
  const into = { current: 'old' };
  const dialogs = fakeDialogs();
  dialogs.confirm = () => {
    into.current = 's';
    return Promise.resolve(true);
  };
  await sendMessage({ link, dialogs }, into, messageLine('hi'), wait);
  assert.deepEqual(link.callsOf('claim-prompt'), [
    ['old', null, false],
    ['s', 'the review', false],
  ]);
});

/** A session with 'the review' in its prompt, which takes what is typed until `asks` is set: then it asks a permission. */
function turning(): { link: FakeLink; state: { asks: boolean; gone: boolean } } {
  const state = { asks: false, gone: false };
  const claim = (_id: unknown, seen: unknown): unknown => ({ waiting: seen === null ? { text: 'the review', canDrop: true } : null });
  const states = (): unknown => (state.gone ? [] : [{ sessionId: 's', attention: state.asks }]);
  const link = createFakeLink({ 'get-session-states': states, 'terminal-input': null, 'read-session-tail': { entries: [] }, 'get-confirmations': [] }, { computer: { 'claim-prompt': claim, 'get-asked-permission': () => (state.asks ? { tool: 'Bash' } : null) } });
  return { link, state };
}

test('a session that asks something has nothing claimed and nothing typed: the message waits', async () => {
  const { link, state } = turning();
  state.asks = true;
  const done = await send(link);
  assert.deepEqual([done.sent, done.typed, done.claims, done.dialogs.asked.length], [false, 0, [], 0]);
  assert.match(done.dialogs.notices[0] ?? '', /is asking something in the terminal/);
});

test('one that begins to ask, or ends, while the user chooses what goes with the message takes nothing of it', async () => {
  for (const [change, said] of [
    ['asks', /is asking something in the terminal/],
    ['gone', /the session is not running/],
  ] as const) {
    const { link, state } = turning();
    const dialogs = fakeDialogs();
    dialogs.confirm = () => {
      state[change] = true;
      return Promise.resolve(true);
    };
    assert.equal(await sendMessage({ link, dialogs }, { current: 's' }, messageLine('hi'), wait), false);
    assert.deepEqual(link.callsOf('terminal-input'), []);
    assert.match(dialogs.notices[0] ?? '', said);
  }
});
